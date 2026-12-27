-- =====================================================================
-- CredTrack migration 016 - FIFO cost layers and invoice COGS.
--
-- This migration only adds derived cost records. It does not change or delete
-- existing purchases, invoices, stock adjustments, orders or returns.
-- Existing purchase prices are backfilled exactly. Existing opening/count
-- adjustments are marked estimated because their original cost was not stored.
-- Run once after 015 in the Supabase Dashboard SQL Editor.
-- =====================================================================
begin;

create table public.stock_cost_layers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  source_type text not null check (source_type in ('purchase','adjustment','return')),
  source_id uuid not null,
  source_line_id uuid not null,
  source_sequence int not null default 0,
  happened_on date not null,
  unit_cost numeric(12,2) not null check (unit_cost >= 0),
  quantity_original numeric(12,3) not null check (quantity_original > 0),
  quantity_remaining numeric(12,3) not null check (quantity_remaining >= 0 and quantity_remaining <= quantity_original),
  cost_basis text not null check (cost_basis in ('recorded','estimated')),
  created_at timestamptz not null default now(),
  unique (source_type, source_line_id, source_sequence)
);
create index stock_cost_layers_fifo on public.stock_cost_layers
  (product_id, happened_on, created_at, id) where quantity_remaining > 0;

create table public.stock_cost_allocations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  source_type text not null check (source_type in ('invoice','online_order','adjustment')),
  source_id uuid not null,
  source_line_id uuid not null,
  layer_id uuid references public.stock_cost_layers(id) on delete restrict,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_cost numeric(12,2) not null check (unit_cost >= 0),
  cost_amount numeric(12,2) generated always as (round(quantity * unit_cost, 2)) stored,
  cost_basis text not null check (cost_basis in ('recorded','estimated')),
  created_at timestamptz not null default now()
);
create unique index stock_cost_allocations_layer_unique
  on public.stock_cost_allocations (source_type, source_line_id, layer_id) where layer_id is not null;
create unique index stock_cost_allocations_fallback_unique
  on public.stock_cost_allocations (source_type, source_line_id) where layer_id is null;
create index stock_cost_allocations_source on public.stock_cost_allocations (source_type, source_id);

-- Allocates one stock-out item against the oldest available cost layers.
-- Existing stock shortage is kept as an estimated fallback, so the app's
-- current "you can still sell below zero" behavior is not changed.
create function public._fifo_allocate_stock(
  p_business uuid, p_product uuid, p_source_type text, p_source_id uuid,
  p_source_line_id uuid, p_quantity numeric, p_happened_on date, p_created_at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare pr public.products; l public.stock_cost_layers; remaining numeric; take numeric;
begin
  if p_quantity is null or p_quantity <= 0 then raise exception 'FIFO quantity must be above 0'; end if;
  if exists (
    select 1 from public.stock_cost_allocations
    where source_type = p_source_type and source_line_id = p_source_line_id
  ) then return; end if;

  select * into pr from public.products where id = p_product and business_id = p_business for update;
  if not found then return; end if;
  remaining := p_quantity;

  for l in
    select * from public.stock_cost_layers
    where product_id = p_product and quantity_remaining > 0
      and (happened_on < p_happened_on or (happened_on = p_happened_on and created_at <= p_created_at))
    order by happened_on, created_at, id
    for update
  loop
    exit when remaining <= 0;
    take := least(remaining, l.quantity_remaining);
    insert into public.stock_cost_allocations
      (business_id, product_id, source_type, source_id, source_line_id, layer_id, quantity, unit_cost, cost_basis)
    values
      (p_business, p_product, p_source_type, p_source_id, p_source_line_id, l.id, take, l.unit_cost, l.cost_basis);
    update public.stock_cost_layers set quantity_remaining = quantity_remaining - take where id = l.id;
    remaining := remaining - take;
  end loop;

  if remaining > 0 then
    insert into public.stock_cost_allocations
      (business_id, product_id, source_type, source_id, source_line_id, layer_id, quantity, unit_cost, cost_basis)
    values
      (p_business, p_product, p_source_type, p_source_id, p_source_line_id, null, remaining,
       coalesce(pr.cost_price, 0), 'estimated');
  end if;
end $$;

-- Restores one stock-out item to the exact layer it came from.
create function public._fifo_restore_stock(p_source_type text, p_source_line_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.stock_cost_allocations; l public.stock_cost_layers;
begin
  for a in
    select * from public.stock_cost_allocations
    where source_type = p_source_type and source_line_id = p_source_line_id
    for update
  loop
    if a.layer_id is not null then
      select * into l from public.stock_cost_layers where id = a.layer_id for update;
      if l.quantity_remaining + a.quantity > l.quantity_original then
        raise exception 'FIFO layer would exceed its original quantity';
      end if;
      update public.stock_cost_layers
         set quantity_remaining = quantity_remaining + a.quantity
       where id = a.layer_id;
    end if;
  end loop;
  delete from public.stock_cost_allocations
   where source_type = p_source_type and source_line_id = p_source_line_id;
end $$;

create function public._fifo_restore_source(p_source_type text, p_source_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select distinct source_line_id from public.stock_cost_allocations
    where source_type = p_source_type and source_id = p_source_id
  loop
    perform public._fifo_restore_stock(p_source_type, r.source_line_id);
  end loop;
end $$;

-- Adds a purchase item as a recorded FIFO layer. A product can be created
-- after the purchase by the app, so product insert also seeds missing layers.
create function public._fifo_purchase_item_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.purchases; pid uuid;
begin
  select * into p from public.purchases where id = new.purchase_id;
  select public._product_by_name(p.business_id, new.product_name) into pid;
  if pid is not null then
    insert into public.stock_cost_layers
      (business_id, product_id, source_type, source_id, source_line_id, happened_on,
       unit_cost, quantity_original, quantity_remaining, cost_basis, created_at)
    values
      (p.business_id, pid, 'purchase', p.id, new.id, p.purchase_date,
       new.unit_price, new.quantity, new.quantity, 'recorded', p.created_at)
    on conflict (source_type, source_line_id, source_sequence) do nothing;
  end if;
  return new;
end $$;

create function public._fifo_seed_product() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.stock_cost_layers
    (business_id, product_id, source_type, source_id, source_line_id, happened_on,
     unit_cost, quantity_original, quantity_remaining, cost_basis, created_at)
  select p.business_id, new.id, 'purchase', p.id, i.id, p.purchase_date,
         i.unit_price, i.quantity, i.quantity, 'recorded', p.created_at
    from public.purchase_items i join public.purchases p on p.id = i.purchase_id
   where p.business_id = new.business_id and lower(trim(i.product_name)) = lower(trim(new.product_name))
  on conflict (source_type, source_line_id, source_sequence) do nothing;
  return new;
end $$;

-- Positive manual adjustments are estimated layers; negative adjustments
-- consume the oldest layers. The original cost was not stored for adjustments.
create function public._fifo_stock_adjustment_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare pr public.products;
begin
  select * into pr from public.products where id = new.product_id;
  if new.quantity_change > 0 then
    insert into public.stock_cost_layers
      (business_id, product_id, source_type, source_id, source_line_id, happened_on,
       unit_cost, quantity_original, quantity_remaining, cost_basis, created_at)
    values
      (new.business_id, new.product_id, 'adjustment', new.id, new.id, new.adjusted_on,
       coalesce(pr.cost_price, 0), new.quantity_change, new.quantity_change, 'estimated', new.created_at)
    on conflict (source_type, source_line_id, source_sequence) do nothing;
  else
    perform public._fifo_allocate_stock(
      new.business_id, new.product_id, 'adjustment', new.id, new.id,
      -new.quantity_change, new.adjusted_on, new.created_at);
  end if;
  return new;
end $$;

create function public._fifo_purchase_item_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.stock_cost_layers
   where source_type = 'purchase' and source_line_id = old.id;
  return old;
end $$;

-- Invoice status changes create or undo FIFO allocations.
create function public._fifo_invoice_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; pid uuid;
begin
  if new.status in ('sent','paid') and old.status not in ('sent','paid') then
    for r in select * from public.invoice_items where invoice_id = new.id loop
      select public._product_by_name(new.business_id, r.product_name) into pid;
      if pid is not null then
        perform public._fifo_allocate_stock(
          new.business_id, pid, 'invoice', new.id, r.id, r.quantity,
          new.invoice_date, clock_timestamp());
      end if;
    end loop;
  elsif new.status = 'cancelled' and old.status in ('sent','paid') then
    perform public._fifo_restore_source('invoice', new.id);
  end if;
  return new;
end $$;

-- Online order items are stock-out records while pending/shipped/delivered.
create function public._fifo_online_order_item_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare o public.online_orders; pid uuid;
begin
  select * into o from public.online_orders where id = new.order_id;
  if o.status in ('pending','shipped','delivered') then
    select public._product_by_name(o.business_id, new.product_name) into pid;
    if pid is not null then
      perform public._fifo_allocate_stock(
        o.business_id, pid, 'online_order', o.id, new.id, new.quantity,
        o.order_date, clock_timestamp());
    end if;
  end if;
  return new;
end $$;

create function public._fifo_online_order_item_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._fifo_restore_stock('online_order', old.id);
  return old;
end $$;

create function public._fifo_online_order_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('cancelled','returned') and old.status in ('pending','shipped','delivered') then
    perform public._fifo_restore_source('online_order', new.id);
  end if;
  return new;
end $$;

-- Restocks a good return at the original invoice allocation cost.
create function public._fifo_restock_return(
  p_business uuid, p_product uuid, p_return_id uuid, p_return_line_id uuid,
  p_quantity numeric, p_happened_on date, p_created_at timestamptz,
  p_invoice_id uuid, p_line_no int)
returns void language plpgsql security definer set search_path = public as $$
declare pr public.products; a public.stock_cost_allocations; remaining numeric; take numeric; seq int := 0;
begin
  if exists (
    select 1 from public.stock_cost_layers
    where source_type = 'return' and source_line_id = p_return_line_id
  ) then return; end if;
  select * into pr from public.products where id = p_product and business_id = p_business;
  if not found then return; end if;
  remaining := p_quantity;

  for a in
    select x.* from public.stock_cost_allocations x
    join public.invoice_items i on i.id = x.source_line_id
    where x.source_type = 'invoice' and i.invoice_id = p_invoice_id and i.line_no = p_line_no
    order by x.created_at, x.id
  loop
    exit when remaining <= 0;
    take := least(remaining, a.quantity);
    seq := seq + 1;
    insert into public.stock_cost_layers
      (business_id, product_id, source_type, source_id, source_line_id, source_sequence,
       happened_on, unit_cost, quantity_original, quantity_remaining, cost_basis, created_at)
    values
      (p_business, p_product, 'return', p_return_id, p_return_line_id, seq,
       p_happened_on, a.unit_cost, take, take, a.cost_basis, p_created_at);
    remaining := remaining - take;
  end loop;

  if remaining > 0 then
    seq := seq + 1;
    insert into public.stock_cost_layers
      (business_id, product_id, source_type, source_id, source_line_id, source_sequence,
       happened_on, unit_cost, quantity_original, quantity_remaining, cost_basis, created_at)
    values
      (p_business, p_product, 'return', p_return_id, p_return_line_id, seq,
       p_happened_on, coalesce(pr.cost_price, 0), remaining, remaining, 'estimated', p_created_at);
  end if;
end $$;

create function public._fifo_sales_return_item_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.sales_returns; pid uuid;
begin
  select * into r from public.sales_returns where id = new.return_id;
  if r.status = 'done' and new.restock then
    select public._product_by_name(r.business_id, new.product_name) into pid;
    if pid is not null then
      perform public._fifo_restock_return(
        r.business_id, pid, r.id, new.id, new.quantity, r.return_date,
        clock_timestamp(), r.invoice_id, new.line_no);
    end if;
  end if;
  return new;
end $$;

create function public._fifo_sales_return_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare l public.stock_cost_layers;
begin
  if new.status = 'void' and old.status = 'done' then
    for l in
      select * from public.stock_cost_layers
      where source_type = 'return' and source_id = new.id
      for update
    loop
      if l.quantity_remaining < l.quantity_original then
        raise exception 'Cannot void a return because restocked units have already been sold';
      end if;
    end loop;
    delete from public.stock_cost_layers where source_type = 'return' and source_id = new.id;
  end if;
  return new;
end $$;

create trigger fifo_purchase_item_insert after insert on public.purchase_items
for each row execute function public._fifo_purchase_item_insert();
create trigger fifo_purchase_item_delete after delete on public.purchase_items
for each row execute function public._fifo_purchase_item_delete();
create trigger fifo_seed_product_insert after insert on public.products
for each row execute function public._fifo_seed_product();
create trigger fifo_seed_product_update after update of product_name on public.products
for each row execute function public._fifo_seed_product();
create trigger fifo_stock_adjustment_insert after insert on public.stock_adjustments
for each row execute function public._fifo_stock_adjustment_insert();
create trigger fifo_invoice_status after update of status on public.invoices
for each row execute function public._fifo_invoice_status();
create trigger fifo_online_order_item_insert after insert on public.online_order_items
for each row execute function public._fifo_online_order_item_insert();
create trigger fifo_online_order_item_delete after delete on public.online_order_items
for each row execute function public._fifo_online_order_item_delete();
create trigger fifo_online_order_status after update of status on public.online_orders
for each row execute function public._fifo_online_order_status();
create trigger fifo_sales_return_item_insert after insert on public.sales_return_items
for each row execute function public._fifo_sales_return_item_insert();
create trigger fifo_sales_return_status after update of status on public.sales_returns
for each row execute function public._fifo_sales_return_status();

-- Backfill derived records only. Existing source records remain untouched.
insert into public.stock_cost_layers
  (business_id, product_id, source_type, source_id, source_line_id, happened_on,
   unit_cost, quantity_original, quantity_remaining, cost_basis, created_at)
select p.business_id, public._product_by_name(p.business_id, i.product_name),
       'purchase', p.id, i.id, p.purchase_date, i.unit_price, i.quantity, i.quantity,
       'recorded', p.created_at
  from public.purchase_items i join public.purchases p on p.id = i.purchase_id
 where public._product_by_name(p.business_id, i.product_name) is not null
on conflict (source_type, source_line_id, source_sequence) do nothing;

insert into public.stock_cost_layers
  (business_id, product_id, source_type, source_id, source_line_id, happened_on,
   unit_cost, quantity_original, quantity_remaining, cost_basis, created_at)
select a.business_id, a.product_id, 'adjustment', a.id, a.id, a.adjusted_on,
       coalesce(p.cost_price, 0), a.quantity_change, a.quantity_change, 'estimated', a.created_at
  from public.stock_adjustments a join public.products p on p.id = a.product_id
 where a.quantity_change > 0
on conflict (source_type, source_line_id, source_sequence) do nothing;

-- Allocate all existing stock-outs and restock good returns in chronological order.
do $$
declare v_event record;
begin
  for v_event in
    select 'invoice'::text event_type, i.id source_id, ii.id source_line_id,
           public._product_by_name(i.business_id, ii.product_name) product_id,
           ii.quantity, i.invoice_date happened_on, i.created_at created_at,
           null::uuid invoice_id, null::int line_no
      from public.invoice_items ii join public.invoices i on i.id = ii.invoice_id
     where i.status in ('sent','paid')
    union all
    select 'online_order', o.id, oi.id,
           public._product_by_name(o.business_id, oi.product_name),
           oi.quantity, o.order_date, o.created_at, null, null
      from public.online_order_items oi join public.online_orders o on o.id = oi.order_id
     where o.status in ('pending','shipped','delivered')
    union all
    select 'adjustment', a.id, a.id, a.product_id, -a.quantity_change,
           a.adjusted_on, a.created_at, null, null
      from public.stock_adjustments a where a.quantity_change < 0
    union all
    select 'return', sr.id, ri.id,
           public._product_by_name(sr.business_id, ri.product_name),
           ri.quantity, sr.return_date, sr.created_at, sr.invoice_id, ri.line_no
      from public.sales_return_items ri join public.sales_returns sr on sr.id = ri.return_id
     where sr.status = 'done' and ri.restock
    order by happened_on, created_at, event_type, source_line_id
  loop
    if v_event.product_id is null then continue; end if;
    if v_event.event_type in ('invoice','online_order','adjustment') then
      perform public._fifo_allocate_stock(
        case v_event.event_type
          when 'invoice' then (select business_id from public.invoices where id = v_event.source_id)
          when 'online_order' then (select business_id from public.online_orders where id = v_event.source_id)
          else (select business_id from public.stock_adjustments where id = v_event.source_id)
        end,
        v_event.product_id, v_event.event_type, v_event.source_id, v_event.source_line_id,
        v_event.quantity, v_event.happened_on, v_event.created_at);
    elsif v_event.event_type = 'return' then
      perform public._fifo_restock_return(
        (select business_id from public.sales_returns where id = v_event.source_id),
        v_event.product_id, v_event.source_id, v_event.source_line_id, v_event.quantity,
        v_event.happened_on, v_event.created_at, v_event.invoice_id, v_event.line_no);
    end if;
  end loop;
end $$;

-- Read-only profit views.
create view public.fifo_invoice_costs with (security_invoker = true) as
select i.business_id, i.id as invoice_id, i.invoice_number, i.invoice_date, i.status,
       i.total_amount as revenue,
       coalesce(sum(a.cost_amount), 0)::numeric(12,2) as cogs,
       (i.total_amount - coalesce(sum(a.cost_amount), 0))::numeric(12,2) as gross_profit,
       count(a.id)::int as allocation_count,
       coalesce(bool_or(a.cost_basis = 'estimated'), false) as has_estimated_cost,
       case
         when count(a.id) = 0 then 'missing'
         when bool_or(a.cost_basis = 'estimated') then 'estimated'
         else 'recorded'
       end::text as cost_status
  from public.invoices i
  left join public.stock_cost_allocations a
    on a.source_type = 'invoice' and a.source_id = i.id
 where i.status in ('sent','paid')
 group by i.id;

create view public.fifo_stock_value with (security_invoker = true) as
select product_id, business_id,
       sum(quantity_remaining * unit_cost)::numeric(12,2) as stock_value,
       bool_or(cost_basis = 'estimated') as has_estimated_cost
  from public.stock_cost_layers
 group by product_id, business_id;

alter table public.stock_cost_layers enable row level security;
alter table public.stock_cost_allocations enable row level security;
create policy stock_cost_layers_select on public.stock_cost_layers
  for select using (public.is_member(business_id));
create policy stock_cost_allocations_select on public.stock_cost_allocations
  for select using (public.is_member(business_id));

revoke all on public.stock_cost_layers, public.stock_cost_allocations,
  public.fifo_invoice_costs, public.fifo_stock_value from anon, authenticated;
grant select on public.stock_cost_layers, public.stock_cost_allocations,
  public.fifo_invoice_costs, public.fifo_stock_value to authenticated;

revoke all on function public._fifo_allocate_stock(uuid, uuid, text, uuid, uuid, numeric, date, timestamptz),
  public._fifo_restore_stock(text, uuid), public._fifo_restore_source(text, uuid),
  public._fifo_purchase_item_insert(), public._fifo_seed_product(),
  public._fifo_stock_adjustment_insert(), public._fifo_purchase_item_delete(),
  public._fifo_invoice_status(), public._fifo_online_order_item_insert(),
  public._fifo_online_order_item_delete(), public._fifo_online_order_status(),
  public._fifo_restock_return(uuid, uuid, uuid, uuid, numeric, date, timestamptz, uuid, int),
  public._fifo_sales_return_item_insert(), public._fifo_sales_return_status()
  from public, anon, authenticated;

commit;
