-- =====================================================================
-- CredTrack migration 002 - Other business expenses, business time zone,
-- duplicate-payment protection. Adds to schema.sql; no data is removed.
-- Run once in Supabase Dashboard > SQL Editor.
-- =====================================================================
begin;

-- ---------- Business time zone ----------------------------------------
-- "Today" used to be UTC, which is yesterday in Sri Lanka until 05:30.
-- The check makes an unknown time zone name fail when it is saved.
alter table public.businesses add column timezone text not null default 'Asia/Colombo'
  check (timezone(timezone, timestamptz '2000-01-01 00:00+00') is not null);

create function public.business_today(b uuid) returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce((select timezone from public.businesses where id = b), 'Asia/Colombo'))::date;
$$;

-- ---------- Audit details ---------------------------------------------
alter table public.audit_logs add column details jsonb;

-- ---------- Expense tables (separate from purchases and payments) ------
create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 40),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index expense_categories_name_unique on public.expense_categories (business_id, lower(name));

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category_id uuid not null references public.expense_categories(id),
  amount numeric(12,2) not null check (amount > 0),
  expense_date date not null,
  description text not null check (length(trim(description)) > 0),
  notes text,
  payment_method text not null check (payment_method in ('cash','bank_transfer','card','other')),
  reference_number text,
  status text not null default 'active' check (status in ('active','void')),
  voided_at timestamptz,
  voided_by uuid references public.profiles(id),
  void_reason text,
  client_ref uuid,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id),
  updated_at timestamptz,
  unique (business_id, client_ref)
);
create index on public.expenses (business_id, expense_date);
create index on public.expenses (category_id);

create trigger expenses_same_business before insert or update of category_id on public.expenses
  for each row execute function public.enforce_same_business('expense_categories', 'category_id');

-- ---------- Default categories ----------------------------------------
create function public._seed_expense_categories() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.expense_categories (business_id, name)
  select new.id, c from unnest(array['Electricity','Water','Internet','Transport','Rent','Salaries',
                                     'Maintenance','Fuel','Office expenses','Miscellaneous']) c;
  return new;
end $$;
create trigger businesses_seed_expense_categories after insert on public.businesses
  for each row execute function public._seed_expense_categories();

insert into public.expense_categories (business_id, name)
select b.id, c from public.businesses b
cross join unnest(array['Electricity','Water','Internet','Transport','Rent','Salaries',
                        'Maintenance','Fuel','Office expenses','Miscellaneous']) c
on conflict do nothing;

-- ---------- Expense RPCs ----------------------------------------------
create function public.save_expense_category(p_business uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  select id into cid from public.expense_categories where business_id = p_business and lower(name) = lower(trim(p_name));
  if found then return cid; end if;
  insert into public.expense_categories (business_id, name) values (p_business, trim(p_name)) returning id into cid;
  perform public._log(p_business, 'create', 'expense_category', cid);
  return cid;
end $$;

-- Creates (p_id is null) or edits an active expense. p_client_ref makes a repeated create return the first one.
create function public.save_expense(
  p_id uuid, p_business uuid, p_category uuid, p_amount numeric, p_date date, p_description text,
  p_method text, p_reference text, p_notes text, p_client_ref uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare eid uuid; old public.expenses;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Expense amount must be positive'; end if;
  if p_amount <> round(p_amount, 2) then raise exception 'Use at most 2 decimals'; end if;
  if p_date is null or p_date > public.business_today(p_business) then raise exception 'Expense date cannot be in the future'; end if;

  if p_id is null then
    insert into public.expenses (business_id, category_id, amount, expense_date, description, payment_method,
                                 reference_number, notes, client_ref, created_by)
    values (p_business, p_category, p_amount, p_date, trim(p_description), p_method,
            nullif(trim(p_reference), ''), nullif(trim(p_notes), ''), p_client_ref, auth.uid())
    on conflict (business_id, client_ref) do nothing returning id into eid;
    if eid is null then
      select id into eid from public.expenses where business_id = p_business and client_ref = p_client_ref;
      return eid;
    end if;
    perform public._log(p_business, 'create', 'expense', eid);
    return eid;
  end if;

  select * into old from public.expenses where id = p_id and business_id = p_business for update;
  if not found then raise exception 'Expense not found'; end if;
  if old.status <> 'active' then raise exception 'A void expense cannot be edited'; end if;
  update public.expenses
     set category_id = p_category, amount = p_amount, expense_date = p_date, description = trim(p_description),
         payment_method = p_method, reference_number = nullif(trim(p_reference), ''), notes = nullif(trim(p_notes), ''),
         updated_by = auth.uid(), updated_at = now()
   where id = p_id;
  insert into public.audit_logs (business_id, user_id, action, entity_type, entity_id, details)
  values (p_business, auth.uid(), 'update', 'expense', p_id, jsonb_build_object(
    'old', jsonb_build_object('amount', old.amount, 'date', old.expense_date, 'category_id', old.category_id, 'description', old.description, 'method', old.payment_method),
    'new', jsonb_build_object('amount', p_amount, 'date', p_date, 'category_id', p_category, 'description', trim(p_description), 'method', p_method)));
  return p_id;
end $$;

create function public.void_expense(p_expense uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare e public.expenses;
begin
  select * into e from public.expenses where id = p_expense for update;
  if not found or not public.has_role(e.business_id, array['owner','admin']) then raise exception 'Only an owner or admin can void an expense'; end if;
  if e.status <> 'active' then raise exception 'Expense is already void'; end if;
  if p_reason is null or length(trim(p_reason)) = 0 then raise exception 'A reason is required'; end if;
  update public.expenses set status = 'void', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason) where id = p_expense;
  insert into public.audit_logs (business_id, user_id, action, entity_type, entity_id, details)
  values (e.business_id, auth.uid(), 'void', 'expense', p_expense, jsonb_build_object('amount', e.amount, 'reason', trim(p_reason)));
end $$;

-- Today / this month / this year, in the business time zone. Void expenses are excluded.
create function public.expense_summary(p_business uuid)
returns table (today_total numeric, month_total numeric, year_total numeric)
language sql stable security invoker set search_path = public as $$
  with d as (select public.business_today(p_business) as t)
  select coalesce(sum(e.amount) filter (where e.expense_date = d.t), 0),
         coalesce(sum(e.amount) filter (where e.expense_date between date_trunc('month', d.t)::date and d.t), 0),
         coalesce(sum(e.amount) filter (where e.expense_date between date_trunc('year', d.t)::date and d.t), 0)
  from d left join public.expenses e on e.business_id = p_business and e.status = 'active'
  group by d.t;
$$;

-- ---------- Duplicate-payment protection -------------------------------
-- Same function as before plus p_client_ref: if the phone retries after a lost
-- connection, the first payment is returned instead of recording a second one.
alter table public.payments add column client_ref uuid;
alter table public.payments add constraint payments_client_ref_unique unique (business_id, client_ref);

drop function public.record_payment(uuid, uuid, numeric, text, timestamptz, text, text, text, jsonb);
create function public.record_payment(
  p_business uuid, p_shop uuid, p_amount numeric, p_method text, p_date timestamptz,
  p_reference text, p_notes text, p_mode text, p_allocations jsonb default '[]'::jsonb, p_client_ref uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Payment amount must be positive'; end if;
  if not exists (select 1 from public.shops where id = p_shop and business_id = p_business) then
    raise exception 'Shop not found';
  end if;
  insert into public.payments (business_id, shop_id, amount, payment_method, payment_date, reference_number, notes, created_by, client_ref)
  values (p_business, p_shop, p_amount, p_method, coalesce(p_date, now()), p_reference, p_notes, auth.uid(), p_client_ref)
  on conflict (business_id, client_ref) do nothing returning id into pid;
  if pid is null then
    select id into pid from public.payments where business_id = p_business and client_ref = p_client_ref;
    return pid;
  end if;
  perform public._allocate(pid, p_mode, p_allocations);
  perform public._log(p_business, 'create', 'payment', pid);
  return pid;
end $$;

-- ---------- Use the business date for alerts and quotation expiry -------
create or replace function public.expire_quotations(p_business uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then return 0; end if;
  update public.quotations set status = 'expired'
   where business_id = p_business and status in ('draft','sent') and valid_until < public.business_today(p_business);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.generate_due_notifications(p_business uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int; today date := public.business_today(p_business);
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then return 0; end if;
  insert into public.notifications (user_id, business_id, title, message, notification_type, entity_id)
  select m.user_id, p_business,
         case when pb.due_date < today then 'Overdue payment' else 'Payment due soon' end,
         s.shop_name || ' - invoice ' || pb.invoice_number || ': ' || pb.outstanding::text ||
           ' outstanding, due ' || pb.due_date::text,
         case when pb.due_date < today then 'overdue' else 'due_soon' end,
         pb.purchase_id
  from public.purchase_balances pb
  join public.shops s on s.id = pb.shop_id
  join public.business_members m on m.business_id = p_business and m.status = 'active'
                                and m.role in ('owner','admin','staff')
  where pb.business_id = p_business and pb.outstanding > 0 and pb.due_date is not null
    and pb.due_date <= today + 3
    and not exists (select 1 from public.notifications x
                    where x.user_id = m.user_id and x.entity_id = pb.purchase_id
                      and x.notification_type = case when pb.due_date < today then 'overdue' else 'due_soon' end);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- Security ---------------------------------------------------
alter table public.expense_categories enable row level security;
alter table public.expenses enable row level security;
create policy expense_categories_select on public.expense_categories for select using (public.is_member(business_id));
create policy expenses_select on public.expenses for select using (public.is_member(business_id));

revoke all on public.expense_categories, public.expenses from anon, authenticated;
grant select on public.expense_categories, public.expenses to authenticated;

revoke all on function public._seed_expense_categories() from public, anon, authenticated;
revoke all on function public.business_today(uuid), public.save_expense_category(uuid, text),
  public.save_expense(uuid, uuid, uuid, numeric, date, text, text, text, text, uuid), public.void_expense(uuid, text),
  public.expense_summary(uuid),
  public.record_payment(uuid, uuid, numeric, text, timestamptz, text, text, text, jsonb, uuid) from public, anon;
grant execute on function public.business_today(uuid), public.save_expense_category(uuid, text),
  public.save_expense(uuid, uuid, uuid, numeric, date, text, text, text, text, uuid), public.void_expense(uuid, text),
  public.expense_summary(uuid),
  public.record_payment(uuid, uuid, numeric, text, timestamptz, text, text, text, jsonb, uuid) to authenticated;

commit;
