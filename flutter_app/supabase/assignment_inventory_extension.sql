-- Additive inventory and online-order extension for assignment_schema.sql.
-- Apply after assignment_schema.sql in the Flutter project's Supabase database.

alter table public.products
  add column if not exists barcode text;

alter table public.products
  drop constraint if exists products_barcode_trimmed;
alter table public.products
  add constraint products_barcode_trimmed
  check (barcode is null or (length(trim(barcode)) between 1 and 128));

create unique index if not exists products_business_barcode_unique
  on public.products (business_id, barcode)
  where barcode is not null;

create table if not exists public.online_orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  order_number text not null,
  customer_name text not null check (length(trim(customer_name)) > 0),
  customer_phone text,
  customer_email text,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'fulfilled', 'cancelled')),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, order_number)
);

create index if not exists online_orders_business_created
  on public.online_orders (business_id, created_at desc);

create table if not exists public.online_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.online_orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  product_name text not null check (length(trim(product_name)) > 0),
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price > 0),
  line_total numeric(12,2) generated always as
    (round(quantity * unit_price, 2)) stored,
  unique (order_id, product_id)
);

create index if not exists online_order_items_order
  on public.online_order_items (order_id);

create table if not exists public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id),
  movement_type text not null
    check (movement_type in ('stock_adjustment', 'order_fulfillment')),
  quantity_change numeric(12,3) not null check (quantity_change <> 0),
  reason text not null check (length(trim(reason)) > 0),
  order_id uuid references public.online_orders(id),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  check (
    (movement_type = 'stock_adjustment' and order_id is null)
    or (movement_type = 'order_fulfillment' and order_id is not null)
  ),
  unique (order_id, product_id)
);

create index if not exists inventory_movements_business_created
  on public.inventory_movements (business_id, created_at desc);
create index if not exists inventory_movements_product
  on public.inventory_movements (product_id, created_at desc);

alter table public.online_orders enable row level security;
alter table public.online_order_items enable row level security;
alter table public.inventory_movements enable row level security;

drop policy if exists online_orders_select on public.online_orders;
create policy online_orders_select on public.online_orders for select
  using (public.is_member(business_id));

drop policy if exists online_order_items_select on public.online_order_items;
create policy online_order_items_select on public.online_order_items for select
  using (exists (
    select 1
    from public.online_orders o
    where o.id = order_id and public.is_member(o.business_id)
  ));

drop policy if exists inventory_movements_select on public.inventory_movements;
create policy inventory_movements_select on public.inventory_movements for select
  using (public.is_member(business_id));

revoke all on public.online_orders, public.online_order_items,
  public.inventory_movements from public, anon, authenticated;
grant select on public.online_orders, public.online_order_items,
  public.inventory_movements to authenticated;

create or replace function public.set_online_order_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists online_orders_updated on public.online_orders;
create trigger online_orders_updated before update on public.online_orders
for each row execute function public.set_online_order_updated_at();

-- Preserve the original product_stock columns and append barcode. Inventory
-- movements are additive to the existing purchase/invoice stock calculation.
create or replace view public.product_stock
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
  coalesce(sum(m.quantity), 0)::numeric(12,3) as stock_quantity,
  p.barcode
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
  union all
  select
    movement.business_id,
    lower(trim(product.product_name)) as name_key,
    movement.quantity_change as quantity
  from public.inventory_movements movement
  join public.products product on product.id = movement.product_id
) m
  on m.business_id = p.business_id
  and m.name_key = lower(trim(p.product_name))
group by p.id;

create or replace function public.adjust_inventory(
  p_business uuid,
  p_product uuid,
  p_quantity_change numeric,
  p_reason text
)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_current numeric;
  v_id uuid;
begin
  if not public.has_role(p_business, array['owner', 'admin', 'staff']) then
    raise exception 'Not allowed';
  end if;
  if p_quantity_change is null or p_quantity_change = 0
     or abs(p_quantity_change) > 100000000 then
    raise exception 'Quantity change must be non-zero and within range';
  end if;
  if p_reason is null or length(trim(p_reason)) = 0
     or length(trim(p_reason)) > 200 then
    raise exception 'A reason of at most 200 characters is required';
  end if;

  perform 1 from public.products
  where id = p_product and business_id = p_business
  for update;
  if not found then
    raise exception 'Product not found in this business';
  end if;

  select stock_quantity into v_current
  from public.product_stock
  where product_id = p_product and business_id = p_business;
  if v_current + p_quantity_change < 0 then
    raise exception 'Adjustment would make stock negative';
  end if;

  insert into public.inventory_movements (
    business_id, product_id, movement_type, quantity_change, reason, created_by
  )
  values (
    p_business, p_product, 'stock_adjustment', p_quantity_change,
    trim(p_reason), auth.uid()
  )
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.create_online_order(
  p_business uuid,
  p_customer_name text,
  p_customer_phone text default null,
  p_customer_email text default null,
  p_notes text default null,
  p_items jsonb default '[]'::jsonb
)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order uuid;
  v_number text;
  v_total numeric(12,2);
begin
  if not public.has_role(p_business, array['owner', 'admin', 'staff']) then
    raise exception 'Not allowed';
  end if;
  if p_customer_name is null or length(trim(p_customer_name)) < 2
     or length(trim(p_customer_name)) > 160 then
    raise exception 'Enter a customer name';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'An order needs at least one item';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
    group by x.product_id
    having count(*) > 1
  ) then
    raise exception 'An order can contain each product only once';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
    where x.product_id is null or x.quantity is null
       or x.quantity <= 0 or x.quantity > 100000000
  ) then
    raise exception 'Order item quantities must be positive and within range';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
    left join public.products product
      on product.id = x.product_id and product.business_id = p_business
    where product.id is null or not product.is_active
       or product.selling_price is null or product.selling_price <= 0
  ) then
    raise exception 'Every order item must be an active, priced product in this business';
  end if;

  v_number := 'WEB-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.online_orders (
    business_id, order_number, customer_name, customer_phone,
    customer_email, notes, created_by
  )
  values (
    p_business, v_number, trim(p_customer_name),
    nullif(trim(p_customer_phone), ''), nullif(trim(p_customer_email), ''),
    nullif(trim(p_notes), ''), auth.uid()
  )
  returning id into v_order;

  insert into public.online_order_items (
    order_id, product_id, product_name, quantity, unit_price
  )
  select
    v_order, product.id, product.product_name, x.quantity, product.selling_price
  from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
  join public.products product
    on product.id = x.product_id and product.business_id = p_business;

  select coalesce(sum(line_total), 0)::numeric(12,2)
  into v_total
  from public.online_order_items
  where order_id = v_order;
  update public.online_orders set total_amount = v_total where id = v_order;
  return v_order;
end $$;

create or replace function public.set_online_order_status(
  p_order uuid,
  p_status text
)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order public.online_orders;
  v_item record;
  v_stock numeric;
begin
  select * into v_order
  from public.online_orders
  where id = p_order
  for update;
  if not found or not public.has_role(
    v_order.business_id, array['owner', 'admin', 'staff']
  ) then
    raise exception 'Not allowed';
  end if;

  if p_status = 'confirmed' and v_order.status = 'pending' then
    update public.online_orders set status = 'confirmed' where id = p_order;
    return;
  elsif p_status = 'cancelled' and v_order.status in ('pending', 'confirmed') then
    update public.online_orders set status = 'cancelled' where id = p_order;
    return;
  elsif p_status = 'fulfilled' and v_order.status = 'confirmed' then
    -- Lock products in a stable order to serialize simultaneous fulfillment
    -- and manual adjustment requests for the same inventory.
    perform product.id
    from public.products product
    join public.online_order_items item on item.product_id = product.id
    where item.order_id = p_order
    order by product.id
    for update of product;

    for v_item in
      select item.product_id, item.product_name, item.quantity
      from public.online_order_items item
      where item.order_id = p_order
      order by item.product_id
    loop
      select stock_quantity into v_stock
      from public.product_stock
      where product_id = v_item.product_id
        and business_id = v_order.business_id;
      if v_stock is null or v_stock < v_item.quantity then
        raise exception 'Insufficient stock for % (available %, requested %)',
          v_item.product_name, coalesce(v_stock, 0), v_item.quantity;
      end if;
    end loop;

    update public.online_orders set status = 'fulfilled' where id = p_order;
    insert into public.inventory_movements (
      business_id, product_id, movement_type, quantity_change,
      reason, order_id, created_by
    )
    select
      v_order.business_id,
      item.product_id,
      'order_fulfillment',
      -item.quantity,
      'Online order ' || v_order.order_number,
      p_order,
      auth.uid()
    from public.online_order_items item
    where item.order_id = p_order;
    return;
  end if;

  raise exception 'Invalid order status transition from % to %',
    v_order.status, p_status;
end $$;

revoke all on function public.adjust_inventory(uuid, uuid, numeric, text)
  from public, anon, authenticated;
grant execute on function public.adjust_inventory(uuid, uuid, numeric, text)
  to authenticated;

revoke all on function public.create_online_order(uuid, text, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_online_order(uuid, text, text, text, text, jsonb)
  to authenticated;

revoke all on function public.set_online_order_status(uuid, text)
  from public, anon, authenticated;
grant execute on function public.set_online_order_status(uuid, text)
  to authenticated;
