-- =====================================================================
-- CredTrack migration 007 - Invoices for customers (sales invoices).
-- Separate from supplier invoices (purchases): they never change supplier balances.
-- Needs only schema.sql. Run once, in Supabase Dashboard > SQL Editor.
-- =====================================================================
begin;

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id),
  -- The quotation it was made from, if any.
  quotation_id uuid references public.quotations(id) on delete set null,
  invoice_number text not null,
  invoice_date date not null,
  due_date date not null,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  status text not null default 'draft' check (status in ('draft','sent','paid','cancelled')),
  paid_on date,
  terms_conditions text,
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (business_id, invoice_number),
  check (due_date >= invoice_date),
  check (discount_amount <= subtotal),
  check ((status = 'paid') = (paid_on is not null))
);
create index on public.invoices (business_id, status);
create index on public.invoices (customer_id);
-- A quotation can be invoiced once. After that invoice is cancelled, it can be invoiced again.
create unique index invoices_one_per_quotation on public.invoices (quotation_id) where status <> 'cancelled';

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  line_no int not null,
  product_name text not null check (length(trim(product_name)) > 0),
  description text,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price > 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  line_total numeric(12,2) generated always as (round(quantity * unit_price, 2) - discount_amount) stored,
  unique (invoice_id, line_no),
  check (discount_amount <= round(quantity * unit_price, 2))
);

-- Creates (p_id is null) or updates a DRAFT invoice. Totals are computed here.
-- p_quotation is used only when creating: it links the quotation and marks it as accepted.
create function public.save_invoice(
  p_id uuid, p_business uuid, p_customer uuid, p_date date, p_due date,
  p_discount numeric, p_terms text, p_notes text, p_items jsonb, p_quotation uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare iid uuid; sub numeric; prefix text; nxt int;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'An invoice needs at least one product';
  end if;
  if p_date is null or p_due is null then raise exception 'Invoice date and due date are required'; end if;
  if not exists (select 1 from public.customers where id = p_customer and business_id = p_business) then
    raise exception 'Customer not found';
  end if;

  if p_id is null then
    -- One at a time per business, so two people never get the same number.
    perform pg_advisory_xact_lock(hashtext('inv:' || p_business::text));
    if p_quotation is not null then
      perform 1 from public.quotations
        where id = p_quotation and business_id = p_business and status in ('sent','accepted') for update;
      if not found then raise exception 'Only a sent or accepted quotation can be invoiced'; end if;
      if exists (select 1 from public.invoices where quotation_id = p_quotation and status <> 'cancelled') then
        raise exception 'This quotation already has an invoice';
      end if;
      update public.quotations set status = 'accepted' where id = p_quotation and status <> 'accepted';
    end if;
    prefix := 'INV-' || extract(year from p_date)::int || '-';
    select coalesce(max(substring(invoice_number from '(\d+)$')::int), 0) + 1 into nxt
      from public.invoices where business_id = p_business and invoice_number like prefix || '%';
    insert into public.invoices (business_id, customer_id, quotation_id, invoice_number, invoice_date, due_date, created_by)
    values (p_business, p_customer, p_quotation, prefix || lpad(nxt::text, greatest(3, length(nxt::text)), '0'), p_date, p_due, auth.uid())
    returning id into iid;
  else
    iid := p_id;
    perform 1 from public.invoices where id = iid and business_id = p_business and status = 'draft' for update;
    if not found then raise exception 'Only draft invoices can be edited'; end if;
    delete from public.invoice_items where invoice_id = iid;
  end if;

  insert into public.invoice_items (invoice_id, line_no, product_name, description, quantity, unit_price, discount_amount)
  select iid, x.pos, x.item->>'product_name', x.item->>'description', (x.item->>'quantity')::numeric,
         (x.item->>'unit_price')::numeric, coalesce((x.item->>'discount_amount')::numeric, 0)
  from jsonb_array_elements(p_items) with ordinality as x(item, pos);

  select sum(line_total) into sub from public.invoice_items where invoice_id = iid;
  update public.invoices
     set customer_id = p_customer, invoice_date = p_date, due_date = p_due, terms_conditions = p_terms, notes = p_notes,
         subtotal = sub, discount_amount = coalesce(p_discount, 0), total_amount = sub - coalesce(p_discount, 0)
   where id = iid;
  perform public._log(p_business, case when p_id is null then 'create' else 'update' end, 'invoice', iid);
  return iid;
end $$;

-- Allowed steps: draft > sent or paid, sent > paid or cancelled, paid > sent (undo).
-- Cancelling and undoing a payment need an owner or admin.
create function public.set_invoice_status(p_invoice uuid, p_status text, p_paid_on date default null) returns void
language plpgsql security definer set search_path = public as $$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_invoice for update;
  if not found or not public.has_role(i.business_id, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_status is null or (i.status, p_status) not in (('draft','sent'), ('draft','paid'), ('sent','paid'), ('sent','cancelled'), ('paid','sent')) then
    raise exception 'This invoice cannot be changed from % to %', i.status, coalesce(p_status, 'nothing');
  end if;
  if (p_status = 'cancelled' or i.status = 'paid') and not public.has_role(i.business_id, array['owner','admin']) then
    raise exception 'Only an owner or admin can do this';
  end if;
  update public.invoices
     set status = p_status, paid_on = case when p_status = 'paid' then coalesce(p_paid_on, current_date) end
   where id = p_invoice;
  perform public._log(i.business_id, 'status_' || p_status, 'invoice', p_invoice);
end $$;

-- Only drafts can be deleted. An invoice that was sent is cancelled instead, so its number stays in the records.
create function public.delete_invoice(p_invoice uuid) returns void
language plpgsql security definer set search_path = public as $$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_invoice for update;
  if not found or not public.has_role(i.business_id, array['owner','admin']) then raise exception 'Not allowed'; end if;
  if i.status <> 'draft' then raise exception 'Only draft invoices can be deleted. Cancel it instead.'; end if;
  delete from public.invoices where id = p_invoice;
  perform public._log(i.business_id, 'delete', 'invoice', p_invoice);
end $$;

-- Reading: team members only. Writing: only through the functions above.
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
create policy invoices_select on public.invoices for select using (public.is_member(business_id));
create policy invoice_items_select on public.invoice_items for select using (
  exists (select 1 from public.invoices i where i.id = invoice_id and public.is_member(i.business_id)));
revoke all on public.invoices, public.invoice_items from anon, authenticated;
grant select on public.invoices, public.invoice_items to authenticated;

revoke all on function public.save_invoice(uuid, uuid, uuid, date, date, numeric, text, text, jsonb, uuid),
  public.set_invoice_status(uuid, text, date), public.delete_invoice(uuid) from public, anon, authenticated;
grant execute on function public.save_invoice(uuid, uuid, uuid, date, date, numeric, text, text, jsonb, uuid),
  public.set_invoice_status(uuid, text, date), public.delete_invoice(uuid) to authenticated;

commit;
