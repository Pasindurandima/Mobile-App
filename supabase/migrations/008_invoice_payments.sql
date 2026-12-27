-- =====================================================================
-- CredTrack migration 008 - Payments received from customers (full, part and credit).
-- Run after 007, once, in Supabase Dashboard > SQL Editor.
-- =====================================================================
begin;

create table public.invoice_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  payment_method text not null check (payment_method in ('cash','bank_transfer','cheque','card','other')),
  paid_on date not null,
  reference_number text,
  status text not null default 'active' check (status in ('active','reversed')),
  reversal_reason text,
  -- Made by the app for each payment, so a repeated request (bad connection) is saved only once.
  client_ref uuid unique,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index on public.invoice_payments (invoice_id);
create index on public.invoice_payments (business_id);

-- Always recalculated from the payments by _refresh_invoice(). Never typed in or added to.
alter table public.invoices add column paid_amount numeric(12,2) not null default 0;

-- Invoices already marked as paid get one payment for the whole amount.
insert into public.invoice_payments (business_id, invoice_id, amount, payment_method, paid_on, created_by)
select business_id, id, total_amount, 'other', paid_on, created_by from public.invoices where status = 'paid' and total_amount > 0;
update public.invoices set paid_amount = total_amount where status = 'paid';

alter table public.invoices add constraint invoices_paid_amount_check check (paid_amount >= 0 and paid_amount <= total_amount);

-- Internal: sets paid_amount, and paid / not paid, from the active payments.
create function public._refresh_invoice(p_invoice uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_paid numeric; v_last date;
begin
  select coalesce(sum(amount), 0), max(paid_on) into v_paid, v_last
    from public.invoice_payments where invoice_id = p_invoice and status = 'active';
  update public.invoices
     set paid_amount = v_paid,
         status = case when v_paid >= total_amount then 'paid' else 'sent' end,
         paid_on = case when v_paid >= total_amount then coalesce(v_last, invoice_date) end
   where id = p_invoice and status in ('sent','paid');
end $$;

-- Money received for one invoice. A draft becomes final ("sent") with its first payment.
-- p_due: optional new date for the rest of the money.
create function public.record_invoice_payment(
  p_invoice uuid, p_amount numeric, p_method text, p_date date,
  p_reference text default null, p_due date default null, p_client_ref uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare i public.invoices; old public.invoice_payments; pid uuid; amt numeric := round(p_amount, 2);
begin
  select * into i from public.invoices where id = p_invoice for update;
  if not found or not public.has_role(i.business_id, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;

  if p_client_ref is not null then
    select * into old from public.invoice_payments where client_ref = p_client_ref;
    if found then
      if old.invoice_id = p_invoice and old.amount = amt then return old.id; end if;
      raise exception 'This payment was already saved. Reload the invoice to see it.';
    end if;
  end if;

  if i.status not in ('draft','sent') then raise exception 'This invoice is already %', i.status; end if;
  if amt is null or amt <= 0 then raise exception 'Enter an amount above 0'; end if;
  if amt > i.total_amount - i.paid_amount then raise exception 'The amount is more than the customer owes'; end if;
  -- One day of tolerance, because the server clock is in UTC.
  if p_date is null or p_date > current_date + 1 then raise exception 'The payment date cannot be in the future'; end if;

  insert into public.invoice_payments (business_id, invoice_id, amount, payment_method, paid_on, reference_number, client_ref, created_by)
  values (i.business_id, p_invoice, amt, p_method, p_date, nullif(trim(p_reference), ''), p_client_ref, auth.uid())
  returning id into pid;
  update public.invoices set status = 'sent', due_date = coalesce(p_due, due_date) where id = p_invoice;
  perform public._refresh_invoice(p_invoice);
  perform public._log(i.business_id, 'create', 'invoice_payment', pid);
  return pid;
end $$;

-- A wrong payment is reversed, not deleted, so it stays visible in the history.
create function public.reverse_invoice_payment(p_payment uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare p public.invoice_payments; v_invoice uuid;
begin
  -- Lock the invoice first, the same order as record_invoice_payment.
  select invoice_id into v_invoice from public.invoice_payments where id = p_payment;
  perform 1 from public.invoices where id = v_invoice for update;
  select * into p from public.invoice_payments where id = p_payment for update;
  if not found or not public.has_role(p.business_id, array['owner','admin']) then raise exception 'Not allowed'; end if;
  if p.status <> 'active' then raise exception 'This payment is already reversed'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Enter a reason'; end if;
  update public.invoice_payments set status = 'reversed', reversal_reason = trim(p_reason) where id = p_payment;
  perform public._refresh_invoice(v_invoice);
  perform public._log(p.business_id, 'reverse', 'invoice_payment', p_payment);
end $$;

-- Replaces the version of migration 007. "Paid" now comes only from payments.
--   sent      : give the invoice on credit (from draft), or change the due date (already sent)
--   cancelled : owner or admin, and only when no money was received
drop function public.set_invoice_status(uuid, text, date);
create function public.set_invoice_status(p_invoice uuid, p_status text, p_due date default null) returns void
language plpgsql security definer set search_path = public as $$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_invoice for update;
  if not found or not public.has_role(i.business_id, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_status = 'sent' and i.status in ('draft','sent') then
    update public.invoices set status = 'sent', due_date = coalesce(p_due, due_date) where id = p_invoice;
    perform public._refresh_invoice(p_invoice);
  elsif p_status = 'cancelled' and i.status = 'sent' then
    if not public.has_role(i.business_id, array['owner','admin']) then raise exception 'Only an owner or admin can do this'; end if;
    if i.paid_amount > 0 then raise exception 'Money was received for this invoice. Reverse the payments first.'; end if;
    update public.invoices set status = 'cancelled' where id = p_invoice;
  else
    raise exception 'This invoice cannot be changed from % to %', i.status, coalesce(p_status, 'nothing');
  end if;
  perform public._log(i.business_id, 'status_' || p_status, 'invoice', p_invoice);
end $$;

alter table public.invoice_payments enable row level security;
create policy invoice_payments_select on public.invoice_payments for select using (public.is_member(business_id));
revoke all on public.invoice_payments from anon, authenticated;
grant select on public.invoice_payments to authenticated;

revoke all on function public._refresh_invoice(uuid), public.record_invoice_payment(uuid, numeric, text, date, text, date, uuid),
  public.reverse_invoice_payment(uuid, text), public.set_invoice_status(uuid, text, date) from public, anon, authenticated;
grant execute on function public.record_invoice_payment(uuid, numeric, text, date, text, date, uuid),
  public.reverse_invoice_payment(uuid, text), public.set_invoice_status(uuid, text, date) to authenticated;

commit;
