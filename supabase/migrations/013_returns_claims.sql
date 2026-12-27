-- =====================================================================
-- CredTrack migration 013 - Customer returns, and warranty claims (repair / replace).
--   Returns: items a customer brings back on a final invoice. Good items go back into stock,
--   faulty ones do not. The money is first taken off what the customer still owes (return credit),
--   the rest can be paid back (refund).
--   Claims: a unit brought in under warranty. It can go to the supplier, come back repaired or
--   replaced (the new unit keeps the rest of the old warranty), or be rejected; then it is handed back.
-- Needs migrations 007, 008, 009 and 012. Run once, in Supabase Dashboard > SQL Editor.
-- =====================================================================
begin;

-- ---------- Returns ----------------------------------------------------
create table public.sales_returns (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  return_number text not null,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  return_date date not null,
  reason text,
  -- What the returned items are worth (their share of the invoice total, after discounts).
  value_amount numeric(12,2) not null default 0 check (value_amount >= 0),
  -- Taken off what the customer still owed on the invoice.
  credit_amount numeric(12,2) not null default 0 check (credit_amount >= 0),
  -- Money paid back to the customer.
  refund_amount numeric(12,2) not null default 0 check (refund_amount >= 0),
  refund_method text check (refund_method in ('cash','bank_transfer','cheque','card','other')),
  status text not null default 'done' check (status in ('done','void')),
  void_reason text,
  client_ref uuid unique,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (business_id, return_number),
  check (credit_amount + refund_amount <= value_amount),
  check ((refund_amount > 0) = (refund_method is not null)),
  check ((status = 'void') = (void_reason is not null))
);
create index on public.sales_returns (invoice_id);
create index on public.sales_returns (business_id, return_date);

create table public.sales_return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.sales_returns(id) on delete cascade,
  line_no int not null,
  product_name text not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_value numeric(12,2) not null check (unit_value >= 0),
  -- true: good, back on the shelf. false: faulty, kept out of stock.
  restock boolean not null,
  serials text[] not null default '{}',
  unique (return_id, line_no)
);

-- Return credit is kept as a payment on the invoice, so every balance in the app stays right.
-- It is not money received: the app leaves it out of the money received totals.
alter table public.invoice_payments add column return_id uuid references public.sales_returns(id) on delete cascade;
alter table public.invoice_payments drop constraint invoice_payments_payment_method_check;
alter table public.invoice_payments add constraint invoice_payments_payment_method_check
  check (payment_method in ('cash','bank_transfer','cheque','card','other','return_credit'));
alter table public.invoice_payments add constraint invoice_payments_return_credit_check check ((payment_method = 'return_credit') = (return_id is not null));

-- ---------- Units: returned, faulty, replaced ----------------------------
alter table public.serial_numbers
  add column return_id uuid references public.sales_returns(id) on delete set null,
  -- Faulty units cannot be sold: returned as faulty, or swapped for a new one on a claim.
  add column faulty boolean not null default false,
  add column replaced_by uuid references public.serial_numbers(id) on delete set null;

-- ---------- Warranty claims --------------------------------------------
create table public.warranty_claims (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  claim_number text not null,
  serial_id uuid references public.serial_numbers(id) on delete set null,
  serial_text text,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null,
  customer_phone text,
  invoice_id uuid references public.invoices(id) on delete set null,
  order_id uuid references public.online_orders(id) on delete set null,
  problem text not null,
  received_on date not null,
  -- The warranty on the day the unit came in.
  warranty_until date,
  in_warranty boolean not null,
  status text not null default 'received' check (status in ('received','at_supplier','ready','closed')),
  outcome text check (outcome in ('repaired','replaced','rejected')),
  shop_id uuid references public.shops(id) on delete set null,
  sent_on date,
  back_on date,
  closed_on date,
  replacement_serial_id uuid references public.serial_numbers(id) on delete set null,
  replaced_from_stock boolean not null default false,
  -- What the customer pays, for a repair out of warranty. Only kept as a note of the amount.
  charge numeric(12,2) check (charge >= 0),
  client_ref uuid unique,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (business_id, claim_number),
  check ((status in ('ready','closed')) = (outcome is not null))
);
create index on public.warranty_claims (business_id, status);
create index on public.warranty_claims (serial_id);
create index on public.warranty_claims (customer_id);
-- One open claim per unit.
create unique index warranty_claims_one_open on public.warranty_claims (serial_id) where serial_id is not null and status <> 'closed';

-- Everything that happened to a claim, in order.
create table public.warranty_claim_events (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.warranty_claims(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  action text not null check (action in ('received','sent','repaired','replaced','rejected','handed_over','note')),
  happened_on date not null,
  note text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index on public.warranty_claim_events (claim_id);

-- Stock taken for a warranty replacement.
alter table public.stock_adjustments drop constraint stock_adjustments_reason_check;
alter table public.stock_adjustments add constraint stock_adjustments_reason_check
  check (reason in ('opening','count','damaged','returned','other','warranty'));

-- ---------- Views ------------------------------------------------------
-- Same as migration 009, plus good items returned by customers.
create or replace view public.stock_movements with (security_invoker = true) as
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
  union all
  select r.business_id, lower(trim(ri.product_name)), r.return_date, 'return', r.id, r.return_number, ri.quantity, r.created_at
    from public.sales_return_items ri join public.sales_returns r on r.id = ri.return_id join public.invoices v on v.id = r.invoice_id
   where r.status = 'done' and ri.restock and v.status in ('sent','paid')
) m on m.business_id = pr.business_id and m.name_key = lower(pr.product_name)
union all
select a.business_id, a.product_id, a.adjusted_on, 'adjustment', a.id, a.reason, a.quantity_change, a.created_at
  from public.stock_adjustments a;

create or replace view public.product_stock with (security_invoker = true) as
select pr.id as product_id, pr.business_id, pr.product_name, pr.unit, pr.cost_price, pr.selling_price, pr.is_active, pr.reorder_level,
       coalesce(sum(m.quantity) filter (where m.kind = 'purchase'), 0)::numeric(12,3) as bought,
       coalesce(-sum(m.quantity) filter (where m.kind = 'invoice'), 0)::numeric(12,3) as sold,
       coalesce(-sum(m.quantity) filter (where m.kind = 'online_order'), 0)::numeric(12,3) as sent_online,
       coalesce(sum(m.quantity) filter (where m.kind = 'adjustment'), 0)::numeric(12,3) as adjusted,
       coalesce(sum(m.quantity), 0)::numeric(12,3) as in_stock,
       coalesce(sum(m.quantity) filter (where m.kind = 'return'), 0)::numeric(12,3) as returned
  from public.products pr
  left join public.stock_movements m on m.product_id = pr.id
 group by pr.id;

-- Same as migration 012, plus returns, faulty units, replacements and open claims.
-- state: sold, reserved, faulty (cannot be sold), in_stock (received or returned in good order), unknown.
-- New columns go at the end, so the view can be replaced in place.
create or replace view public.serial_details with (security_invoker = true) as
select x.id, x.business_id, x.product_id, x.serial, x.purchase_id, x.invoice_id, x.order_id, x.created_at, x.product_name, x.warranty,
       x.purchase_number, x.purchase_date, x.shop_name, x.invoice_number, x.invoice_date, x.invoice_status, x.customer_id,
       x.channel, x.order_number, x.order_date, x.order_status, x.customer_name, x.customer_phone, x.sold_on, x.state,
       case when x.sold_on is not null and x.warranty is not null then (x.sold_on + make_interval(months => x.warranty))::date end as warranty_until,
       x.return_id, x.return_number, x.returned_on, x.faulty, x.replaced_by, x.replaced_by_serial, x.replaces_id, x.replaces_serial,
       x.open_claim_id, x.open_claim_number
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
              when s.faulty then 'faulty'
              when s.purchase_id is not null or s.return_id is not null then 'in_stock'
              else 'unknown' end as state,
         s.return_id, r.return_number, r.return_date as returned_on, s.faulty,
         s.replaced_by, nu.serial as replaced_by_serial,
         ou.id as replaces_id, ou.serial as replaces_serial,
         oc.id as open_claim_id, oc.claim_number as open_claim_number
    from public.serial_numbers s
    join public.products p on p.id = s.product_id
    left join public.purchases pu on pu.id = s.purchase_id
    left join public.shops sh on sh.id = pu.shop_id
    left join public.invoices i on i.id = s.invoice_id
    left join public.customers c on c.id = i.customer_id
    left join public.online_orders o on o.id = s.order_id
    left join public.sales_returns r on r.id = s.return_id and r.status = 'done'
    left join public.serial_numbers nu on nu.id = s.replaced_by
    left join lateral (select id, serial from public.serial_numbers z where z.replaced_by = s.id limit 1) ou on true
    left join public.warranty_claims oc on oc.serial_id = s.id and oc.status <> 'closed'
) x;

-- ---------- Serials: replaced from migration 012 -------------------------
create or replace function public.check_serials(p_business uuid, p_kind text, p_doc uuid, p_items jsonb) returns jsonb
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
      if d.state = 'faulty' then
        result := result || jsonb_build_object('serial', r.serial, 'product_name', r.name, 'reason', 'Marked faulty' || coalesce(' (returned on ' || d.return_number || ')', ''));
      elsif d.invoice_id is not null and d.invoice_id is distinct from p_doc and d.invoice_status <> 'cancelled' then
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

create or replace function public.assign_serials(p_business uuid, p_kind text, p_doc uuid, p_items jsonb) returns int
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
  delete from public.serial_numbers s where s.business_id = p_business and s.purchase_id is null and s.invoice_id is null and s.order_id is null
     and s.return_id is null and not s.faulty and not exists (select 1 from public.serial_numbers o where o.replaced_by = s.id)
     and not exists (select 1 from public.warranty_claims c where c.serial_id = s.id or c.replacement_serial_id = s.id);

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
      if u.faulty then raise exception 'Serial % is marked faulty and cannot be sold', r.serial; end if;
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

create or replace function public.delete_serial(p_serial uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d public.serial_details;
begin
  select * into d from public.serial_details where id = p_serial;
  if not found or not public.has_role(d.business_id, array['owner','admin']) then raise exception 'Not allowed'; end if;
  if d.state in ('sold','reserved') then raise exception 'This serial is on % and cannot be deleted', coalesce(d.invoice_number, d.channel || ' ' || d.order_number); end if;
  if exists (select 1 from public.warranty_claims c where c.serial_id = p_serial or c.replacement_serial_id = p_serial) then
    raise exception 'This serial is on a warranty claim and cannot be deleted';
  end if;
  delete from public.serial_numbers where id = p_serial;
end $$;

-- A return credit is taken back by voiding the return, never on its own.
create or replace function public.reverse_invoice_payment(p_payment uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare p public.invoice_payments; v_invoice uuid;
begin
  select invoice_id into v_invoice from public.invoice_payments where id = p_payment;
  perform 1 from public.invoices where id = v_invoice for update;
  select * into p from public.invoice_payments where id = p_payment for update;
  if not found or not public.has_role(p.business_id, array['owner','admin']) then raise exception 'Not allowed'; end if;
  if p.payment_method = 'return_credit' then raise exception 'This is credit from a return. Void the return instead.'; end if;
  if p.status <> 'active' then raise exception 'This payment is already reversed'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Enter a reason'; end if;
  update public.invoice_payments set status = 'reversed', reversal_reason = trim(p_reason) where id = p_payment;
  perform public._refresh_invoice(v_invoice);
  perform public._log(p.business_id, 'reverse', 'invoice_payment', p_payment);
end $$;

-- Next number like RET-0001 or CLM-0001 for a business. Call while holding the lock for that kind.
create function public._next_number(p_table text, p_column text, p_business uuid, p_prefix text) returns text
language plpgsql stable security definer set search_path = public as $$
declare n int;
begin
  execute format('select coalesce(max(substring(%I from ''^%s-(\d{1,9})$'')::int), 0) + 1 from public.%I where business_id = $1', p_column, p_prefix, p_table)
    into n using p_business;
  return p_prefix || '-' || lpad(n::text, 4, '0');
end $$;

-- ---------- Return functions --------------------------------------------
-- Items brought back on a final invoice. p_items: [{line_no, quantity, restock, serials: [..]}].
-- The value is taken off what the customer owes first; p_refund (at most the rest, and at most what was paid) is paid back.
create function public.create_sales_return(p_invoice uuid, p_date date, p_reason text, p_items jsonb,
  p_refund numeric, p_refund_method text, p_client_ref uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare i public.invoices; it public.invoice_items; r record; old public.sales_returns; rid uuid; pid uuid; s text; u public.serial_numbers;
  v_num text; v_done numeric; v_unit numeric; v_value numeric := 0; v_prev numeric; v_credit numeric; v_paid numeric; v_refunded numeric;
  v_refundable numeric; v_refund numeric := round(coalesce(p_refund, 0), 2); seen int[] := '{}'; v_serials text[];
begin
  select * into i from public.invoices where id = p_invoice for update;
  if not found or not public.has_role(i.business_id, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_client_ref is not null then
    select * into old from public.sales_returns where client_ref = p_client_ref;
    if found then
      if old.invoice_id = p_invoice then return old.id; end if;
      raise exception 'This return was already saved';
    end if;
  end if;
  if i.status not in ('sent','paid') then raise exception 'Only a final invoice can have returns'; end if;
  if p_date is null or p_date > current_date + 1 then raise exception 'The return date cannot be in the future'; end if;
  if p_date < i.invoice_date then raise exception 'The return date cannot be before the invoice date'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Choose what came back'; end if;

  perform pg_advisory_xact_lock(hashtext('returns:' || i.business_id::text));
  v_num := public._next_number('sales_returns', 'return_number', i.business_id, 'RET');
  insert into public.sales_returns (business_id, return_number, invoice_id, customer_id, return_date, reason, client_ref, created_by)
  values (i.business_id, v_num, p_invoice, i.customer_id, p_date, nullif(trim(p_reason), ''), p_client_ref, auth.uid())
  returning id into rid;

  for r in select (x->>'line_no')::int as line_no, (x->>'quantity')::numeric as qty, coalesce((x->>'restock')::boolean, true) as restock,
                  coalesce(x->'serials', '[]') as serials
             from jsonb_array_elements(p_items) x loop
    if r.line_no = any(seen) then raise exception 'A line is listed twice'; end if;
    seen := seen || r.line_no;
    select * into it from public.invoice_items where invoice_id = p_invoice and line_no = r.line_no;
    if not found then raise exception 'That line is not on this invoice'; end if;
    if r.qty is null or r.qty <= 0 or r.qty <> round(r.qty, 3) then raise exception 'Enter a quantity above 0 for %', it.product_name; end if;
    select coalesce(sum(ri.quantity), 0) into v_done
      from public.sales_return_items ri join public.sales_returns x on x.id = ri.return_id
     where x.invoice_id = p_invoice and x.status = 'done' and ri.line_no = r.line_no;
    if r.qty > it.quantity - v_done then raise exception 'Only % of % can still come back', it.quantity - v_done, it.product_name; end if;
    select array(select distinct trim(z) from jsonb_array_elements_text(r.serials) z where trim(z) <> '') into v_serials;
    if cardinality(v_serials) > r.qty then raise exception 'More serial numbers than units for %', it.product_name; end if;
    -- The unit's share of the invoice total: its line after the line discount, less its part of the invoice discount.
    v_unit := case when i.subtotal > 0 then round(it.line_total / it.quantity * i.total_amount / i.subtotal, 2) else 0 end;
    insert into public.sales_return_items (return_id, line_no, product_name, quantity, unit_value, restock, serials)
    values (rid, r.line_no, it.product_name, r.qty, v_unit, r.restock, v_serials);
    v_value := v_value + round(r.qty * v_unit, 2);
    pid := public._product_by_name(i.business_id, it.product_name);
    foreach s in array v_serials loop
      select * into u from public.serial_numbers
       where business_id = i.business_id and product_id = pid and upper(serial) = upper(s) and invoice_id = p_invoice for update;
      if not found then raise exception 'Serial % is not on this invoice for %', s, it.product_name; end if;
      update public.serial_numbers set invoice_id = null, return_id = rid, faulty = not r.restock where id = u.id;
    end loop;
  end loop;

  -- Rounding must never give back more than the invoice was worth.
  select coalesce(sum(value_amount), 0), coalesce(sum(refund_amount), 0) into v_prev, v_refunded
    from public.sales_returns where invoice_id = p_invoice and status = 'done' and id <> rid;
  v_value := least(v_value, greatest(i.total_amount - v_prev, 0));
  v_credit := least(v_value, i.total_amount - i.paid_amount);
  select coalesce(sum(amount), 0) into v_paid from public.invoice_payments
   where invoice_id = p_invoice and status = 'active' and payment_method <> 'return_credit';
  v_refundable := greatest(least(v_value - v_credit, v_paid - v_refunded), 0);
  if v_refund < 0 then raise exception 'The refund cannot be below 0'; end if;
  if v_refund > v_refundable then raise exception 'The refund can be at most %', v_refundable; end if;
  if v_refund > 0 and (p_refund_method is null or p_refund_method not in ('cash','bank_transfer','cheque','card','other')) then
    raise exception 'Choose how the money was paid back';
  end if;
  update public.sales_returns
     set value_amount = v_value, credit_amount = v_credit, refund_amount = v_refund, refund_method = case when v_refund > 0 then p_refund_method end
   where id = rid;
  if v_credit > 0 then
    insert into public.invoice_payments (business_id, invoice_id, amount, payment_method, paid_on, reference_number, return_id, created_by)
    values (i.business_id, p_invoice, v_credit, 'return_credit', p_date, v_num, rid, auth.uid());
    perform public._refresh_invoice(p_invoice);
  end if;
  perform public._log(i.business_id, 'create', 'sales_return', rid);
  return rid;
end $$;

-- Undoes a return made by mistake: stock, serials and credit go back. Owners and admins only.
create function public.void_sales_return(p_return uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare x public.sales_returns; u public.serial_numbers;
begin
  select * into x from public.sales_returns where id = p_return;
  if not found or not public.has_role(x.business_id, array['owner','admin']) then raise exception 'Not allowed'; end if;
  perform 1 from public.invoices where id = x.invoice_id for update;
  select * into x from public.sales_returns where id = p_return for update;
  if x.status <> 'done' then raise exception 'This return is already void'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Enter a reason'; end if;
  for u in select * from public.serial_numbers where return_id = p_return for update loop
    if u.invoice_id is not null or u.order_id is not null then
      raise exception 'Serial % was sold again after the return. Take it off that sale first.', u.serial;
    end if;
    if exists (select 1 from public.warranty_claims c where c.replacement_serial_id = u.id) then
      raise exception 'Serial % was given as a warranty replacement', u.serial;
    end if;
  end loop;
  update public.serial_numbers set invoice_id = x.invoice_id, return_id = null, faulty = false where return_id = p_return;
  update public.invoice_payments set status = 'reversed', reversal_reason = 'Return ' || x.return_number || ' voided: ' || trim(p_reason)
   where return_id = p_return and status = 'active';
  update public.sales_returns set status = 'void', void_reason = trim(p_reason) where id = p_return;
  perform public._refresh_invoice(x.invoice_id);
  perform public._log(x.business_id, 'void', 'sales_return', p_return);
end $$;

-- ---------- Claim functions ---------------------------------------------
-- Opens a claim. With p_serial (a unit in the app) the product, customer, sale and warranty come from the unit.
-- Without it, p_product_name and the customer are needed; p_serial_text keeps an S/N the app does not know.
create function public.open_warranty_claim(p_business uuid, p_serial uuid, p_product_name text, p_serial_text text,
  p_customer uuid, p_customer_name text, p_customer_phone text, p_problem text, p_date date, p_client_ref uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare d public.serial_details; c public.customers; old public.warranty_claims; cid uuid; v_num text; v_id uuid;
  v_pid uuid; v_pname text; v_stext text; v_until date; v_inv uuid; v_ord uuid; v_cname text; v_cphone text;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_client_ref is not null then
    select * into old from public.warranty_claims where client_ref = p_client_ref;
    if found then
      if old.business_id = p_business then return old.id; end if;
      raise exception 'This claim was already saved';
    end if;
  end if;
  if coalesce(trim(p_problem), '') = '' then raise exception 'Write what is wrong with it'; end if;
  if p_date is null or p_date > current_date + 1 then raise exception 'The date cannot be in the future'; end if;
  if p_serial is not null then
    select * into d from public.serial_details where id = p_serial and business_id = p_business;
    if not found then raise exception 'Serial number not found'; end if;
    if d.open_claim_id is not null then raise exception 'This unit already has an open claim: %', d.open_claim_number; end if;
    v_pid := d.product_id; v_pname := d.product_name; v_stext := d.serial;
    v_inv := d.invoice_id; v_ord := d.order_id; v_until := d.warranty_until;
    cid := d.customer_id; v_cname := d.customer_name; v_cphone := d.customer_phone;
  else
    v_pname := nullif(trim(p_product_name), '');
    if v_pname is null then raise exception 'Choose the product'; end if;
    v_pid := public._product_by_name(p_business, v_pname);
    v_stext := nullif(trim(p_serial_text), '');
  end if;
  if cid is null and p_customer is not null then
    select * into c from public.customers where id = p_customer and business_id = p_business;
    if not found then raise exception 'Customer not found'; end if;
    cid := c.id; v_cname := c.customer_name; v_cphone := c.phone;
  end if;
  v_cname := coalesce(v_cname, nullif(trim(p_customer_name), ''));
  v_cphone := coalesce(v_cphone, nullif(trim(p_customer_phone), ''));
  if v_cname is null then raise exception 'Enter the customer name'; end if;

  perform pg_advisory_xact_lock(hashtext('claims:' || p_business::text));
  v_num := public._next_number('warranty_claims', 'claim_number', p_business, 'CLM');
  insert into public.warranty_claims (business_id, claim_number, serial_id, serial_text, product_id, product_name, customer_id, customer_name, customer_phone,
    invoice_id, order_id, problem, received_on, warranty_until, in_warranty, client_ref, created_by)
  values (p_business, v_num, p_serial, v_stext, v_pid, v_pname, cid, v_cname, v_cphone, v_inv, v_ord, trim(p_problem), p_date,
    v_until, coalesce(v_until >= p_date, false), p_client_ref, auth.uid())
  returning id into v_id;
  insert into public.warranty_claim_events (claim_id, business_id, action, happened_on, note, created_by)
  values (v_id, p_business, 'received', p_date, trim(p_problem), auth.uid());
  perform public._log(p_business, 'create', 'warranty_claim', v_id);
  return v_id;
end $$;

-- Moves a claim on. p_action:
--   send   : received -> at_supplier (p_shop: the supplier)
--   back   : received or at_supplier -> ready, with p_outcome repaired, replaced or rejected.
--            replaced: p_new_serial is the S/N of the new unit (needed when the old one has an S/N in the app);
--            p_from_stock takes the new unit from your stock (stock goes down by one).
--   close  : ready -> closed, handed back to the customer
--   note   : adds a note, any time
--   delete : a claim opened by mistake, while still received (owners and admins)
create function public.update_warranty_claim(p_claim uuid, p_action text, p_date date, p_note text default null, p_shop uuid default null,
  p_outcome text default null, p_new_serial text default null, p_from_stock boolean default false, p_charge numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.warranty_claims; old public.serial_numbers; nu public.serial_numbers; d public.serial_details; v_pid uuid; v_note text := nullif(trim(p_note), '');
begin
  select * into c from public.warranty_claims where id = p_claim for update;
  if not found or not public.has_role(c.business_id, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_date is null or p_date > current_date + 1 then raise exception 'The date cannot be in the future'; end if;
  if p_action <> 'note' and p_date < c.received_on then raise exception 'The date cannot be before the claim was opened'; end if;

  if p_action = 'send' then
    if c.status <> 'received' then raise exception 'Only a claim that is with you can be sent to the supplier'; end if;
    perform 1 from public.shops where id = p_shop and business_id = c.business_id;
    if not found then raise exception 'Choose the supplier'; end if;
    update public.warranty_claims set status = 'at_supplier', shop_id = p_shop, sent_on = p_date where id = p_claim;
    insert into public.warranty_claim_events (claim_id, business_id, action, happened_on, note, created_by)
    values (p_claim, c.business_id, 'sent', p_date, coalesce(v_note, 'Sent to ' || (select shop_name from public.shops where id = p_shop)), auth.uid());

  elsif p_action = 'back' then
    if c.status not in ('received','at_supplier') then raise exception 'This claim is already %', replace(c.status, '_', ' '); end if;
    if p_outcome is null or p_outcome not in ('repaired','replaced','rejected') then raise exception 'Choose what happened'; end if;
    if p_charge is not null and p_charge < 0 then raise exception 'The charge cannot be below 0'; end if;
    if p_outcome = 'replaced' then
      v_pid := coalesce(c.product_id, public._product_by_name(c.business_id, c.product_name));
      if c.serial_id is not null then
        if coalesce(trim(p_new_serial), '') = '' then raise exception 'Scan the S/N of the new unit'; end if;
        perform pg_advisory_xact_lock(hashtext('serials:' || c.business_id::text));
        select * into old from public.serial_numbers where id = c.serial_id for update;
        select * into nu from public.serial_numbers
         where business_id = c.business_id and product_id = old.product_id and upper(serial) = upper(trim(p_new_serial)) for update;
        if found then
          if nu.id = old.id then raise exception 'That is the same unit. Scan the S/N of the new one.'; end if;
          select * into d from public.serial_details where id = nu.id;
          if d.state not in ('in_stock','unknown') then raise exception 'Serial % is %', nu.serial, d.state; end if;
        else
          insert into public.serial_numbers (business_id, product_id, serial, created_by)
          values (c.business_id, old.product_id, trim(p_new_serial), auth.uid()) returning * into nu;
        end if;
        -- The new unit takes the old unit's place on the sale, so its warranty ends on the same day.
        update public.serial_numbers set invoice_id = null, order_id = null, faulty = true, replaced_by = nu.id where id = old.id;
        update public.serial_numbers set invoice_id = old.invoice_id, order_id = old.order_id,
               warranty_months = coalesce(old.warranty_months, (select warranty_months from public.products where id = old.product_id))
         where id = nu.id;
        update public.warranty_claims set replacement_serial_id = nu.id where id = p_claim;
      end if;
      if p_from_stock then
        if v_pid is null then raise exception 'The product is not in your product list, so stock cannot be taken'; end if;
        insert into public.stock_adjustments (business_id, product_id, quantity_change, reason, note, adjusted_on, created_by)
        values (c.business_id, v_pid, -1, 'warranty', 'Replacement for ' || c.claim_number, p_date, auth.uid());
      end if;
    end if;
    update public.warranty_claims set status = 'ready', outcome = p_outcome, back_on = p_date, charge = p_charge,
           replaced_from_stock = (p_outcome = 'replaced' and p_from_stock) where id = p_claim;
    insert into public.warranty_claim_events (claim_id, business_id, action, happened_on, note, created_by)
    values (p_claim, c.business_id, p_outcome, p_date,
            concat_ws(' · ', case when nu.id is not null then 'New S/N ' || nu.serial end,
                      case when p_outcome = 'replaced' and p_from_stock then 'From your stock' end, v_note), auth.uid());

  elsif p_action = 'close' then
    if c.status <> 'ready' then raise exception 'Only a claim that is ready can be handed over'; end if;
    update public.warranty_claims set status = 'closed', closed_on = p_date where id = p_claim;
    insert into public.warranty_claim_events (claim_id, business_id, action, happened_on, note, created_by)
    values (p_claim, c.business_id, 'handed_over', p_date, v_note, auth.uid());

  elsif p_action = 'note' then
    if v_note is null then raise exception 'Write the note'; end if;
    insert into public.warranty_claim_events (claim_id, business_id, action, happened_on, note, created_by)
    values (p_claim, c.business_id, 'note', p_date, v_note, auth.uid());

  elsif p_action = 'delete' then
    if not public.has_role(c.business_id, array['owner','admin']) then raise exception 'Only an owner or admin can do this'; end if;
    if c.status <> 'received' then raise exception 'Only a claim that is still with you can be deleted'; end if;
    delete from public.warranty_claims where id = p_claim;

  else
    raise exception 'Invalid action';
  end if;
  perform public._log(c.business_id, p_action, 'warranty_claim', p_claim);
end $$;

-- ---------- Clear data: claims can be cleared too -------------------------
create or replace function public._clear_sections() returns table (section text, tbl text, filter text)
language sql immutable as $$
  values
    ('purchases', 'payments', 'business_id = $1'),
    ('purchases', 'purchases', 'business_id = $1'),
    ('suppliers', 'shops', 'business_id = $1'),
    ('quotations', 'quotations', 'business_id = $1'),
    ('invoices', 'invoices', 'business_id = $1'),
    ('customers', 'customers', 'business_id = $1'),
    ('orders', 'online_orders', 'business_id = $1'),
    ('stock', 'stock_adjustments', 'business_id = $1'),
    ('products', 'products', 'business_id = $1'),
    ('expenses', 'expenses', 'business_id = $1'),
    ('alerts', 'notifications', 'business_id = $1'),
    ('design', 'business_branding', 'business_id = $1'),
    ('claims', 'warranty_claims', 'business_id = $1');
$$;

-- ---------- Security ----------------------------------------------------
alter table public.sales_returns enable row level security;
alter table public.sales_return_items enable row level security;
alter table public.warranty_claims enable row level security;
alter table public.warranty_claim_events enable row level security;
create policy sales_returns_select on public.sales_returns for select using (public.is_member(business_id));
create policy sales_return_items_select on public.sales_return_items for select
  using (exists (select 1 from public.sales_returns r where r.id = return_id and public.is_member(r.business_id)));
create policy warranty_claims_select on public.warranty_claims for select using (public.is_member(business_id));
create policy warranty_claim_events_select on public.warranty_claim_events for select using (public.is_member(business_id));
revoke all on public.sales_returns, public.sales_return_items, public.warranty_claims, public.warranty_claim_events, public.serial_details from anon, authenticated;
grant select on public.sales_returns, public.sales_return_items, public.warranty_claims, public.warranty_claim_events, public.serial_details to authenticated;

revoke all on function public._next_number(text, text, uuid, text), public.create_sales_return(uuid, date, text, jsonb, numeric, text, uuid),
  public.void_sales_return(uuid, text), public.open_warranty_claim(uuid, uuid, text, text, uuid, text, text, text, date, uuid),
  public.update_warranty_claim(uuid, text, date, text, uuid, text, text, boolean, numeric) from public, anon, authenticated;
grant execute on function public.create_sales_return(uuid, date, text, jsonb, numeric, text, uuid), public.void_sales_return(uuid, text),
  public.open_warranty_claim(uuid, uuid, text, text, uuid, text, text, text, date, uuid),
  public.update_warranty_claim(uuid, text, date, text, uuid, text, text, boolean, numeric) to authenticated;

commit;
