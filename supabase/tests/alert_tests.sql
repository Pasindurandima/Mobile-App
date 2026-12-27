-- Tests for migration 015 (more alerts). Run after partner_logo_tests.sql. Uses business D (biz2, owner d),
-- which already has invoices and claims from earlier tests: the checks look only at this file's data.
reset role;
create function t.alerts(kind text) returns bigint language sql security definer as $$
  select count(*) from public.notifications where business_id = t.id('biz2') and notification_type = kind
     and user_id = '00000000-0000-0000-0000-00000000000d'
     and (message like '%AL-%' or message like 'Alert %' or message like 'CLM-09%')  -- only this file's data $$;
create function t.unread(kind text) returns bigint language sql security definer as $$
  select count(*) from public.notifications where business_id = t.id('biz2') and notification_type = kind and not is_read
     and user_id = '00000000-0000-0000-0000-00000000000d'
     and (message like '%AL-%' or message like 'Alert %' or message like 'CLM-09%')  -- only this file's data $$;
create function t.msg(kind text) returns text language sql security definer as $$
  select message from public.notifications where business_id = t.id('biz2') and notification_type = kind
     and user_id = '00000000-0000-0000-0000-00000000000d'
     and (message like '%AL-%' or message like 'Alert %' or message like 'CLM-09%')  -- only this file's data order by created_at desc limit 1 $$;

-- Data, written directly (the save functions are tested elsewhere).
insert into public.customers (business_id, customer_name, phone) select t.id('biz2'), 'Alert Nimal', '0711111111';
insert into t.ids select 'acust', id from public.customers where customer_name = 'Alert Nimal';
with x as (insert into public.invoices (business_id, customer_id, invoice_number, invoice_date, due_date, subtotal, total_amount, status)
  values (t.id('biz2'), t.id('acust'), 'AL-1', public.business_today(t.id('biz2')) - 5, public.business_today(t.id('biz2')) + 2, 14000, 14000, 'sent') returning id) insert into t.ids select 'ainv1', id from x;
with x as (insert into public.invoices (business_id, customer_id, invoice_number, invoice_date, due_date, subtotal, total_amount, status)
  values (t.id('biz2'), t.id('acust'), 'AL-2', public.business_today(t.id('biz2')) - 30, public.business_today(t.id('biz2')) - 4, 5000, 5000, 'sent') returning id) insert into t.ids select 'ainv2', id from x;
insert into public.invoices (business_id, customer_id, invoice_number, invoice_date, due_date, subtotal, total_amount, status)
  values (t.id('biz2'), t.id('acust'), 'AL-3', public.business_today(t.id('biz2')), public.business_today(t.id('biz2')) + 20, 900, 900, 'sent');
insert into public.invoices (business_id, customer_id, invoice_number, invoice_date, due_date, subtotal, total_amount, status)
  values (t.id('biz2'), t.id('acust'), 'AL-4', public.business_today(t.id('biz2')) - 9, public.business_today(t.id('biz2')) - 2, 700, 700, 'draft');
with x as (insert into public.products (business_id, product_name, unit, reorder_level)
  values (t.id('biz2'), 'Alert Cable', 'm', 5) returning id) insert into t.ids select 'aprod', id from x;
insert into public.products (business_id, product_name, reorder_level, is_active) values (t.id('biz2'), 'Alert Old', 5, false);
with x as (insert into public.warranty_claims (business_id, claim_number, product_name, customer_name, customer_phone, problem, received_on, in_warranty, status, outcome)
  values (t.id('biz2'), 'CLM-0901', 'EZVIZ C6N', 'Alert Nimal', '0711111111', 'No picture', public.business_today(t.id('biz2')) - 6, true, 'ready', 'repaired') returning id) insert into t.ids select 'aclaim', id from x;
insert into public.warranty_claims (business_id, claim_number, product_name, customer_name, problem, received_on, in_warranty, status)
  values (t.id('biz2'), 'CLM-0902', 'DVR', 'Alert Kamal', 'Fan noise', public.business_today(t.id('biz2')) - 2, true, 'at_supplier');
with x as (insert into public.online_orders (business_id, channel, payment_type, order_number, order_date, status, total_amount)
  values (t.id('biz2'), 'Daraz', 'platform', 'AL-ORD-1', public.business_today(t.id('biz2')) - 3, 'pending', 2500) returning id) insert into t.ids select 'aord1', id from x;
with x as (insert into public.online_orders (business_id, channel, payment_type, order_number, order_date, status, total_amount)
  values (t.id('biz2'), 'WhatsApp', 'cod', 'AL-ORD-2', public.business_today(t.id('biz2')) - 12, 'delivered', 18500) returning id) insert into t.ids select 'aord2', id from x;
insert into public.online_orders (business_id, channel, payment_type, order_number, order_date, status, total_amount)
  values (t.id('biz2'), 'Facebook', 'prepaid', 'AL-ORD-3', public.business_today(t.id('biz2')) - 12, 'delivered', 1000);

set role authenticated;
select t.be('d');
select t.ok(public.generate_due_notifications(t.id('biz2')) >= 6, 'alerts made for invoices, claim, stock and orders');
select t.ok(t.alerts('invoice_due') = 1 and t.msg('invoice_due') = 'Alert Nimal - AL-1: LKR 14,000.00 due in 2 days', 'invoice due soon, with the currency and days');
select t.ok(t.alerts('invoice_overdue') = 1 and t.msg('invoice_overdue') = 'Alert Nimal - AL-2: LKR 5,000.00 overdue by 4 days', 'overdue invoice');
select t.ok((select count(*) from public.notifications where business_id = t.id('biz2') and (message like '%AL-3%' or message like '%AL-4%')) = 0, 'not for a far due date or a draft');
select t.ok(t.alerts('claim_ready') = 1 and t.msg('claim_ready') = 'CLM-0901 (EZVIZ C6N) is back. Call Alert Nimal on 0711111111.', 'claim ready: call the customer');
select t.ok((select count(*) from public.notifications where message like '%CLM-0902%') = 0, 'no alert for a claim still at the supplier');
select t.ok((select count(*) from public.notifications where business_id = t.id('biz2') and notification_type = 'low_stock' and message like 'Alert Cable: none left (reorder at 5).') = 1, 'low stock with the reorder level');
select t.ok((select count(*) from public.notifications where message like 'Alert Old%') = 0, 'no low stock alert for a hidden product');
select t.ok(t.alerts('order_unsent') = 1 and t.msg('order_unsent') like 'Daraz order AL-ORD-1 was placed 3 days ago%', 'order not sent');
select t.ok(t.alerts('order_unpaid') = 1 and t.msg('order_unpaid') = 'WhatsApp order AL-ORD-2: LKR 18,500.00 not received yet, 12 days after the order.', 'COD money not received');
select t.ok((select title from public.notifications where notification_type = 'order_unpaid' and business_id = t.id('biz2') limit 1) = 'COD money not received', 'COD title');
select t.ok((select count(*) from public.notifications where message like '%AL-ORD-3%') = 0, 'no alert for a prepaid order');

-- Running again does not repeat them.
select t.ok(public.generate_due_notifications(t.id('biz2')) = 0, 'no duplicates on the next visit');

-- Solved problems drop out of the unread count; open ones stay.
reset role;
update public.invoices set paid_amount = 14000, status = 'paid', paid_on = public.business_today(t.id('biz2')) where id = t.id('ainv1');
update public.warranty_claims set status = 'closed', closed_on = public.business_today(t.id('biz2')) where id = t.id('aclaim');
update public.online_orders set status = 'shipped' where id = t.id('aord1');
update public.online_orders set payout_amount = 18000, payout_on = public.business_today(t.id('biz2')) where id = t.id('aord2');
set role authenticated;
select t.be('d');
select public.generate_due_notifications(t.id('biz2'));
select t.ok(t.unread('invoice_due') = 0 and t.unread('claim_ready') = 0 and t.unread('order_unsent') = 0 and t.unread('order_unpaid') = 0, 'paid, closed, sent and received alerts are marked read');
select t.ok(t.unread('invoice_overdue') = 1 and t.unread('low_stock') = 1, 'the open ones stay unread');

-- Low stock comes back after 7 days if the product is still low.
reset role;
update public.notifications set created_at = now() - interval '8 days' where notification_type = 'low_stock' and business_id = t.id('biz2');
set role authenticated;
select t.be('d');
select public.generate_due_notifications(t.id('biz2'));
select t.ok(t.alerts('low_stock') = 2, 'low stock reminded again after a week');

-- Only members who can act get or make them.
select t.be('c');
select t.ok(public.generate_due_notifications(t.id('biz2')) = 0, 'someone outside the business makes none');
select t.ok((select count(*) from public.notifications where business_id = t.id('biz2')) = 0, 'and sees none of them');
reset role;
