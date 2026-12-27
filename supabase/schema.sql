-- =====================================================================
-- CredTrack - Supabase / PostgreSQL schema (COM640)
-- Run once in Supabase Dashboard > SQL Editor.
-- 14 tables + 2 views + RPC functions + Row Level Security.
-- All writes to financial tables go through SECURITY DEFINER functions
-- that validate role, business ownership and amounts.
-- =====================================================================

-- ---------- 1. TABLES -------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  created_at timestamptz not null default now()
);

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  business_name text not null check (length(trim(business_name)) > 0),
  owner_id uuid not null references public.profiles(id),
  currency_code text not null default 'LKR',
  phone text,
  address text,
  created_at timestamptz not null default now()
);

create table public.business_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner','admin','staff','viewer')),
  status text not null default 'active' check (status in ('active','removed')),
  joined_at timestamptz not null default now(),
  unique (business_id, user_id)
);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin','staff','viewer')),
  status text not null default 'pending' check (status in ('pending','accepted','declined','revoked')),
  invited_by uuid not null references public.profiles(id),
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now()
);

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  shop_name text not null check (length(trim(shop_name)) > 0),
  phone text,
  address text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, shop_name)
);

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  shop_id uuid not null references public.shops(id),
  invoice_number text not null check (length(trim(invoice_number)) > 0),
  purchase_date date not null default current_date,
  due_date date,
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (due_date is null or due_date >= purchase_date)
);
create unique index purchases_invoice_unique
  on public.purchases (business_id, shop_id, lower(invoice_number));

create table public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  product_name text not null check (length(trim(product_name)) > 0),
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price > 0),
  line_total numeric(12,2) generated always as (round(quantity * unit_price, 2)) stored
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  shop_id uuid not null references public.shops(id),
  amount numeric(12,2) not null check (amount > 0),
  payment_method text not null check (payment_method in ('cash','bank_transfer','cheque','card','other')),
  payment_date timestamptz not null default now(),
  reference_number text,
  notes text,
  status text not null default 'active' check (status in ('active','reversed')),
  reversed_at timestamptz,
  reversed_by uuid references public.profiles(id),
  reversal_reason text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id) on delete cascade,
  purchase_id uuid not null references public.purchases(id),
  allocated_amount numeric(12,2) not null check (allocated_amount > 0),
  allocation_type text not null check (allocation_type in ('auto','manual')),
  created_at timestamptz not null default now()
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_name text not null check (length(trim(customer_name)) > 0),
  phone text,
  email text,
  address text,
  notes text,
  created_at timestamptz not null default now()
);

create table public.quotations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id),
  quotation_number text not null,
  quotation_date date not null default current_date,
  valid_until date not null,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  status text not null default 'draft' check (status in ('draft','sent','accepted','rejected','expired')),
  terms_conditions text,
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (business_id, quotation_number),
  check (valid_until >= quotation_date),
  check (discount_amount <= subtotal)
);

create table public.quotation_items (
  id uuid primary key default gen_random_uuid(),
  quotation_id uuid not null references public.quotations(id) on delete cascade,
  product_name text not null check (length(trim(product_name)) > 0),
  description text,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price > 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  line_total numeric(12,2) generated always as (round(quantity * unit_price, 2) - discount_amount) stored,
  check (discount_amount <= round(quantity * unit_price, 2))
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid references public.profiles(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  title text not null,
  message text not null,
  notification_type text not null,
  entity_id uuid,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index on public.business_members (user_id);
create index on public.purchases (business_id, shop_id, purchase_date);
create index on public.payments (business_id, shop_id);
create index on public.payment_allocations (payment_id);
create index on public.payment_allocations (purchase_id);
create index on public.quotations (business_id, status);
create index on public.notifications (user_id, is_read);

-- ---------- 2. PROFILE TRIGGER ----------------------------------------

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''), coalesce(new.email, ''));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------- 3. HELPER FUNCTIONS ---------------------------------------

create function public.has_role(b uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.business_members m
    where m.business_id = b and m.user_id = auth.uid()
      and m.status = 'active' and m.role = any (roles));
$$;

create function public.is_member(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_role(b, array['owner','admin','staff','viewer']);
$$;

create function public.shares_business(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.business_members a
    join public.business_members c on c.business_id = a.business_id
    where a.user_id = auth.uid() and a.status = 'active'
      and c.user_id = u and c.status = 'active');
$$;

create function public._log(b uuid, act text, etype text, eid uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.audit_logs (business_id, user_id, action, entity_type, entity_id)
  values (b, auth.uid(), act, etype, eid);
$$;

-- Keep shop/customer references inside the same business.
create function public.enforce_same_business() returns trigger
language plpgsql as $$
declare v uuid;
begin
  execute format('select business_id from public.%I where id = $1', tg_argv[0])
    into v using (to_jsonb(new) ->> tg_argv[1])::uuid;
  if v is distinct from new.business_id then
    raise exception '% must belong to the same business', tg_argv[0];
  end if;
  return new;
end $$;

create trigger purchases_same_business before insert or update of shop_id on public.purchases
  for each row execute function public.enforce_same_business('shops', 'shop_id');
create trigger payments_same_business before insert or update of shop_id on public.payments
  for each row execute function public.enforce_same_business('shops', 'shop_id');
create trigger quotations_same_business before insert or update of customer_id on public.quotations
  for each row execute function public.enforce_same_business('customers', 'customer_id');

-- Payment allocation integrity (last line of defence).
create function public.check_allocation() returns trigger
language plpgsql as $$
declare pay public.payments; pur public.purchases; used numeric; applied numeric;
begin
  select * into pay from public.payments where id = new.payment_id;
  select * into pur from public.purchases where id = new.purchase_id;
  if pay.business_id <> pur.business_id or pay.shop_id <> pur.shop_id then
    raise exception 'Payment and purchase must belong to the same business and shop';
  end if;
  select coalesce(sum(allocated_amount), 0) into used
    from public.payment_allocations where payment_id = new.payment_id;
  if used + new.allocated_amount > pay.amount then
    raise exception 'Allocations cannot exceed the payment amount';
  end if;
  select coalesce(sum(pa.allocated_amount), 0) into applied
    from public.payment_allocations pa join public.payments py on py.id = pa.payment_id
    where pa.purchase_id = new.purchase_id and py.status = 'active';
  if applied + new.allocated_amount > pur.total_amount then
    raise exception 'Allocations cannot exceed the purchase outstanding amount';
  end if;
  return new;
end $$;

create trigger payment_allocations_check before insert on public.payment_allocations
  for each row execute function public.check_allocation();

-- ---------- 4. VIEWS (balances are always derived, never stored) -------

create view public.purchase_balances with (security_invoker = true) as
select p.id as purchase_id, p.business_id, p.shop_id, p.invoice_number,
       p.purchase_date, p.due_date, p.created_at, p.total_amount,
       coalesce(sum(pa.allocated_amount) filter (where py.status = 'active'), 0)::numeric(12,2) as paid_amount,
       (p.total_amount - coalesce(sum(pa.allocated_amount) filter (where py.status = 'active'), 0))::numeric(12,2) as outstanding
from public.purchases p
left join public.payment_allocations pa on pa.purchase_id = p.id
left join public.payments py on py.id = pa.payment_id
group by p.id;

create view public.shop_balances with (security_invoker = true) as
select t.*,
       (t.total_purchased - t.total_allocated)::numeric(12,2) as outstanding,
       (t.total_paid - t.total_allocated)::numeric(12,2) as unallocated_credit
from (
  select s.id as shop_id, s.business_id, s.shop_name, s.phone, s.is_active,
    coalesce((select sum(p.total_amount) from public.purchases p where p.shop_id = s.id), 0)::numeric(12,2) as total_purchased,
    coalesce((select sum(pa.allocated_amount)
              from public.payment_allocations pa
              join public.payments py on py.id = pa.payment_id
              join public.purchases p on p.id = pa.purchase_id
              where py.status = 'active' and p.shop_id = s.id), 0)::numeric(12,2) as total_allocated,
    coalesce((select sum(py.amount) from public.payments py
              where py.shop_id = s.id and py.status = 'active'), 0)::numeric(12,2) as total_paid
  from public.shops s) t;

-- ---------- 5. BUSINESS / MEMBER / INVITATION RPCs ---------------------

create function public.create_business(p_name text, p_currency text, p_phone text, p_address text)
returns uuid language plpgsql security definer set search_path = public as $$
declare bid uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  insert into public.businesses (business_name, owner_id, currency_code, phone, address)
  values (trim(p_name), auth.uid(), coalesce(nullif(trim(p_currency), ''), 'LKR'), p_phone, p_address)
  returning id into bid;
  insert into public.business_members (business_id, user_id, role) values (bid, auth.uid(), 'owner');
  perform public._log(bid, 'create', 'business', bid);
  return bid;
end $$;

create function public.create_invitation(p_business uuid, p_email text, p_role text)
returns uuid language plpgsql security definer set search_path = public as $$
declare iid uuid;
begin
  if p_role not in ('admin','staff','viewer') then raise exception 'Invalid role'; end if;
  if p_role = 'admin' and not public.has_role(p_business, array['owner']) then
    raise exception 'Only the owner can invite an admin';
  end if;
  if not public.has_role(p_business, array['owner','admin']) then raise exception 'Not allowed'; end if;
  insert into public.invitations (business_id, email, role, invited_by)
  values (p_business, lower(trim(p_email)), p_role, auth.uid()) returning id into iid;
  perform public._log(p_business, 'invite', 'invitation', iid);
  return iid;
end $$;

create function public.revoke_invitation(p_invitation uuid) returns void
language plpgsql security definer set search_path = public as $$
declare inv public.invitations;
begin
  select * into inv from public.invitations where id = p_invitation;
  if not found or not public.has_role(inv.business_id, array['owner','admin']) then
    raise exception 'Not allowed';
  end if;
  update public.invitations set status = 'revoked' where id = p_invitation and status = 'pending';
end $$;

create function public.respond_invitation(p_invitation uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare inv public.invitations; me text;
begin
  select lower(email) into me from public.profiles where id = auth.uid();
  select * into inv from public.invitations where id = p_invitation for update;
  if not found or inv.email <> me or inv.status <> 'pending' or inv.expires_at < now() then
    raise exception 'Invitation is not valid';
  end if;
  if p_accept then
    insert into public.business_members (business_id, user_id, role, status)
    values (inv.business_id, auth.uid(), inv.role, 'active')
    on conflict (business_id, user_id)
      do update set role = excluded.role, status = 'active'
      where public.business_members.role <> 'owner';
    update public.invitations set status = 'accepted' where id = inv.id;
    perform public._log(inv.business_id, 'join', 'business_member', auth.uid());
  else
    update public.invitations set status = 'declined' where id = inv.id;
  end if;
end $$;

create function public.set_member_role(p_business uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(p_business, array['owner']) then raise exception 'Only the owner can change roles'; end if;
  if p_role not in ('admin','staff','viewer') then raise exception 'Invalid role'; end if;
  update public.business_members set role = p_role
   where business_id = p_business and user_id = p_user and role <> 'owner';
  perform public._log(p_business, 'change_role', 'business_member', p_user);
end $$;

create function public.remove_member(p_business uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare target text;
begin
  select role into target from public.business_members where business_id = p_business and user_id = p_user;
  if target is null or target = 'owner' then raise exception 'Cannot remove this member'; end if;
  if not (public.has_role(p_business, array['owner'])
          or (public.has_role(p_business, array['admin']) and target in ('staff','viewer'))) then
    raise exception 'Not allowed';
  end if;
  update public.business_members set status = 'removed' where business_id = p_business and user_id = p_user;
  perform public._log(p_business, 'remove_member', 'business_member', p_user);
end $$;

-- ---------- 6. PURCHASE RPCs --------------------------------------------

create function public.create_purchase(
  p_business uuid, p_shop uuid, p_invoice text, p_date date, p_due date, p_notes text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid; total numeric;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.shops where id = p_shop and business_id = p_business and is_active) then
    raise exception 'Shop not found or inactive';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'A purchase needs at least one item';
  end if;
  insert into public.purchases (business_id, shop_id, invoice_number, purchase_date, due_date, notes, created_by)
  values (p_business, p_shop, trim(p_invoice), coalesce(p_date, current_date), p_due, p_notes, auth.uid())
  returning id into pid;
  insert into public.purchase_items (purchase_id, product_name, quantity, unit_price)
  select pid, x.product_name, x.quantity, x.unit_price
  from jsonb_to_recordset(p_items) as x(product_name text, quantity numeric, unit_price numeric);
  select sum(line_total) into total from public.purchase_items where purchase_id = pid;
  update public.purchases set total_amount = total where id = pid;
  perform public._log(p_business, 'create', 'purchase', pid);
  return pid;
end $$;

create function public.delete_purchase(p_purchase uuid) returns void
language plpgsql security definer set search_path = public as $$
declare pur public.purchases;
begin
  select * into pur from public.purchases where id = p_purchase;
  if not found or not public.has_role(pur.business_id, array['owner','admin']) then raise exception 'Not allowed'; end if;
  if exists (select 1 from public.payment_allocations where purchase_id = p_purchase) then
    raise exception 'Cannot delete a purchase that has payment allocations';
  end if;
  delete from public.purchases where id = p_purchase;
  perform public._log(pur.business_id, 'delete', 'purchase', p_purchase);
end $$;

-- ---------- 7. PAYMENT + ALLOCATION RPCs --------------------------------

-- Internal: allocates the unused part of a payment. mode: auto (FIFO) | manual | none
create function public._allocate(p_payment uuid, p_mode text, p_allocs jsonb) returns numeric
language plpgsql security definer set search_path = public as $$
declare pay public.payments; v_credit numeric; v_out numeric; v_applied numeric; r record; a record;
begin
  select * into pay from public.payments where id = p_payment for update;
  select pay.amount - coalesce(sum(allocated_amount), 0) into v_credit
    from public.payment_allocations where payment_id = p_payment;
  if p_mode = 'auto' then
    perform 1 from public.purchases
      where business_id = pay.business_id and shop_id = pay.shop_id
      order by purchase_date, created_at, id for update;
    for r in
      select purchase_id, outstanding from public.purchase_balances
      where business_id = pay.business_id and shop_id = pay.shop_id and outstanding > 0
      order by purchase_date, created_at, purchase_id
    loop
      exit when v_credit <= 0;
      v_applied := least(v_credit, r.outstanding);
      insert into public.payment_allocations (payment_id, purchase_id, allocated_amount, allocation_type)
      values (p_payment, r.purchase_id, v_applied, 'auto');
      v_credit := v_credit - v_applied;
    end loop;
  elsif p_mode = 'manual' then
    for a in select * from jsonb_to_recordset(coalesce(p_allocs, '[]'::jsonb)) as x(purchase_id uuid, amount numeric)
    loop
      if a.amount is null or a.amount <= 0 then raise exception 'Allocation amount must be positive'; end if;
      perform 1 from public.purchases where id = a.purchase_id for update;
      select outstanding into v_out from public.purchase_balances
        where purchase_id = a.purchase_id and business_id = pay.business_id and shop_id = pay.shop_id;
      if not found then raise exception 'Invoice does not belong to this shop'; end if;
      if a.amount > v_out then raise exception 'Allocation exceeds the invoice outstanding amount'; end if;
      if a.amount > v_credit then raise exception 'Allocation exceeds the unallocated payment amount'; end if;
      insert into public.payment_allocations (payment_id, purchase_id, allocated_amount, allocation_type)
      values (p_payment, a.purchase_id, a.amount, 'manual');
      v_credit := v_credit - a.amount;
    end loop;
  elsif p_mode <> 'none' then
    raise exception 'Invalid allocation mode';
  end if;
  return v_credit;
end $$;

create function public.record_payment(
  p_business uuid, p_shop uuid, p_amount numeric, p_method text, p_date timestamptz,
  p_reference text, p_notes text, p_mode text, p_allocations jsonb default '[]'::jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Payment amount must be positive'; end if;
  if not exists (select 1 from public.shops where id = p_shop and business_id = p_business) then
    raise exception 'Shop not found';
  end if;
  insert into public.payments (business_id, shop_id, amount, payment_method, payment_date, reference_number, notes, created_by)
  values (p_business, p_shop, p_amount, p_method, coalesce(p_date, now()), p_reference, p_notes, auth.uid())
  returning id into pid;
  perform public._allocate(pid, p_mode, p_allocations);
  perform public._log(p_business, 'create', 'payment', pid);
  return pid;
end $$;

-- Allocate the remaining (unallocated) part of an existing payment later.
create function public.allocate_payment(p_payment uuid, p_mode text, p_allocations jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare pay public.payments;
begin
  select * into pay from public.payments where id = p_payment;
  if not found or not public.has_role(pay.business_id, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if pay.status <> 'active' then raise exception 'Payment has been reversed'; end if;
  perform public._allocate(p_payment, p_mode, p_allocations);
  perform public._log(pay.business_id, 'allocate', 'payment', p_payment);
end $$;

create function public.reverse_payment(p_payment uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare pay public.payments;
begin
  select * into pay from public.payments where id = p_payment for update;
  if not found or not public.has_role(pay.business_id, array['owner','admin']) then raise exception 'Only an owner or admin can reverse a payment'; end if;
  if pay.status <> 'active' then raise exception 'Payment is already reversed'; end if;
  if p_reason is null or length(trim(p_reason)) = 0 then raise exception 'A reason is required'; end if;
  update public.payments set status = 'reversed', reversed_at = now(), reversed_by = auth.uid(), reversal_reason = p_reason
   where id = p_payment;
  perform public._log(pay.business_id, 'reverse', 'payment', p_payment);
end $$;

-- ---------- 8. QUOTATION RPCs -------------------------------------------

-- Creates (p_id is null) or updates a DRAFT quotation. Totals are computed here, in NUMERIC.
create function public.save_quotation(
  p_id uuid, p_business uuid, p_customer uuid, p_date date, p_valid_until date,
  p_discount numeric, p_terms text, p_notes text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare qid uuid; sub numeric; prefix text; nxt int; qdate date := coalesce(p_date, current_date);
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'A quotation needs at least one product';
  end if;
  if not exists (select 1 from public.customers where id = p_customer and business_id = p_business) then
    raise exception 'Customer not found';
  end if;
  if p_id is null then
    perform pg_advisory_xact_lock(hashtext('qt:' || p_business::text));
    prefix := 'QT-' || extract(year from qdate)::int || '-';
    select coalesce(max(substring(quotation_number from '(\d+)$')::int), 0) + 1 into nxt
      from public.quotations where business_id = p_business and quotation_number like prefix || '%';
    insert into public.quotations (business_id, customer_id, quotation_number, quotation_date, valid_until,
                                   terms_conditions, notes, created_by)
    values (p_business, p_customer, prefix || lpad(nxt::text, 3, '0'), qdate, p_valid_until, p_terms, p_notes, auth.uid())
    returning id into qid;
  else
    qid := p_id;
    perform 1 from public.quotations where id = qid and business_id = p_business and status = 'draft' for update;
    if not found then raise exception 'Only draft quotations can be edited'; end if;
    delete from public.quotation_items where quotation_id = qid;
  end if;
  insert into public.quotation_items (quotation_id, product_name, description, quantity, unit_price, discount_amount)
  select qid, x.product_name, x.description, x.quantity, x.unit_price, coalesce(x.discount_amount, 0)
  from jsonb_to_recordset(p_items) as x(product_name text, description text, quantity numeric, unit_price numeric, discount_amount numeric);
  select sum(line_total) into sub from public.quotation_items where quotation_id = qid;
  update public.quotations
     set customer_id = p_customer, quotation_date = qdate, valid_until = p_valid_until,
         terms_conditions = p_terms, notes = p_notes, subtotal = sub,
         discount_amount = coalesce(p_discount, 0), total_amount = sub - coalesce(p_discount, 0)
   where id = qid;
  perform public._log(p_business, case when p_id is null then 'create' else 'update' end, 'quotation', qid);
  return qid;
end $$;

create function public.set_quotation_status(p_quotation uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare q public.quotations;
begin
  if p_status not in ('draft','sent','accepted','rejected','expired') then raise exception 'Invalid status'; end if;
  select * into q from public.quotations where id = p_quotation for update;
  if not found or not public.has_role(q.business_id, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  update public.quotations set status = p_status where id = p_quotation;
  perform public._log(q.business_id, 'status_' || p_status, 'quotation', p_quotation);
end $$;

create function public.delete_quotation(p_quotation uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q public.quotations;
begin
  select * into q from public.quotations where id = p_quotation;
  if not found or not public.has_role(q.business_id, array['owner','admin']) then raise exception 'Not allowed'; end if;
  delete from public.quotations where id = p_quotation;
  perform public._log(q.business_id, 'delete', 'quotation', p_quotation);
end $$;

-- Marks overdue draft/sent quotations as expired.
create function public.expire_quotations(p_business uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then return 0; end if;
  update public.quotations set status = 'expired'
   where business_id = p_business and status in ('draft','sent') and valid_until < current_date;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- 9. NOTIFICATIONS --------------------------------------------

create function public.generate_due_notifications(p_business uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then return 0; end if;
  insert into public.notifications (user_id, business_id, title, message, notification_type, entity_id)
  select m.user_id, p_business,
         case when pb.due_date < current_date then 'Overdue payment' else 'Payment due soon' end,
         s.shop_name || ' - invoice ' || pb.invoice_number || ': ' || pb.outstanding::text ||
           ' outstanding, due ' || pb.due_date::text,
         case when pb.due_date < current_date then 'overdue' else 'due_soon' end,
         pb.purchase_id
  from public.purchase_balances pb
  join public.shops s on s.id = pb.shop_id
  join public.business_members m on m.business_id = p_business and m.status = 'active'
                                and m.role in ('owner','admin','staff')
  where pb.business_id = p_business and pb.outstanding > 0 and pb.due_date is not null
    and pb.due_date <= current_date + 3
    and not exists (select 1 from public.notifications x
                    where x.user_id = m.user_id and x.entity_id = pb.purchase_id
                      and x.notification_type = case when pb.due_date < current_date then 'overdue' else 'due_soon' end);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- 10. ROW LEVEL SECURITY --------------------------------------

alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.invitations enable row level security;
alter table public.shops enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.payments enable row level security;
alter table public.payment_allocations enable row level security;
alter table public.customers enable row level security;
alter table public.quotations enable row level security;
alter table public.quotation_items enable row level security;
alter table public.audit_logs enable row level security;
alter table public.notifications enable row level security;

create policy profiles_select on public.profiles for select
  using (id = auth.uid() or public.shares_business(id));
create policy profiles_update on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

create policy businesses_select on public.businesses for select using (public.is_member(id));
create policy businesses_update on public.businesses for update
  using (public.has_role(id, array['owner','admin'])) with check (public.has_role(id, array['owner','admin']));
-- Someone with a pending, unexpired invitation may read that business (to see its name before joining).
create policy businesses_select_invited on public.businesses for select using (
  exists (select 1 from public.invitations i
          where i.business_id = businesses.id and i.status = 'pending' and i.expires_at > now()
            and lower(i.email) = (select lower(p.email) from public.profiles p where p.id = auth.uid())));

create policy members_select on public.business_members for select using (public.is_member(business_id));

create policy invitations_select on public.invitations for select using (
  public.has_role(business_id, array['owner','admin'])
  or lower(email) = (select lower(email) from public.profiles where id = auth.uid()));

create policy shops_select on public.shops for select using (public.is_member(business_id));
create policy shops_insert on public.shops for insert with check (public.has_role(business_id, array['owner','admin','staff']));
create policy shops_update on public.shops for update
  using (public.has_role(business_id, array['owner','admin','staff']))
  with check (public.has_role(business_id, array['owner','admin','staff']));

create policy customers_select on public.customers for select using (public.is_member(business_id));
create policy customers_insert on public.customers for insert with check (public.has_role(business_id, array['owner','admin','staff']));
create policy customers_update on public.customers for update
  using (public.has_role(business_id, array['owner','admin','staff']))
  with check (public.has_role(business_id, array['owner','admin','staff']));

create policy purchases_select on public.purchases for select using (public.is_member(business_id));
create policy purchase_items_select on public.purchase_items for select using (
  exists (select 1 from public.purchases p where p.id = purchase_id and public.is_member(p.business_id)));
create policy payments_select on public.payments for select using (public.is_member(business_id));
create policy allocations_select on public.payment_allocations for select using (
  exists (select 1 from public.payments p where p.id = payment_id and public.is_member(p.business_id)));
create policy quotations_select on public.quotations for select using (public.is_member(business_id));
create policy quotation_items_select on public.quotation_items for select using (
  exists (select 1 from public.quotations q where q.id = quotation_id and public.is_member(q.business_id)));

create policy audit_select on public.audit_logs for select using (public.has_role(business_id, array['owner','admin']));

create policy notifications_select on public.notifications for select using (user_id = auth.uid());
create policy notifications_update on public.notifications for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- 11. PRIVILEGES ----------------------------------------------
-- Writes to purchases, payments, allocations, quotations, members and invitations
-- are only possible through the RPC functions above (no INSERT/UPDATE/DELETE grants).

revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
grant insert, update on public.shops, public.customers to authenticated;
grant update on public.businesses, public.profiles, public.notifications to authenticated;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname not like '\_%' and f.proname not in ('handle_new_user','enforce_same_business','check_allocation') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;
