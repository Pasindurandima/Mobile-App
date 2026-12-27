-- =====================================================================
-- CredTrack migration 009 - Inventory, and orders sent to buyers: through Daraz, by courier with cash on delivery,
-- or by courier after the buyer paid by bank transfer.
-- Stock is never typed in or stored. It is always worked out from the records:
--   bought (purchases) - sold (invoices given to customers) - sent (orders) +/- stock adjustments
-- Items are matched to the product list by name (letter case and outer spaces ignored).
-- Needs migrations 006 (products) and 007 (invoices). Run once, in Supabase Dashboard > SQL Editor.
-- =====================================================================
begin;

-- Warn when the stock falls to this number or below. Empty means never warn.
alter table public.products add column reorder_level numeric(12,3) check (reorder_level >= 0);

-- ---------- Orders and deliveries ----------------------------------------
create table public.online_orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  -- Where the order came from: Daraz, Facebook, WhatsApp, a phone call...
  channel text not null default 'Daraz' check (length(trim(channel)) > 0),
  -- platform: the online shop pays later. cod: the courier collects cash and sends it later. prepaid: the buyer paid first.
  payment_type text not null default 'platform' check (payment_type in ('platform','cod','prepaid')),
  order_number text not null check (length(trim(order_number)) > 0),
  order_date date not null,
  customer_name text,
  customer_phone text,
  delivery_address text,
  courier text,
  tracking_number text,
  -- Charged to the buyer on top of the items. Part of the order total.
  delivery_charge numeric(12,2) not null default 0 check (delivery_charge >= 0),
  -- pending: packed, not handed over. shipped / delivered: items have left. returned: items came back.
  status text not null default 'pending' check (status in ('pending','shipped','delivered','returned','cancelled')),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  -- The money you get (from the online shop, the courier, or the buyer), and when it arrived.
  payout_amount numeric(12,2) check (payout_amount >= 0),
  payout_on date,
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check ((payout_on is null) or (payout_amount is not null))
);
create unique index online_orders_number_unique on public.online_orders (business_id, lower(channel), lower(order_number));
create index on public.online_orders (business_id, order_date);

create table public.online_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.online_orders(id) on delete cascade,
  line_no int not null,
  product_name text not null check (length(trim(product_name)) > 0),
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price > 0),
  line_total numeric(12,2) generated always as (round(quantity * unit_price, 2)) stored,
  unique (order_id, line_no)
);

-- ---------- Stock adjustments (opening stock, counts, damage) -------------
create table public.stock_adjustments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity_change numeric(12,3) not null check (quantity_change <> 0),
  reason text not null check (reason in ('opening','count','damaged','returned','other')),
  note text,
  adjusted_on date not null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index on public.stock_adjustments (product_id);

-- ---------- Views ------------------------------------------------------
-- Every stock change, one row each. quantity is + for in, - for out.
create view public.stock_movements with (security_invoker = true) as
select pr.business_id, pr.id as product_id, m.happened_on, m.kind, m.ref_id, m.ref_label, m.quantity, m.created_at
from public.products pr
join (
  select p.business_id, lower(trim(i.product_name)) as name_key, p.purchase_date as happened_on, 'purchase'::text as kind,
         p.id as ref_id, p.invoice_number as ref_label, i.quantity, p.created_at
    from public.purchase_items i join public.purchases p on p.id = i.purchase_id
  union all
  select v.business_id, lower(trim(i.product_name)), v.invoice_date, 'invoice', v.id, v.invoice_number, -i.quantity, v.created_at
    from public.invoice_items i join public.invoices v on v.id = i.invoice_id
   where v.status in ('sent','paid')
  union all
  select o.business_id, lower(trim(i.product_name)), o.order_date, 'online_order', o.id, o.channel || ' ' || o.order_number, -i.quantity, o.created_at
    from public.online_order_items i join public.online_orders o on o.id = i.order_id
   where o.status in ('pending','shipped','delivered')
) m on m.business_id = pr.business_id and m.name_key = lower(pr.product_name)
union all
select a.business_id, a.product_id, a.adjusted_on, 'adjustment', a.id, a.reason, a.quantity_change, a.created_at
  from public.stock_adjustments a;

-- One row per product with its stock now.
create view public.product_stock with (security_invoker = true) as
select pr.id as product_id, pr.business_id, pr.product_name, pr.unit, pr.cost_price, pr.selling_price, pr.is_active, pr.reorder_level,
       coalesce(sum(m.quantity) filter (where m.kind = 'purchase'), 0)::numeric(12,3) as bought,
       coalesce(-sum(m.quantity) filter (where m.kind = 'invoice'), 0)::numeric(12,3) as sold,
       coalesce(-sum(m.quantity) filter (where m.kind = 'online_order'), 0)::numeric(12,3) as sent_online,
       coalesce(sum(m.quantity) filter (where m.kind = 'adjustment'), 0)::numeric(12,3) as adjusted,
       coalesce(sum(m.quantity), 0)::numeric(12,3) as in_stock
  from public.products pr
  left join public.stock_movements m on m.product_id = pr.id
 group by pr.id;

-- ---------- Functions --------------------------------------------------
-- Creates (p_id is null) or edits a PENDING order. An empty order number gets the next ORD-YYYY-NNN.
create function public.save_online_order(
  p_id uuid, p_business uuid, p_channel text, p_payment_type text, p_order_number text, p_date date,
  p_customer text, p_phone text, p_address text, p_courier text, p_tracking text,
  p_delivery_charge numeric, p_payout numeric, p_notes text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare oid uuid; v_number text := nullif(trim(p_order_number), ''); nxt int;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_payment_type is null or p_payment_type not in ('platform','cod','prepaid') then raise exception 'Choose how the order is paid'; end if;
  if coalesce(p_delivery_charge, 0) < 0 or coalesce(p_payout, 0) < 0 then raise exception 'Amounts cannot be below 0'; end if;
  if v_number is null and p_id is null then
    perform pg_advisory_xact_lock(hashtext('ord:' || p_business::text));
    select coalesce(max(substring(order_number from '^ORD-\d{4}-(\d+)$')::int), 0) + 1 into nxt
      from public.online_orders where business_id = p_business and order_number like 'ORD-' || extract(year from p_date)::int || '-%';
    v_number := 'ORD-' || extract(year from p_date)::int || '-' || lpad(nxt::text, 3, '0');
  end if;
  if v_number is null then raise exception 'Enter the order number'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'An order needs at least one product';
  end if;
  if p_date is null or p_date > current_date + 1 then raise exception 'Pick an order date that is not in the future'; end if;
  if p_id is null then
    insert into public.online_orders (business_id, channel, order_number, order_date, created_by)
    values (p_business, coalesce(nullif(trim(p_channel), ''), 'Daraz'), v_number, p_date, auth.uid())
    returning id into oid;
  else
    oid := p_id;
    perform 1 from public.online_orders where id = oid and business_id = p_business and status = 'pending' for update;
    if not found then raise exception 'Only pending orders can be edited'; end if;
    delete from public.online_order_items where order_id = oid;
  end if;
  insert into public.online_order_items (order_id, line_no, product_name, quantity, unit_price)
  select oid, x.pos, trim(x.item->>'product_name'), (x.item->>'quantity')::numeric, (x.item->>'unit_price')::numeric
  from jsonb_array_elements(p_items) with ordinality as x(item, pos);
  update public.online_orders
     set channel = coalesce(nullif(trim(p_channel), ''), 'Daraz'), payment_type = p_payment_type, order_number = v_number, order_date = p_date,
         customer_name = nullif(trim(p_customer), ''), customer_phone = nullif(trim(p_phone), ''), delivery_address = nullif(trim(p_address), ''),
         courier = nullif(trim(p_courier), ''), tracking_number = nullif(trim(p_tracking), ''), delivery_charge = coalesce(round(p_delivery_charge, 2), 0),
         payout_amount = round(p_payout, 2), notes = nullif(trim(p_notes), ''),
         total_amount = (select sum(line_total) from public.online_order_items where order_id = oid) + coalesce(round(p_delivery_charge, 2), 0)
   where id = oid;
  perform public._log(p_business, case when p_id is null then 'create' else 'update' end, 'online_order', oid);
  return oid;
end $$;

-- pending > shipped > delivered. Before delivery it can be cancelled (items back in stock).
-- After shipping it can be returned (items back in stock). Cancelled and returned are final.
-- p_status null keeps the status: used to add the courier and tracking number later.
create function public.set_online_order_status(p_order uuid, p_status text, p_courier text default null, p_tracking text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o public.online_orders;
begin
  select * into o from public.online_orders where id = p_order for update;
  if not found or not public.has_role(o.business_id, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_courier is not null or p_tracking is not null then
    update public.online_orders set courier = coalesce(nullif(trim(p_courier), ''), courier), tracking_number = coalesce(nullif(trim(p_tracking), ''), tracking_number) where id = p_order;
  end if;
  if p_status is null and (p_courier is not null or p_tracking is not null) then
    perform public._log(o.business_id, 'tracking', 'online_order', p_order);
    return;
  end if;
  if p_status is null or (o.status, p_status) not in (('pending','shipped'), ('pending','delivered'), ('shipped','delivered'),
     ('pending','cancelled'), ('shipped','cancelled'), ('shipped','returned'), ('delivered','returned')) then
    raise exception 'This order cannot be changed from % to %', o.status, coalesce(p_status, 'nothing');
  end if;
  update public.online_orders set status = p_status where id = p_order;
  perform public._log(o.business_id, 'status_' || p_status, 'online_order', p_order);
end $$;

-- Records (or, with p_date null, clears) the money the online shop paid for an order.
create function public.set_online_order_payout(p_order uuid, p_amount numeric, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare o public.online_orders;
begin
  select * into o from public.online_orders where id = p_order for update;
  if not found or not public.has_role(o.business_id, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_date is null then
    if o.payout_on is not null and not public.has_role(o.business_id, array['owner','admin']) then raise exception 'Only an owner or admin can undo a payout'; end if;
    update public.online_orders set payout_on = null where id = p_order;
  else
    if p_amount is null or p_amount < 0 then raise exception 'Enter the amount received'; end if;
    if p_date > current_date + 1 then raise exception 'The date cannot be in the future'; end if;
    update public.online_orders set payout_amount = round(p_amount, 2), payout_on = p_date where id = p_order;
  end if;
  perform public._log(o.business_id, 'payout', 'online_order', p_order);
end $$;

-- p_mode 'count': p_quantity is what is on the shelf now. 'change': p_quantity is added (or taken away when negative).
create function public.adjust_stock(p_product uuid, p_mode text, p_quantity numeric, p_reason text, p_note text, p_date date)
returns numeric language plpgsql security definer set search_path = public as $$
declare pr public.products; v_now numeric; v_change numeric;
begin
  select * into pr from public.products where id = p_product for update;
  if not found or not public.has_role(pr.business_id, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_quantity is null or p_quantity <> round(p_quantity, 3) then raise exception 'Use at most 3 decimals'; end if;
  if p_date is null or p_date > current_date + 1 then raise exception 'The date cannot be in the future'; end if;
  select in_stock into v_now from public.product_stock where product_id = p_product;
  if p_mode = 'count' then
    if p_quantity < 0 then raise exception 'The count cannot be below 0'; end if;
    v_change := p_quantity - coalesce(v_now, 0);
  elsif p_mode = 'change' then
    v_change := p_quantity;
  else
    raise exception 'Invalid mode';
  end if;
  if v_change = 0 then return coalesce(v_now, 0); end if;
  insert into public.stock_adjustments (business_id, product_id, quantity_change, reason, note, adjusted_on, created_by)
  values (pr.business_id, p_product, v_change, p_reason, nullif(trim(p_note), ''), p_date, auth.uid());
  perform public._log(pr.business_id, 'adjust', 'stock', p_product);
  return coalesce(v_now, 0) + v_change;
end $$;

-- Only drafts (pending orders) can be deleted. Owners and admins only.
create function public.delete_online_order(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o public.online_orders;
begin
  select * into o from public.online_orders where id = p_order for update;
  if not found or not public.has_role(o.business_id, array['owner','admin']) then raise exception 'Not allowed'; end if;
  if o.status <> 'pending' then raise exception 'Only pending orders can be deleted. Cancel it instead.'; end if;
  delete from public.online_orders where id = p_order;
  perform public._log(o.business_id, 'delete', 'online_order', p_order);
end $$;

-- ---------- Security ----------------------------------------------------
alter table public.online_orders enable row level security;
alter table public.online_order_items enable row level security;
alter table public.stock_adjustments enable row level security;
create policy online_orders_select on public.online_orders for select using (public.is_member(business_id));
create policy online_order_items_select on public.online_order_items for select using (
  exists (select 1 from public.online_orders o where o.id = order_id and public.is_member(o.business_id)));
create policy stock_adjustments_select on public.stock_adjustments for select using (public.is_member(business_id));
revoke all on public.online_orders, public.online_order_items, public.stock_adjustments, public.stock_movements, public.product_stock from anon, authenticated;
grant select on public.online_orders, public.online_order_items, public.stock_adjustments, public.stock_movements, public.product_stock to authenticated;

revoke all on function public.save_online_order(uuid, uuid, text, text, text, date, text, text, text, text, text, numeric, numeric, text, jsonb),
  public.set_online_order_status(uuid, text, text, text), public.set_online_order_payout(uuid, numeric, date),
  public.adjust_stock(uuid, text, numeric, text, text, date), public.delete_online_order(uuid) from public, anon, authenticated;
grant execute on function public.save_online_order(uuid, uuid, text, text, text, date, text, text, text, text, text, numeric, numeric, text, jsonb),
  public.set_online_order_status(uuid, text, text, text), public.set_online_order_payout(uuid, numeric, date),
  public.adjust_stock(uuid, text, numeric, text, text, date), public.delete_online_order(uuid) to authenticated;

commit;
