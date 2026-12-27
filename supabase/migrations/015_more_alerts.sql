-- 015: More alerts. Run in the Supabase SQL Editor after 014 (needs 009 orders and 013 warranty claims).
--
-- The Dashboard calls generate_due_notifications each time it opens. Until now it only made alerts for supplier
-- credit purchases. It now also makes them for:
--   invoice_due / invoice_overdue  customer invoices due in 3 days or less, or overdue
--   claim_ready                    a warranty claim is back from the supplier: call the customer
--   low_stock                      a product at or below its reorder level (again after 7 days if still low)
--   order_unsent                   an online order still not sent 2 days after it was placed
--   order_unpaid                   a sent or delivered order whose money has not arrived 10 days after it was placed
-- Amounts show the currency (LKR 14,000.00). An unread alert whose problem is gone (paid, sent, restocked,
-- claim closed) is marked read, so the bell only counts what still needs doing.
-- Purchase alerts keep their types: due_soon and overdue.

create index if not exists notifications_lookup on public.notifications (user_id, entity_id, notification_type);

-- "LKR 14,000.00"
create or replace function public._money(p_business uuid, p_amount numeric) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select currency_code from public.businesses where id = p_business), 'LKR') || ' ' || to_char(p_amount, 'FM999,999,999,990.00');
$$;

-- "due today", "due tomorrow", "due in 3 days", "due yesterday", "overdue by 4 days"
create or replace function public._due_words(p_due date, p_today date) returns text
language sql immutable as $$
  select case
    when p_due = p_today then 'due today'
    when p_due = p_today + 1 then 'due tomorrow'
    when p_due > p_today then 'due in ' || (p_due - p_today) || ' days'
    when p_due = p_today - 1 then 'due yesterday'
    else 'overdue by ' || (p_today - p_due) || ' days' end;
$$;

create or replace function public.generate_due_notifications(p_business uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  n int := 0;
  k int;
  today date := public.business_today(p_business);
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then return 0; end if;

  -- Who gets alerts: the people who can act on them.
  create temp table if not exists _alert_to (user_id uuid) on commit drop;
  truncate _alert_to;
  insert into _alert_to select m.user_id from public.business_members m
   where m.business_id = p_business and m.status = 'active' and m.role in ('owner','admin','staff');

  create temp table if not exists _alert_new (title text, message text, kind text, entity uuid, repeat_days int) on commit drop;
  truncate _alert_new;

  -- Supplier credit purchases (as before, now with the currency).
  insert into _alert_new
  select case when pb.due_date < today then 'Overdue payment' else 'Payment due soon' end,
         s.shop_name || ' - invoice ' || pb.invoice_number || ': ' || public._money(p_business, pb.outstanding) || ' to pay, ' || public._due_words(pb.due_date, today),
         case when pb.due_date < today then 'overdue' else 'due_soon' end, pb.purchase_id, null
    from public.purchase_balances pb join public.shops s on s.id = pb.shop_id
   where pb.business_id = p_business and pb.outstanding > 0 and pb.due_date is not null and pb.due_date <= today + 3;

  -- Customer invoices.
  insert into _alert_new
  select case when i.due_date < today then 'Customer payment overdue' else 'Customer payment due soon' end,
         c.customer_name || ' - ' || i.invoice_number || ': ' || public._money(p_business, i.total_amount - i.paid_amount) || ' ' || public._due_words(i.due_date, today),
         case when i.due_date < today then 'invoice_overdue' else 'invoice_due' end, i.id, null
    from public.invoices i join public.customers c on c.id = i.customer_id
   where i.business_id = p_business and i.status = 'sent' and i.total_amount > i.paid_amount and i.due_date <= today + 3;

  -- Warranty claims back from the supplier.
  insert into _alert_new
  select 'Claim ready - call the customer',
         w.claim_number || ' (' || w.product_name || ') is back. Call ' || w.customer_name || coalesce(' on ' || w.customer_phone, '') || '.',
         'claim_ready', w.id, null
    from public.warranty_claims w
   where w.business_id = p_business and w.status = 'ready';

  -- Low stock.
  insert into _alert_new
  select case when ps.in_stock <= 0 then 'Out of stock' else 'Low stock' end,
         ps.product_name || ': ' || case when ps.in_stock <= 0 then 'none left' else 'only ' || trim(to_char(ps.in_stock, 'FM999999990.999'), '.') || coalesce(' ' || ps.unit, '') || ' left' end
           || ' (reorder at ' || trim(to_char(ps.reorder_level, 'FM999999990.999'), '.') || ').',
         'low_stock', ps.product_id, 7
    from public.product_stock ps
   where ps.business_id = p_business and ps.is_active and ps.reorder_level is not null and ps.in_stock <= ps.reorder_level;

  -- Online orders.
  insert into _alert_new
  select 'Order not sent yet',
         o.channel || ' order ' || o.order_number || coalesce(' for ' || o.customer_name, '') || ' was placed ' || (today - o.order_date) || ' days ago and is still not sent.',
         'order_unsent', o.id, null
    from public.online_orders o
   where o.business_id = p_business and o.status = 'pending' and o.order_date <= today - 2;
  insert into _alert_new
  select case when o.payment_type = 'cod' then 'COD money not received' else 'Order money not received' end,
         o.channel || ' order ' || o.order_number || ': ' || public._money(p_business, o.total_amount) || ' not received yet, ' || (today - o.order_date) || ' days after the order.',
         'order_unpaid', o.id, null
    from public.online_orders o
   where o.business_id = p_business and o.status in ('shipped','delivered') and o.payment_type in ('cod','platform')
     and o.payout_on is null and o.order_date <= today - 10;

  -- One alert per person and thing. Low stock may come again after its repeat days.
  insert into public.notifications (user_id, business_id, title, message, notification_type, entity_id)
  select u.user_id, p_business, a.title, a.message, a.kind, a.entity
    from _alert_new a cross join _alert_to u
   where not exists (select 1 from public.notifications x
                      where x.user_id = u.user_id and x.entity_id = a.entity and x.notification_type = a.kind
                        and (a.repeat_days is null or x.created_at > now() - make_interval(days => a.repeat_days)));
  get diagnostics k = row_count;
  n := n + k;

  -- Unread alerts whose problem is gone (paid, sent, restocked, claim closed) are marked read.
  -- A "due soon" alert that has become "overdue" is replaced by the new one in the same way.
  update public.notifications x set is_read = true
   where x.business_id = p_business and not x.is_read
     and x.notification_type in ('due_soon','overdue','invoice_due','invoice_overdue','claim_ready','low_stock','order_unsent','order_unpaid')
     and not exists (select 1 from _alert_new a where a.entity = x.entity_id and a.kind = x.notification_type);

  return n;
end $$;

revoke all on function public._money(uuid, numeric), public._due_words(date, date) from public, anon, authenticated;
revoke all on function public.generate_due_notifications(uuid) from public, anon;
grant execute on function public.generate_due_notifications(uuid) to authenticated;
