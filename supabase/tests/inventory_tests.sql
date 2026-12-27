-- Tests for migration 009. Run after invoice_payment_tests.sql.
-- A = owner, B = staff, C = viewer, D = owner of another business.
reset role;
create function t.stock(name text) returns numeric language sql security definer as $$
  select in_stock from public.product_stock where business_id = t.id('biz') and lower(product_name) = lower(name) $$;
create function t.order(p_items jsonb, p_number text default 'D1', p_id uuid default null) returns uuid language sql as $$
  select public.save_online_order(p_id, t.id('biz'), 'Daraz', 'platform', p_number, current_date, 'Online buyer', null, null, null, null, 0, 900, null, p_items) $$;
grant execute on function t.stock(text), t.order(jsonb, text, uuid) to authenticated;
set role authenticated;

select t.be('b');
insert into public.products(business_id, product_name, cost_price) select t.id('biz'), 'CCTV Camera', 8000;
insert into t.ids select 'pc', id from public.products where product_name = 'CCTV Camera';
select t.ok(t.stock('cctv camera') = 0, 'a new product has no stock');

-- ===== In and out =====
select public.create_purchase(t.id('biz'), t.id('shop'), 'STK1', current_date, null, null, '[{"product_name":" cctv CAMERA ","quantity":10,"unit_price":8000},{"product_name":"Installation charge","quantity":1,"unit_price":500}]');
select t.ok(t.stock('CCTV Camera') = 10, 'a purchase adds stock, whatever the letter case');
insert into t.ids select 'sj', t.inv('[{"product_name":"CCTV camera","quantity":3,"unit_price":12000},{"product_name":"Installation charge","quantity":1,"unit_price":2500}]');
select t.ok(t.stock('CCTV Camera') = 10, 'a draft invoice does not take stock');
select public.set_invoice_status(t.id('sj'), 'sent');
select t.ok(t.stock('CCTV Camera') = 7, 'an invoice given to the customer takes stock');
select t.ok(not exists (select 1 from public.product_stock where lower(product_name) = 'installation charge'), 'charges are not stock items');

insert into t.ids select 'o1', t.order('[{"product_name":"CCTV Camera","quantity":2,"unit_price":11000}]');
select t.ok(t.stock('CCTV Camera') = 5 and (select total_amount = 22000 and status = 'pending' from public.online_orders where id = t.id('o1')), 'a pending online order already takes stock');
select t.fails($$select t.order('[{"product_name":"x","quantity":1,"unit_price":1}]', ' d1 ')$$, 'same order number twice rejected');
select t.fails($$select t.order('[]', 'D2')$$, 'order without items rejected');
select t.order('[{"product_name":"CCTV Camera","quantity":1,"unit_price":11000}]', 'D1', t.id('o1'));
select t.ok(t.stock('CCTV Camera') = 6, 'editing a pending order changes the stock');
select public.set_online_order_status(t.id('o1'), 'shipped');
select t.fails($$select t.order('[{"product_name":"CCTV Camera","quantity":5,"unit_price":1}]', 'D1', t.id('o1'))$$, 'shipped order cannot be edited');
select t.fails($$select public.set_online_order_status(t.id('o1'), 'pending')$$, 'cannot go back to pending');
select public.set_online_order_status(t.id('o1'), 'returned');
select t.ok(t.stock('CCTV Camera') = 7, 'a returned order puts the items back');
select t.fails($$select public.set_online_order_status(t.id('o1'), 'delivered')$$, 'returned is final');
insert into t.ids select 'o2', t.order('[{"product_name":"CCTV Camera","quantity":1,"unit_price":11000}]', 'D2');
select public.set_online_order_status(t.id('o2'), 'cancelled');
select t.ok(t.stock('CCTV Camera') = 7, 'a cancelled order puts the items back');

-- ===== Courier: cash on delivery, paid first =====
insert into t.ids select 'c1', public.save_online_order(null, t.id('biz'), 'Facebook', 'cod', '', current_date, 'Saman', '0771234567', 'Kandy', 'Domex', null, 350, null, null,
  '[{"product_name":"CCTV Camera","quantity":1,"unit_price":11000},{"product_name":"Transport charge","quantity":1,"unit_price":1}]');
select t.ok((select order_number = 'ORD-' || extract(year from current_date)::int || '-001' and payment_type = 'cod' and total_amount = 11351 and delivery_charge = 350 and courier = 'Domex'
  from public.online_orders where id = t.id('c1')), 'empty number gets ORD-YYYY-001, and the delivery charge is in the total');
select t.ok(t.stock('CCTV Camera') = 6, 'a courier order takes stock too');
insert into t.ids select 'c2', public.save_online_order(null, t.id('biz'), 'WhatsApp', 'prepaid', null, current_date, 'Kumari', null, null, null, null, 0, null, null, '[{"product_name":"CCTV Camera","quantity":1,"unit_price":11000}]');
select t.ok((select order_number from public.online_orders where id = t.id('c2')) = 'ORD-' || extract(year from current_date)::int || '-002', 'the next number follows');
select t.fails($$select public.save_online_order(null, t.id('biz'), 'X', 'barter', null, current_date, null, null, null, null, null, 0, null, null, '[{"product_name":"x","quantity":1,"unit_price":1}]')$$, 'unknown payment type rejected');
select t.fails($$select public.save_online_order(null, t.id('biz'), 'X', 'cod', null, current_date, null, null, null, null, null, -5, null, null, '[{"product_name":"x","quantity":1,"unit_price":1}]')$$, 'negative delivery charge rejected');
select public.set_online_order_status(t.id('c1'), 'shipped', 'Pronto', 'PR123');
select t.ok((select status = 'shipped' and courier = 'Pronto' and tracking_number = 'PR123' from public.online_orders where id = t.id('c1')), 'shipping can add the courier and tracking number');
select public.set_online_order_status(t.id('c1'), null, null, 'PR999');
select t.ok((select status = 'shipped' and courier = 'Pronto' and tracking_number = 'PR999' from public.online_orders where id = t.id('c1')), 'the tracking number can be changed later');
select public.set_online_order_status(t.id('c2'), 'cancelled');
select t.ok(t.stock('CCTV Camera') = 6, 'cancelled courier order puts the item back');

-- ===== Payout =====
insert into t.ids select 'o3', t.order('[{"product_name":"CCTV Camera","quantity":1,"unit_price":11000}]', 'D3');
select public.set_online_order_payout(t.id('o3'), 9500.555, current_date);
select t.ok((select payout_amount = 9500.56 and payout_on = current_date from public.online_orders where id = t.id('o3')), 'payout recorded');
select t.fails($$select public.set_online_order_payout(t.id('o3'), null, null)$$, 'staff cannot undo a payout');
select t.fails($$select public.set_online_order_payout(t.id('o3'), -1, current_date)$$, 'negative payout rejected');

-- ===== Adjustments =====
select t.ok(public.adjust_stock(t.id('pc'), 'count', 3, 'count', 'Shelf count', current_date) = 3 and t.stock('CCTV Camera') = 3, 'a count sets the stock');
select t.ok((select quantity_change = -2 and reason = 'count' from public.stock_adjustments order by created_at desc limit 1), 'the count is saved as the difference');
select t.ok(public.adjust_stock(t.id('pc'), 'count', 3, 'count', null, current_date) = 3 and (select count(*) from public.stock_adjustments) = 1, 'counting the same number saves nothing');
select public.adjust_stock(t.id('pc'), 'change', -1, 'damaged', 'Broken lens', current_date);
select t.ok(t.stock('CCTV Camera') = 2, 'damaged items are taken away');
select t.fails($$select public.adjust_stock(t.id('pc'), 'count', -1, 'count', null, current_date)$$, 'negative count rejected');
select t.fails($$select public.adjust_stock(t.id('pc'), 'change', 0.0001, 'other', null, current_date)$$, 'more than 3 decimals rejected');
select t.fails($$select public.adjust_stock(t.id('pc'), 'change', 1, 'magic', null, current_date)$$, 'unknown reason rejected');
select t.fails($$select public.adjust_stock(t.id('pc'), 'change', 1, 'other', null, current_date + 5)$$, 'future date rejected');
select t.ok((select bought = 10 and sold = 3 and sent_online = 2 and adjusted = -3 and in_stock = 2 from public.product_stock where product_id = t.id('pc')), 'the summary adds up');
select t.ok((select count(*) from public.stock_movements where product_id = t.id('pc')) = 6, 'history: purchase, invoice, two live orders, two adjustments');
update public.products set reorder_level = 5 where id = t.id('pc');
select t.ok((select reorder_level = 5 from public.product_stock where product_id = t.id('pc')), 'staff can set the low stock level');

select t.fails($$insert into public.stock_adjustments(business_id, product_id, quantity_change, reason, adjusted_on) values (t.id('biz'), t.id('pc'), 5, 'other', current_date)$$, 'direct insert of an adjustment denied');
select t.fails($$update public.online_orders set status = 'delivered'$$, 'direct update of an order denied');
select t.fails($$select public.delete_online_order(t.id('o3'))$$, 'staff cannot delete');

-- ===== Other people =====
select t.be('c');
select t.ok(t.stock('CCTV Camera') = 2 and (select count(*) from public.online_orders) = 5, 'viewer can see stock and orders');
select t.fails($$select public.adjust_stock(t.id('pc'), 'change', 1, 'other', null, current_date)$$, 'viewer cannot change stock');
select t.fails($$select t.order('[{"product_name":"x","quantity":1,"unit_price":1}]', 'V1')$$, 'viewer cannot add an order');
select t.be('d');
select t.ok((select count(*) from public.product_stock where business_id = t.id('biz')) = 0 and (select count(*) from public.stock_movements) = 0
  and (select count(*) from public.online_orders) = 0 and (select count(*) from public.stock_adjustments) = 0, 'D sees no stock or orders of business A');
select t.fails($$select public.adjust_stock(t.id('pc'), 'change', 100, 'other', null, current_date)$$, 'D cannot change stock of business A');
select t.fails($$select public.set_online_order_status(t.id('o3'), 'shipped')$$, 'D cannot change an order of business A');
select t.be('a');
select public.delete_online_order(t.id('o3'));
select t.ok(t.stock('CCTV Camera') = 3, 'deleting a pending order puts the items back');
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.fails($$select * from public.product_stock$$, 'anonymous cannot read stock');
reset role;
