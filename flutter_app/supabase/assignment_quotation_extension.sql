-- Additive quotation support for the assignment Supabase schema.
-- Prerequisite: assignment_schema.sql must already be applied (including
-- public.has_role, public.is_member, public.customers, and public.set_updated_at).

create table if not exists public.quotations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id),
  quotation_number text not null,
  quotation_date date not null default current_date,
  valid_until date,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'accepted', 'rejected', 'expired', 'cancelled')),
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, quotation_number),
  check (valid_until is null or valid_until >= quotation_date),
  check (discount_amount <= subtotal),
  check (total_amount = subtotal - discount_amount)
);

create index if not exists quotations_business_date
  on public.quotations (business_id, quotation_date desc);
create index if not exists quotations_customer
  on public.quotations (customer_id);

create table if not exists public.quotation_items (
  id uuid primary key default gen_random_uuid(),
  quotation_id uuid not null references public.quotations(id) on delete cascade,
  line_no integer not null,
  product_name text not null check (length(trim(product_name)) > 0),
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price > 0),
  line_total numeric(12,2) generated always as (
    round(quantity * unit_price, 2)
  ) stored,
  unique (quotation_id, line_no)
);

create index if not exists quotation_items_quotation
  on public.quotation_items (quotation_id);

drop trigger if exists quotations_updated on public.quotations;
create trigger quotations_updated before update on public.quotations
for each row execute function public.set_updated_at();

alter table public.quotations enable row level security;
alter table public.quotation_items enable row level security;

drop policy if exists quotations_select on public.quotations;
create policy quotations_select on public.quotations for select
  using (public.is_member(business_id));

drop policy if exists quotation_items_select on public.quotation_items;
create policy quotation_items_select on public.quotation_items for select
  using (exists (
    select 1
    from public.quotations q
    where q.id = quotation_id
      and public.is_member(q.business_id)
  ));

-- All writes go through these checked functions. In particular, callers cannot
-- supply totals, cross-business customer ids, or change rows with direct DML.
revoke all on public.quotations, public.quotation_items
  from public, anon, authenticated;
grant select on public.quotations, public.quotation_items to authenticated;

create or replace function public.create_quotation(
  p_business uuid,
  p_customer uuid,
  p_date date,
  p_valid_until date,
  p_discount numeric,
  p_notes text,
  p_items jsonb
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_quotation uuid;
  v_number text;
  v_subtotal numeric(12,2);
  v_discount numeric(12,2);
begin
  if not public.has_role(p_business, array['owner', 'admin', 'staff']) then
    raise exception 'Not allowed';
  end if;
  if not exists (
    select 1 from public.customers
    where id = p_customer and business_id = p_business
  ) then
    raise exception 'Customer not found in this business';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'A quotation needs at least one item';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_items) as x(item)
    where nullif(trim(x.item->>'product_name'), '') is null
       or coalesce((x.item->>'quantity')::numeric, 0) <= 0
       or coalesce((x.item->>'unit_price')::numeric, 0) <= 0
  ) then
    raise exception 'Each item needs a description, positive quantity, and positive price';
  end if;
  if p_valid_until is not null and p_valid_until < coalesce(p_date, current_date) then
    raise exception 'Validity date cannot be before the quotation date';
  end if;

  select round(coalesce(sum(
    round(
      round((x.item->>'quantity')::numeric, 3)
      * round((x.item->>'unit_price')::numeric, 2),
      2
    )
  ), 0), 2)
  into v_subtotal
  from jsonb_array_elements(p_items) as x(item);
  v_discount := round(coalesce(p_discount, 0), 2);
  if v_discount < 0 or v_discount > v_subtotal then
    raise exception 'Discount must be between zero and the subtotal';
  end if;

  v_number := 'QT-' || to_char(coalesce(p_date, current_date), 'YYYYMMDD')
    || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.quotations (
    business_id, customer_id, quotation_number, quotation_date, valid_until,
    subtotal, discount_amount, total_amount, notes, created_by
  )
  values (
    p_business, p_customer, v_number, coalesce(p_date, current_date),
    p_valid_until, v_subtotal, v_discount, v_subtotal - v_discount,
    nullif(trim(p_notes), ''), auth.uid()
  )
  returning id into v_quotation;

  insert into public.quotation_items (
    quotation_id, line_no, product_name, quantity, unit_price
  )
  select
    v_quotation,
    x.ordinality::integer,
    trim(x.item->>'product_name'),
    (x.item->>'quantity')::numeric,
    (x.item->>'unit_price')::numeric
  from jsonb_array_elements(p_items) with ordinality as x(item, ordinality);

  return v_quotation;
end $$;

create or replace function public.update_quotation(
  p_quotation uuid,
  p_customer uuid,
  p_date date,
  p_valid_until date,
  p_discount numeric,
  p_notes text,
  p_items jsonb
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_business uuid;
  v_subtotal numeric(12,2);
  v_discount numeric(12,2);
begin
  select business_id into v_business
  from public.quotations
  where id = p_quotation
  for update;
  if not found or not public.has_role(
    v_business, array['owner', 'admin', 'staff']
  ) then
    raise exception 'Quotation not found or not allowed';
  end if;
  if not exists (
    select 1 from public.quotations
    where id = p_quotation and status = 'draft'
  ) then
    raise exception 'Only draft quotations can be edited';
  end if;
  if not exists (
    select 1 from public.customers
    where id = p_customer and business_id = v_business
  ) then
    raise exception 'Customer not found in this business';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'A quotation needs at least one item';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_items) as x(item)
    where nullif(trim(x.item->>'product_name'), '') is null
       or coalesce((x.item->>'quantity')::numeric, 0) <= 0
       or coalesce((x.item->>'unit_price')::numeric, 0) <= 0
  ) then
    raise exception 'Each item needs a description, positive quantity, and positive price';
  end if;
  if p_valid_until is not null and p_valid_until < coalesce(p_date, current_date) then
    raise exception 'Validity date cannot be before the quotation date';
  end if;

  select round(coalesce(sum(
    round(
      round((x.item->>'quantity')::numeric, 3)
      * round((x.item->>'unit_price')::numeric, 2),
      2
    )
  ), 0), 2)
  into v_subtotal
  from jsonb_array_elements(p_items) as x(item);
  v_discount := round(coalesce(p_discount, 0), 2);
  if v_discount < 0 or v_discount > v_subtotal then
    raise exception 'Discount must be between zero and the subtotal';
  end if;

  update public.quotations
  set customer_id = p_customer,
      quotation_date = coalesce(p_date, current_date),
      valid_until = p_valid_until,
      subtotal = v_subtotal,
      discount_amount = v_discount,
      total_amount = v_subtotal - v_discount,
      notes = nullif(trim(p_notes), '')
  where id = p_quotation;

  delete from public.quotation_items where quotation_id = p_quotation;
  insert into public.quotation_items (
    quotation_id, line_no, product_name, quantity, unit_price
  )
  select
    p_quotation,
    x.ordinality::integer,
    trim(x.item->>'product_name'),
    (x.item->>'quantity')::numeric,
    (x.item->>'unit_price')::numeric
  from jsonb_array_elements(p_items) with ordinality as x(item, ordinality);
end $$;

create or replace function public.set_quotation_status(
  p_quotation uuid,
  p_status text
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_business uuid;
  v_current text;
begin
  select business_id, status into v_business, v_current
  from public.quotations
  where id = p_quotation
  for update;
  if not found or not public.has_role(
    v_business, array['owner', 'admin', 'staff']
  ) then
    raise exception 'Quotation not found or not allowed';
  end if;

  if not (
    (v_current = 'draft' and p_status in ('sent', 'cancelled'))
    or (v_current = 'sent' and p_status in ('accepted', 'rejected', 'expired', 'cancelled'))
  ) then
    raise exception 'Invalid quotation status transition';
  end if;
  update public.quotations set status = p_status where id = p_quotation;
end $$;

create or replace function public.delete_quotation(p_quotation uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_business uuid;
begin
  select business_id into v_business
  from public.quotations
  where id = p_quotation and status = 'draft'
  for update;
  if not found or not public.has_role(
    v_business, array['owner', 'admin', 'staff']
  ) then
    raise exception 'Only a draft quotation in your business can be deleted';
  end if;
  delete from public.quotations where id = p_quotation;
end $$;

revoke all on function public.create_quotation(uuid, uuid, date, date, numeric, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_quotation(uuid, uuid, date, date, numeric, text, jsonb)
  to authenticated;
revoke all on function public.update_quotation(uuid, uuid, date, date, numeric, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.update_quotation(uuid, uuid, date, date, numeric, text, jsonb)
  to authenticated;
revoke all on function public.set_quotation_status(uuid, text)
  from public, anon, authenticated;
grant execute on function public.set_quotation_status(uuid, text)
  to authenticated;
revoke all on function public.delete_quotation(uuid)
  from public, anon, authenticated;
grant execute on function public.delete_quotation(uuid)
  to authenticated;
