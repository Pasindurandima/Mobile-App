-- =====================================================================
-- CredTrack migration 012 - Barcodes on products, and serial numbers with warranty.
-- A serial number is one physical unit (one camera, one DVR). It can be received on a purchase
-- and sold on an invoice or an online order. Its warranty starts on the day it was sold.
-- Needs migrations 006 (products), 007 (invoices) and 009 (orders). Run once, in Supabase Dashboard > SQL Editor.
-- =====================================================================
begin;

alter table public.products
  add column barcode text check (barcode is null or (length(barcode) between 1 and 64 and barcode = trim(barcode))),
  add column warranty_months int check (warranty_months between 0 and 120),
  add column track_serials boolean not null default false,
  -- Other barcodes on the same product: many boxes carry a material code and an EAN, and a new batch can have a new code.
  add column alt_barcodes text[] not null default '{}' check (cardinality(alt_barcodes) <= 10);
-- One barcode points to one product in a business.
create unique index products_barcode_unique on public.products (business_id, barcode) where barcode is not null;
create index products_alt_barcodes on public.products using gin (alt_barcodes);

-- The product of a business that has this barcode, as its main or another barcode.
create function public._product_by_barcode(p_business uuid, p_code text, p_except uuid default null) returns public.products
language sql stable security definer set search_path = public as $$
  select * from public.products
   where business_id = p_business and id is distinct from p_except and (barcode = p_code or p_code = any(alt_barcodes))
   limit 1;
$$;

-- Tidies the other barcodes (trimmed, no blanks, no repeats, not the main one) and makes sure
-- no barcode is on two products of a business, whether as a main or another barcode.
create function public._products_barcode_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare code text; other public.products;
begin
  new.alt_barcodes := coalesce((select array_agg(c order by o) from (
      select distinct on (trim(c)) trim(c) as c, o from unnest(new.alt_barcodes) with ordinality u(c, o)
       where trim(c) <> '' and trim(c) is distinct from new.barcode order by trim(c), o) x), '{}');
  if exists (select 1 from unnest(new.alt_barcodes) c where length(c) > 64) then
    raise exception 'A barcode can have at most 64 characters' using errcode = '23514';
  end if;
  -- Two saves at the same moment must not both take a barcode.
  perform pg_advisory_xact_lock(hashtext('barcodes:' || new.business_id::text));
  foreach code in array array_remove(new.alt_barcodes || new.barcode, null) loop
    other := public._product_by_barcode(new.business_id, code, new.id);
    if other.id is not null then
      raise exception 'Barcode % is already on %', code, other.product_name using errcode = '23505';
    end if;
  end loop;
  return new;
end $$;
create trigger products_barcode_check before insert or update of barcode, alt_barcodes, business_id on public.products
  for each row execute function public._products_barcode_check();

create table public.serial_numbers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  serial text not null check (length(serial) between 1 and 80 and serial = trim(serial)),
  purchase_id uuid references public.purchases(id) on delete set null,
  invoice_id uuid references public.invoices(id) on delete set null,
  order_id uuid references public.online_orders(id) on delete set null,
  -- Copied from the product when sold, so a later change to the product does not change this unit's warranty.
  warranty_months int check (warranty_months between 0 and 120),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (invoice_id is null or order_id is null)
);
-- The same serial cannot be entered twice for a product (letter case ignored).
create unique index serial_numbers_unique on public.serial_numbers (business_id, product_id, upper(serial));
create index on public.serial_numbers (business_id, upper(serial));
create index on public.serial_numbers (invoice_id);
create index on public.serial_numbers (order_id);
create index on public.serial_numbers (purchase_id);

-- Everything about each unit: where it came from, who has it, and its warranty.
-- state: sold (on an invoice given to the customer, or an order not cancelled or returned),
--        reserved (on a draft invoice), in_stock (received, not sold), unknown (typed in on a sale that was then cancelled).
create view public.serial_details with (security_invoker = true) as
select x.*,
       case when x.sold_on is not null and x.warranty is not null then (x.sold_on + make_interval(months => x.warranty))::date end as warranty_until
from (
  select s.id, s.business_id, s.product_id, s.serial, s.purchase_id, s.invoice_id, s.order_id, s.created_at,
         p.product_name, coalesce(s.warranty_months, p.warranty_months) as warranty,
         pu.invoice_number as purchase_number, pu.purchase_date, sh.shop_name,
         i.invoice_number, i.invoice_date, i.status as invoice_status, i.customer_id,
         o.channel, o.order_number, o.order_date, o.status as order_status,
         coalesce(c.customer_name, o.customer_name) as customer_name, coalesce(c.phone, o.customer_phone) as customer_phone,
         case when i.status in ('sent','paid') then i.invoice_date
              when o.status in ('pending','shipped','delivered') then o.order_date end as sold_on,
         case when i.status in ('sent','paid') or o.status in ('pending','shipped','delivered') then 'sold'
              when i.status = 'draft' then 'reserved'
              when s.purchase_id is not null then 'in_stock'
              else 'unknown' end as state
    from public.serial_numbers s
    join public.products p on p.id = s.product_id
    left join public.purchases pu on pu.id = s.purchase_id
    left join public.shops sh on sh.id = pu.shop_id
    left join public.invoices i on i.id = s.invoice_id
    left join public.customers c on c.id = i.customer_id
    left join public.online_orders o on o.id = s.order_id
) x;

-- Product of a business by name (letter case and outer spaces ignored).
create function public._product_by_name(p_business uuid, p_name text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.products where business_id = p_business and lower(product_name) = lower(trim(p_name)) limit 1;
$$;

-- Saves barcodes scanned while typing a purchase or invoice onto the products, by product name.
-- A product without a barcode gets it as its barcode; a product that has one gets it as another barcode.
-- A barcode already on any product is left alone. Returns how many were saved.
create function public.set_product_barcodes(p_business uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; pid uuid;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  for r in select trim(x->>'product_name') as name, trim(x->>'barcode') as code from jsonb_array_elements(coalesce(p_items, '[]')) x loop
    continue when coalesce(r.code, '') = '' or coalesce(r.name, '') = '';
    continue when length(r.code) > 64 or (public._product_by_barcode(p_business, r.code)).id is not null;
    pid := public._product_by_name(p_business, r.name);
    continue when pid is null;
    update public.products set barcode = coalesce(barcode, r.code),
                               alt_barcodes = case when barcode is null then alt_barcodes else alt_barcodes || r.code end
     where id = pid and (barcode is null or cardinality(alt_barcodes) < 10);
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- Problems with serials before saving: [{serial, product_name, reason}]. Empty means all is well.
--   p_kind 'sale': a serial on another invoice (not cancelled) or another live order.
--   p_kind 'purchase': a serial already received on another purchase.
-- p_doc is the invoice, order or purchase being edited, so its own serials are not a problem.
create function public.check_serials(p_business uuid, p_kind text, p_doc uuid, p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r record; d public.serial_details; result jsonb := '[]'; seen text[] := '{}'; pid uuid;
begin
  if not public.is_member(p_business) then raise exception 'Not allowed'; end if;
  if p_kind not in ('sale','purchase') then raise exception 'Invalid kind'; end if;
  for r in select trim(x->>'product_name') as name, trim(s) as serial
             from jsonb_array_elements(coalesce(p_items, '[]')) x, jsonb_array_elements_text(coalesce(x->'serials', '[]')) s loop
    continue when coalesce(r.serial, '') = '';
    if upper(r.name || '|' || r.serial) = any(seen) then
      result := result || jsonb_build_object('serial', r.serial, 'product_name', r.name, 'reason', 'Scanned twice');
      continue;
    end if;
    seen := seen || upper(r.name || '|' || r.serial);
    pid := public._product_by_name(p_business, r.name);
    continue when pid is null;
    select * into d from public.serial_details where business_id = p_business and product_id = pid and upper(serial) = upper(r.serial);
    continue when not found;
    if p_kind = 'sale' then
      if d.invoice_id is not null and d.invoice_id is distinct from p_doc and d.invoice_status <> 'cancelled' then
        result := result || jsonb_build_object('serial', r.serial, 'product_name', r.name, 'reason',
          'Already on ' || d.invoice_number || coalesce(' (' || d.customer_name || ')', ''));
      elsif d.order_id is not null and d.order_id is distinct from p_doc and d.order_status in ('pending','shipped','delivered') then
        result := result || jsonb_build_object('serial', r.serial, 'product_name', r.name, 'reason', 'Already sent on ' || d.channel || ' ' || d.order_number);
      end if;
    elsif d.purchase_id is not null and d.purchase_id is distinct from p_doc then
      result := result || jsonb_build_object('serial', r.serial, 'product_name', r.name, 'reason', 'Already received on ' || d.purchase_number);
    end if;
  end loop;
  return result;
end $$;

-- Puts the serials of a saved invoice, order or purchase in place of the ones it had before.
-- p_items: [{product_name, serials: [..]}]. Refuses a serial that is on another sale (or another purchase).
create function public.assign_serials(p_business uuid, p_kind text, p_doc uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare r record; pid uuid; u public.serial_numbers; d public.serial_details; n int := 0; months int;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_kind = 'invoice' then
    perform 1 from public.invoices where id = p_doc and business_id = p_business and status = 'draft' for update;
    if not found then raise exception 'Serials can only be changed while the invoice is a draft'; end if;
  elsif p_kind = 'order' then
    perform 1 from public.online_orders where id = p_doc and business_id = p_business and status = 'pending' for update;
    if not found then raise exception 'Serials can only be changed while the order is still to send'; end if;
  elsif p_kind = 'purchase' then
    perform 1 from public.purchases where id = p_doc and business_id = p_business for update;
    if not found then raise exception 'Purchase not found'; end if;
  else
    raise exception 'Invalid kind';
  end if;
  perform pg_advisory_xact_lock(hashtext('serials:' || p_business::text));

  -- Let go of the serials this record had. Units that were only ever on this record are removed.
  if p_kind = 'invoice' then update public.serial_numbers set invoice_id = null where invoice_id = p_doc;
  elsif p_kind = 'order' then update public.serial_numbers set order_id = null where order_id = p_doc;
  else update public.serial_numbers set purchase_id = null where purchase_id = p_doc;
  end if;
  delete from public.serial_numbers where business_id = p_business and purchase_id is null and invoice_id is null and order_id is null;

  for r in select trim(x->>'product_name') as name, trim(s) as serial
             from jsonb_array_elements(coalesce(p_items, '[]')) x, jsonb_array_elements_text(coalesce(x->'serials', '[]')) s loop
    continue when coalesce(r.serial, '') = '';
    pid := public._product_by_name(p_business, r.name);
    if pid is null then
      insert into public.products (business_id, product_name) values (p_business, trim(r.name)) returning id into pid;
    end if;
    select * into u from public.serial_numbers where business_id = p_business and product_id = pid and upper(serial) = upper(r.serial) for update;
    if not found then
      insert into public.serial_numbers (business_id, product_id, serial, created_by) values (p_business, pid, r.serial, auth.uid()) returning * into u;
    end if;
    select * into d from public.serial_details where id = u.id;
    if p_kind = 'purchase' then
      if u.purchase_id is not null then raise exception 'Serial % is already received on %', r.serial, d.purchase_number; end if;
      update public.serial_numbers set purchase_id = p_doc where id = u.id;
    else
      if u.invoice_id is not null and d.invoice_status <> 'cancelled' then
        raise exception 'Serial % is already on %', r.serial, d.invoice_number;
      end if;
      if u.order_id is not null and d.order_status in ('pending','shipped','delivered') then
        raise exception 'Serial % is already sent on % %', r.serial, d.channel, d.order_number;
      end if;
      select warranty_months into months from public.products where id = pid;
      update public.serial_numbers
         set invoice_id = case when p_kind = 'invoice' then p_doc end,
             order_id = case when p_kind = 'order' then p_doc end,
             warranty_months = months
       where id = u.id;
    end if;
    n := n + 1;
  end loop;
  perform public._log(p_business, 'serials', p_kind, p_doc);
  return n;
end $$;

-- Removes a unit typed in by mistake. Not when it is sold.
create function public.delete_serial(p_serial uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d public.serial_details;
begin
  select * into d from public.serial_details where id = p_serial;
  if not found or not public.has_role(d.business_id, array['owner','admin']) then raise exception 'Not allowed'; end if;
  if d.state in ('sold','reserved') then raise exception 'This serial is on % and cannot be deleted', coalesce(d.invoice_number, d.channel || ' ' || d.order_number); end if;
  delete from public.serial_numbers where id = p_serial;
end $$;

alter table public.serial_numbers enable row level security;
create policy serial_numbers_select on public.serial_numbers for select using (public.is_member(business_id));
revoke all on public.serial_numbers, public.serial_details from anon, authenticated;
grant select on public.serial_numbers, public.serial_details to authenticated;

revoke all on function public._product_by_barcode(uuid, text, uuid), public._products_barcode_check(), public._product_by_name(uuid, text), public.set_product_barcodes(uuid, jsonb), public.check_serials(uuid, text, uuid, jsonb),
  public.assign_serials(uuid, text, uuid, jsonb), public.delete_serial(uuid) from public, anon, authenticated;
grant execute on function public.set_product_barcodes(uuid, jsonb), public.check_serials(uuid, text, uuid, jsonb),
  public.assign_serials(uuid, text, uuid, jsonb), public.delete_serial(uuid) to authenticated;

commit;
