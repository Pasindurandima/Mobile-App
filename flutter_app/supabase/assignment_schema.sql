-- CredTrack COM640 - Assignment database schema
-- Run this file once in the NEW Supabase project's SQL Editor.
-- It does not connect to or modify any existing/live project.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  business_name text not null check (length(trim(business_name)) > 0),
  owner_id uuid not null references public.profiles(id),
  currency_code text not null default 'LKR',
  phone text,
  address text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.business_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'staff', 'viewer')),
  status text not null default 'active' check (status in ('active', 'removed')),
  joined_at timestamptz not null default now(),
  unique (business_id, user_id)
);

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  supplier_name text not null check (length(trim(supplier_name)) > 0),
  phone text,
  address text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, supplier_name)
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_name text not null check (length(trim(product_name)) > 0),
  unit text,
  cost_price numeric(12,2) check (cost_price > 0),
  selling_price numeric(12,2) check (selling_price > 0),
  reorder_level numeric(12,3) check (reorder_level >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index products_name_unique on public.products (business_id, lower(product_name));

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id),
  invoice_number text not null check (length(trim(invoice_number)) > 0),
  purchase_date date not null default current_date,
  due_date date,
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (due_date is null or due_date >= purchase_date)
);
create unique index purchases_invoice_unique
  on public.purchases (business_id, supplier_id, lower(invoice_number));
create index purchases_business_date on public.purchases (business_id, purchase_date);

create table public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  product_name text not null check (length(trim(product_name)) > 0),
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price > 0),
  line_total numeric(12,2) generated always as (round(quantity * unit_price, 2)) stored
);
create index purchase_items_purchase on public.purchase_items (purchase_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id),
  amount numeric(12,2) not null check (amount > 0),
  payment_method text not null check (
    payment_method in ('cash', 'bank_transfer', 'cheque', 'card', 'other')
  ),
  payment_date timestamptz not null default now(),
  reference_number text,
  notes text,
  status text not null default 'active' check (status in ('active', 'reversed')),
  reversal_reason text,
  reversed_at timestamptz,
  reversed_by uuid references public.profiles(id),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index payments_business_date on public.payments (business_id, payment_date);

create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id) on delete cascade,
  purchase_id uuid not null references public.purchases(id),
  allocated_amount numeric(12,2) not null check (allocated_amount > 0),
  allocation_type text not null check (allocation_type in ('auto', 'manual')),
  created_at timestamptz not null default now(),
  unique (payment_id, purchase_id)
);
create index payment_allocations_purchase on public.payment_allocations (purchase_id);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_name text not null check (length(trim(customer_name)) > 0),
  phone text,
  email text,
  address text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.customer_invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id),
  invoice_number text not null,
  invoice_date date not null default current_date,
  due_date date not null,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  paid_amount numeric(12,2) not null default 0 check (paid_amount >= 0),
  status text not null default 'sent' check (status in ('draft', 'sent', 'paid', 'cancelled')),
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, invoice_number),
  check (due_date >= invoice_date),
  check (discount_amount <= subtotal),
  check (paid_amount <= total_amount)
);
create index customer_invoices_business_date
  on public.customer_invoices (business_id, invoice_date);

create table public.customer_invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.customer_invoices(id) on delete cascade,
  line_no int not null,
  product_name text not null check (length(trim(product_name)) > 0),
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price > 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  line_total numeric(12,2) generated always as (
    round(quantity * unit_price, 2) - discount_amount
  ) stored,
  unique (invoice_id, line_no),
  check (discount_amount <= round(quantity * unit_price, 2))
);

create table public.customer_invoice_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  invoice_id uuid not null references public.customer_invoices(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  payment_method text not null check (
    payment_method in ('cash', 'bank_transfer', 'cheque', 'card', 'other')
  ),
  paid_on date not null,
  reference_number text,
  status text not null default 'active' check (status in ('active', 'reversed')),
  reversal_reason text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index customer_invoice_payments_invoice
  on public.customer_invoice_payments (invoice_id);

-- ---------------------------------------------------------------------------
-- Helpers and profile creation
-- ---------------------------------------------------------------------------

create function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.email, '')
  )
  on conflict (id) do update
    set full_name = excluded.full_name, email = excluded.email;
  return new;
end $$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

create function public.has_role(p_business uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.business_members
    where business_id = p_business
      and user_id = auth.uid()
      and status = 'active'
      and role = any(p_roles)
  );
$$;

create function public.is_member(p_business uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(p_business, array['owner', 'admin', 'staff', 'viewer']);
$$;

create function public.shares_business(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.business_members a
    join public.business_members b on b.business_id = a.business_id
    where a.user_id = auth.uid()
      and a.status = 'active'
      and b.user_id = p_user
      and b.status = 'active'
  );
$$;

create function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger businesses_updated before update on public.businesses
for each row execute function public.set_updated_at();
create trigger suppliers_updated before update on public.suppliers
for each row execute function public.set_updated_at();
create trigger products_updated before update on public.products
for each row execute function public.set_updated_at();
create trigger purchases_updated before update on public.purchases
for each row execute function public.set_updated_at();
create trigger customers_updated before update on public.customers
for each row execute function public.set_updated_at();
create trigger customer_invoices_updated before update on public.customer_invoices
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Derived views
-- ---------------------------------------------------------------------------

create view public.purchase_balances
with (security_invoker = true) as
select
  p.id as purchase_id,
  p.business_id,
  p.supplier_id,
  p.invoice_number,
  p.purchase_date,
  p.due_date,
  p.created_at,
  p.total_amount,
  coalesce(sum(pa.allocated_amount) filter (
    where py.status = 'active'
  ), 0)::numeric(12,2) as paid_amount,
  (p.total_amount - coalesce(sum(pa.allocated_amount) filter (
    where py.status = 'active'
  ), 0))::numeric(12,2) as outstanding
from public.purchases p
left join public.payment_allocations pa on pa.purchase_id = p.id
left join public.payments py on py.id = pa.payment_id
group by p.id;

create view public.supplier_balances
with (security_invoker = true) as
select
  s.id as supplier_id,
  s.business_id,
  s.supplier_name,
  s.phone,
  s.is_active,
  coalesce(sum(p.total_amount), 0)::numeric(12,2) as total_purchased,
  coalesce(sum(pb.paid_amount), 0)::numeric(12,2) as total_allocated,
  coalesce(sum(pb.outstanding), 0)::numeric(12,2) as outstanding
from public.suppliers s
left join public.purchases p on p.supplier_id = s.id
left join public.purchase_balances pb on pb.purchase_id = p.id
group by s.id;

create view public.customer_invoice_balances
with (security_invoker = true) as
select
  i.*,
  (i.total_amount - i.paid_amount)::numeric(12,2) as outstanding
from public.customer_invoices i;

create view public.product_stock
with (security_invoker = true) as
select
  p.id as product_id,
  p.business_id,
  p.product_name,
  p.unit,
  p.cost_price,
  p.selling_price,
  p.reorder_level,
  p.is_active,
  coalesce(sum(m.quantity) filter (where m.quantity > 0), 0)::numeric(12,3) as bought,
  coalesce(-sum(m.quantity) filter (where m.quantity < 0), 0)::numeric(12,3) as sold,
  coalesce(sum(m.quantity), 0)::numeric(12,3) as stock_quantity
from public.products p
left join (
  select
    pur.business_id,
    lower(trim(pi.product_name)) as name_key,
    pi.quantity
  from public.purchase_items pi
  join public.purchases pur on pur.id = pi.purchase_id
  union all
  select
    inv.business_id,
    lower(trim(ci.product_name)) as name_key,
    -ci.quantity
  from public.customer_invoice_items ci
  join public.customer_invoices inv on inv.id = ci.invoice_id
  where inv.status in ('sent', 'paid')
) m
  on m.business_id = p.business_id
  and m.name_key = lower(trim(p.product_name))
group by p.id;

-- ---------------------------------------------------------------------------
-- Business and financial functions
-- ---------------------------------------------------------------------------

create function public.create_business(
  p_name text,
  p_currency text,
  p_phone text default null,
  p_address text default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if length(trim(p_name)) < 2 then
    raise exception 'Enter a business name';
  end if;

  insert into public.businesses (
    business_name, owner_id, currency_code, phone, address
  )
  values (
    trim(p_name),
    auth.uid(),
    upper(coalesce(nullif(trim(p_currency), ''), 'LKR')),
    nullif(trim(p_phone), ''),
    nullif(trim(p_address), '')
  )
  returning id into v_id;

  insert into public.business_members (business_id, user_id, role)
  values (v_id, auth.uid(), 'owner');

  return v_id;
end $$;

create function public.create_purchase(
  p_business uuid,
  p_supplier uuid,
  p_invoice text,
  p_date date,
  p_due date,
  p_notes text,
  p_items jsonb
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_purchase uuid;
  v_total numeric;
begin
  if not public.has_role(p_business, array['owner', 'admin', 'staff']) then
    raise exception 'Not allowed';
  end if;
  if not exists (
    select 1 from public.suppliers
    where id = p_supplier and business_id = p_business and is_active
  ) then
    raise exception 'Supplier not found or inactive';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'A purchase needs at least one item';
  end if;

  insert into public.purchases (
    business_id, supplier_id, invoice_number, purchase_date,
    due_date, notes, created_by
  )
  values (
    p_business, p_supplier, trim(p_invoice), coalesce(p_date, current_date),
    p_due, nullif(trim(p_notes), ''), auth.uid()
  )
  returning id into v_purchase;

  insert into public.purchase_items (
    purchase_id, product_name, quantity, unit_price
  )
  select
    v_purchase,
    trim(x.item->>'product_name'),
    (x.item->>'quantity')::numeric,
    (x.item->>'unit_price')::numeric
  from jsonb_array_elements(p_items) as x(item);

  select sum(line_total)
  into v_total
  from public.purchase_items
  where purchase_id = v_purchase;

  update public.purchases
  set total_amount = v_total
  where id = v_purchase;

  -- Keep the product catalog useful, while old purchase lines remain immutable.
  insert into public.products (
    business_id, product_name, cost_price
  )
  select
    p_business,
    trim(x.item->>'product_name'),
    (x.item->>'unit_price')::numeric
  from jsonb_array_elements(p_items) as x(item)
  on conflict (business_id, lower(product_name))
  do update set cost_price = excluded.cost_price;

  return v_purchase;
end $$;

create function public.record_payment(
  p_business uuid,
  p_supplier uuid,
  p_amount numeric,
  p_method text,
  p_date timestamptz,
  p_reference text,
  p_notes text,
  p_mode text,
  p_allocations jsonb default '[]'::jsonb
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_payment uuid;
  v_credit numeric;
  v_outstanding numeric;
  v_applied numeric;
  v_record record;
  v_allocation record;
begin
  if not public.has_role(p_business, array['owner', 'admin', 'staff']) then
    raise exception 'Not allowed';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Payment amount must be positive';
  end if;
  if not exists (
    select 1 from public.suppliers
    where id = p_supplier and business_id = p_business
  ) then
    raise exception 'Supplier not found';
  end if;
  if p_mode not in ('auto', 'manual', 'none') then
    raise exception 'Invalid allocation mode';
  end if;

  insert into public.payments (
    business_id, supplier_id, amount, payment_method, payment_date,
    reference_number, notes, created_by
  )
  values (
    p_business, p_supplier, round(p_amount, 2), p_method,
    coalesce(p_date, now()), nullif(trim(p_reference), ''),
    nullif(trim(p_notes), ''), auth.uid()
  )
  returning id into v_payment;

  v_credit := round(p_amount, 2);

  if p_mode = 'auto' then
    -- Lock the supplier's purchases before calculating FIFO allocations.
    perform 1
    from public.purchases
    where business_id = p_business
      and supplier_id = p_supplier
    order by purchase_date, created_at, id
    for update;

    for v_record in
      select purchase_id, outstanding
      from public.purchase_balances
      where business_id = p_business
        and supplier_id = p_supplier
        and outstanding > 0
      order by purchase_date, created_at, purchase_id
    loop
      exit when v_credit <= 0;
      v_applied := least(v_credit, v_record.outstanding);
      insert into public.payment_allocations (
        payment_id, purchase_id, allocated_amount, allocation_type
      )
      values (v_payment, v_record.purchase_id, v_applied, 'auto');
      v_credit := v_credit - v_applied;
    end loop;
  elsif p_mode = 'manual' then
    for v_allocation in
      select *
      from jsonb_to_recordset(coalesce(p_allocations, '[]'::jsonb))
        as x(purchase_id uuid, amount numeric)
    loop
      if v_allocation.amount is null or v_allocation.amount <= 0 then
        raise exception 'Allocation amount must be positive';
      end if;
      select outstanding
      into v_outstanding
      from public.purchase_balances
      where purchase_id = v_allocation.purchase_id
        and business_id = p_business
        and supplier_id = p_supplier;
      if not found then
        raise exception 'Purchase does not belong to this supplier';
      end if;
      if v_allocation.amount > v_outstanding then
        raise exception 'Allocation exceeds purchase outstanding amount';
      end if;
      if v_allocation.amount > v_credit then
        raise exception 'Allocation exceeds unallocated payment amount';
      end if;
      insert into public.payment_allocations (
        payment_id, purchase_id, allocated_amount, allocation_type
      )
      values (
        v_payment, v_allocation.purchase_id,
        round(v_allocation.amount, 2), 'manual'
      );
      v_credit := v_credit - round(v_allocation.amount, 2);
    end loop;
  end if;

  return v_payment;
end $$;

create function public.reverse_payment(
  p_payment uuid,
  p_reason text
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_payment public.payments;
begin
  select * into v_payment
  from public.payments
  where id = p_payment
  for update;

  if not found or not public.has_role(
    v_payment.business_id, array['owner', 'admin']
  ) then
    raise exception 'Only an owner or admin can reverse a payment';
  end if;
  if v_payment.status <> 'active' then
    raise exception 'Payment is already reversed';
  end if;
  if length(trim(p_reason)) = 0 then
    raise exception 'A reason is required';
  end if;

  update public.payments
  set status = 'reversed',
      reversal_reason = trim(p_reason),
      reversed_at = now(),
      reversed_by = auth.uid()
  where id = p_payment;
end $$;

create function public.create_customer_invoice(
  p_business uuid,
  p_customer uuid,
  p_date date,
  p_due date,
  p_discount numeric,
  p_notes text,
  p_items jsonb
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_invoice uuid;
  v_subtotal numeric;
  v_number text;
  v_next int;
begin
  if not public.has_role(p_business, array['owner', 'admin', 'staff']) then
    raise exception 'Not allowed';
  end if;
  if not exists (
    select 1 from public.customers
    where id = p_customer and business_id = p_business
  ) then
    raise exception 'Customer not found';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'An invoice needs at least one item';
  end if;

  perform pg_advisory_xact_lock(hashtext('invoice:' || p_business::text));
  select coalesce(max(substring(invoice_number from '(\d+)$')::int), 0) + 1
  into v_next
  from public.customer_invoices
  where business_id = p_business
    and invoice_number like 'INV-' || extract(year from p_date)::int || '-%';
  v_number := 'INV-' || extract(year from p_date)::int || '-'
    || lpad(v_next::text, 3, '0');

  insert into public.customer_invoices (
    business_id, customer_id, invoice_number, invoice_date,
    due_date, discount_amount, notes, created_by
  )
  values (
    p_business, p_customer, v_number, p_date, p_due,
    coalesce(p_discount, 0), nullif(trim(p_notes), ''), auth.uid()
  )
  returning id into v_invoice;

  insert into public.customer_invoice_items (
    invoice_id, line_no, product_name, quantity,
    unit_price, discount_amount
  )
  select
    v_invoice,
    x.pos,
    trim(x.item->>'product_name'),
    (x.item->>'quantity')::numeric,
    (x.item->>'unit_price')::numeric,
    coalesce((x.item->>'discount_amount')::numeric, 0)
  from jsonb_array_elements(p_items) with ordinality as x(item, pos);

  select sum(line_total)
  into v_subtotal
  from public.customer_invoice_items
  where invoice_id = v_invoice;

  update public.customer_invoices
  set subtotal = v_subtotal,
      total_amount = v_subtotal - coalesce(p_discount, 0),
      status = 'sent'
  where id = v_invoice;

  return v_invoice;
end $$;

create function public.record_customer_invoice_payment(
  p_invoice uuid,
  p_amount numeric,
  p_method text,
  p_date date,
  p_reference text default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_invoice public.customer_invoices;
  v_payment uuid;
begin
  select * into v_invoice
  from public.customer_invoices
  where id = p_invoice
  for update;

  if not found or not public.has_role(
    v_invoice.business_id, array['owner', 'admin', 'staff']
  ) then
    raise exception 'Not allowed';
  end if;
  if v_invoice.status not in ('sent', 'paid') then
    raise exception 'Invoice is not open';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Payment amount must be positive';
  end if;
  if p_amount > v_invoice.total_amount - v_invoice.paid_amount then
    raise exception 'Payment exceeds invoice outstanding amount';
  end if;

  insert into public.customer_invoice_payments (
    business_id, invoice_id, amount, payment_method,
    paid_on, reference_number, created_by
  )
  values (
    v_invoice.business_id, p_invoice, round(p_amount, 2), p_method,
    coalesce(p_date, current_date), nullif(trim(p_reference), ''),
    auth.uid()
  )
  returning id into v_payment;

  update public.customer_invoices
  set paid_amount = paid_amount + round(p_amount, 2),
      status = case
        when paid_amount + round(p_amount, 2) >= total_amount
          then 'paid'
        else 'sent'
      end
  where id = p_invoice;

  return v_payment;
end $$;

create function public.dashboard_summary(p_business uuid)
returns table (
  total_supplier_outstanding numeric,
  total_customer_outstanding numeric,
  total_purchases numeric,
  total_supplier_payments numeric,
  total_customer_invoices numeric,
  total_customer_paid numeric
)
language sql stable security definer set search_path = public as $$
  select
    coalesce((
      select sum(pb.outstanding)
      from public.purchase_balances pb
      where pb.business_id = p_business
    ), 0)::numeric,
    coalesce((
      select sum(ci.outstanding)
      from public.customer_invoice_balances ci
      where ci.business_id = p_business
        and ci.status in ('sent', 'paid')
    ), 0)::numeric,
    coalesce((
      select sum(p.total_amount)
      from public.purchases p
      where p.business_id = p_business
    ), 0)::numeric,
    coalesce((
      select sum(py.amount)
      from public.payments py
      where py.business_id = p_business
        and py.status = 'active'
    ), 0)::numeric,
    coalesce((
      select sum(ci.total_amount)
      from public.customer_invoice_balances ci
      where ci.business_id = p_business
        and ci.status in ('sent', 'paid')
    ), 0)::numeric,
    coalesce((
      select sum(ci.paid_amount)
      from public.customer_invoice_balances ci
      where ci.business_id = p_business
        and ci.status in ('sent', 'paid')
    ), 0)::numeric
  where public.is_member(p_business);
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.payments enable row level security;
alter table public.payment_allocations enable row level security;
alter table public.customers enable row level security;
alter table public.customer_invoices enable row level security;
alter table public.customer_invoice_items enable row level security;
alter table public.customer_invoice_payments enable row level security;

create policy profiles_select on public.profiles for select
  using (id = auth.uid() or public.shares_business(id));
create policy profiles_update on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

create policy businesses_select on public.businesses for select
  using (public.is_member(id));
create policy businesses_update on public.businesses for update
  using (public.has_role(id, array['owner', 'admin']))
  with check (public.has_role(id, array['owner', 'admin']));

create policy members_select on public.business_members for select
  using (public.is_member(business_id));

create policy suppliers_select on public.suppliers for select
  using (public.is_member(business_id));
create policy suppliers_write on public.suppliers for insert
  with check (public.has_role(business_id, array['owner', 'admin', 'staff']));
create policy suppliers_update on public.suppliers for update
  using (public.has_role(business_id, array['owner', 'admin', 'staff']))
  with check (public.has_role(business_id, array['owner', 'admin', 'staff']));

create policy products_select on public.products for select
  using (public.is_member(business_id));
create policy products_write on public.products for insert
  with check (public.has_role(business_id, array['owner', 'admin', 'staff']));
create policy products_update on public.products for update
  using (public.has_role(business_id, array['owner', 'admin', 'staff']))
  with check (public.has_role(business_id, array['owner', 'admin', 'staff']));

create policy customers_select on public.customers for select
  using (public.is_member(business_id));
create policy customers_write on public.customers for insert
  with check (public.has_role(business_id, array['owner', 'admin', 'staff']));
create policy customers_update on public.customers for update
  using (public.has_role(business_id, array['owner', 'admin', 'staff']))
  with check (public.has_role(business_id, array['owner', 'admin', 'staff']));

create policy purchases_select on public.purchases for select
  using (public.is_member(business_id));
create policy purchase_items_select on public.purchase_items for select
  using (exists (
    select 1 from public.purchases p
    where p.id = purchase_id and public.is_member(p.business_id)
  ));

create policy payments_select on public.payments for select
  using (public.is_member(business_id));
create policy allocations_select on public.payment_allocations for select
  using (exists (
    select 1 from public.payments py
    where py.id = payment_id and public.is_member(py.business_id)
  ));

create policy customer_invoices_select on public.customer_invoices for select
  using (public.is_member(business_id));
create policy customer_invoice_items_select on public.customer_invoice_items for select
  using (exists (
    select 1 from public.customer_invoices i
    where i.id = invoice_id and public.is_member(i.business_id)
  ));
create policy customer_invoice_payments_select
  on public.customer_invoice_payments for select
  using (public.is_member(business_id));

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
grant update on public.profiles, public.businesses to authenticated;
grant insert, update on public.suppliers, public.products, public.customers
  to authenticated;

revoke all on function public.create_business(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.create_business(text, text, text, text)
  to authenticated;

revoke all on function public.create_purchase(
  uuid, uuid, text, date, date, text, jsonb
) from public, anon, authenticated;
grant execute on function public.create_purchase(
  uuid, uuid, text, date, date, text, jsonb
) to authenticated;

revoke all on function public.record_payment(
  uuid, uuid, numeric, text, timestamptz, text, text, text, jsonb
) from public, anon, authenticated;
grant execute on function public.record_payment(
  uuid, uuid, numeric, text, timestamptz, text, text, text, jsonb
) to authenticated;

revoke all on function public.reverse_payment(uuid, text)
  from public, anon, authenticated;
grant execute on function public.reverse_payment(uuid, text)
  to authenticated;

revoke all on function public.create_customer_invoice(
  uuid, uuid, date, date, numeric, text, jsonb
) from public, anon, authenticated;
grant execute on function public.create_customer_invoice(
  uuid, uuid, date, date, numeric, text, jsonb
) to authenticated;

revoke all on function public.record_customer_invoice_payment(
  uuid, numeric, text, date, text
) from public, anon, authenticated;
grant execute on function public.record_customer_invoice_payment(
  uuid, numeric, text, date, text
) to authenticated;

revoke all on function public.dashboard_summary(uuid)
  from public, anon, authenticated;
grant execute on function public.dashboard_summary(uuid)
  to authenticated;
