-- Tests for migration 007. Run before migration 008, and after branding_tests.sql (uses the users, businesses and helpers of the earlier files).
-- A = owner, B = staff, C = viewer, D = owner of another business.
reset role;
create function t.inv(p_items jsonb, p_discount numeric default 0, p_quotation uuid default null, p_id uuid default null) returns uuid language sql as $$
  select public.save_invoice(p_id, t.id('biz'), t.id('cust'), date '2026-03-01', date '2026-03-15', p_discount, 'Pay in 14 days', null, p_items, p_quotation) $$;
grant execute on function t.inv(jsonb, numeric, uuid, uuid) to authenticated;
set role authenticated;

-- ===== Staff B creates =====
select t.be('b');
insert into t.ids select 'i1', t.inv('[{"product_name":"Keyboard","quantity":2,"unit_price":3000},{"product_name":"Cable","quantity":1.5,"unit_price":0.15,"discount_amount":0.03}]', 500);
select t.ok((select invoice_number = 'INV-2026-001' and status = 'draft' and subtotal = 6000.20 and total_amount = 5500.20 from public.invoices where id = t.id('i1')), 'first number, and totals computed by the database');
select t.ok((select array_agg(product_name order by line_no) = array['Keyboard','Cable'] from public.invoice_items where invoice_id = t.id('i1')), 'items keep their order');
insert into t.ids select 'i2', t.inv('[{"product_name":"Mouse","quantity":1,"unit_price":100}]');
select t.ok((select invoice_number = 'INV-2026-002' from public.invoices where id = t.id('i2')), 'number increases');
select t.fails($$select t.inv('[]')$$, 'invoice without items rejected');
select t.fails($$select t.inv('[{"product_name":"x","quantity":1,"unit_price":100}]', 101)$$, 'discount above subtotal rejected');
select t.fails($$select t.inv('[{"product_name":"x","quantity":0,"unit_price":100}]')$$, 'zero quantity rejected');
select t.fails($$select public.save_invoice(null, t.id('biz'), t.id('cust'), date '2026-03-02', date '2026-03-01', 0, null, null, '[{"product_name":"x","quantity":1,"unit_price":1}]')$$, 'due date before invoice date rejected');
select t.fails($$update public.invoices set total_amount = 1$$, 'direct update denied');
select t.fails($$insert into public.invoice_items(invoice_id, line_no, product_name, quantity, unit_price) values (t.id('i1'), 9, 'x', 1, 1)$$, 'direct insert of items denied');

-- ===== Status steps =====
select t.inv('[{"product_name":"Mouse","quantity":3,"unit_price":100}]', 0, null, t.id('i2'));
select t.ok((select total_amount = 300 and invoice_number = 'INV-2026-002' from public.invoices where id = t.id('i2')), 'draft can be edited and keeps its number');
select public.set_invoice_status(t.id('i2'), 'sent');
select t.fails($$select t.inv('[{"product_name":"Mouse","quantity":1,"unit_price":1}]', 0, null, t.id('i2'))$$, 'sent invoice cannot be edited');
select t.fails($$select public.set_invoice_status(t.id('i2'), 'draft')$$, 'sent invoice cannot go back to draft');
select t.fails($$select public.set_invoice_status(t.id('i2'), 'cancelled')$$, 'staff cannot cancel');
select public.set_invoice_status(t.id('i2'), 'paid', date '2026-03-10');
select t.ok((select status = 'paid' and paid_on = date '2026-03-10' from public.invoices where id = t.id('i2')), 'staff can mark as paid, with a date');
select t.fails($$select public.set_invoice_status(t.id('i2'), 'sent')$$, 'staff cannot undo a payment');
select t.be('a');
select t.fails($$select public.set_invoice_status(t.id('i2'), 'cancelled')$$, 'paid invoice cannot be cancelled');
select t.fails($$select public.set_invoice_status(t.id('i2'), null)$$, 'empty status rejected');
select public.set_invoice_status(t.id('i2'), 'sent');
select t.ok((select status = 'sent' and paid_on is null from public.invoices where id = t.id('i2')), 'owner can undo a payment');
select t.fails($$select public.delete_invoice(t.id('i2'))$$, 'sent invoice cannot be deleted');
select public.set_invoice_status(t.id('i2'), 'cancelled');
select t.fails($$select public.set_invoice_status(t.id('i2'), 'paid')$$, 'cancelled invoice is final');
select t.be('b');
select t.fails($$select public.delete_invoice(t.id('i1'))$$, 'staff cannot delete');

-- ===== From a quotation (q1 is a draft, q2 was sent) =====
select t.fails($$select t.inv('[{"product_name":"x","quantity":1,"unit_price":1}]', 0, t.id('q1'))$$, 'draft quotation cannot be invoiced');
insert into t.ids select 'i3', t.inv('[{"product_name":"Cable","quantity":2,"unit_price":100}]', 0, t.id('q2'));
select t.ok((select status = 'accepted' from public.quotations where id = t.id('q2')), 'invoiced quotation becomes accepted');
select t.fails($$select t.inv('[{"product_name":"x","quantity":1,"unit_price":1}]', 0, t.id('q2'))$$, 'a quotation is invoiced only once');
select t.be('a');
select public.set_invoice_status(t.id('i3'), 'sent');
select public.set_invoice_status(t.id('i3'), 'cancelled');
insert into t.ids select 'i4', t.inv('[{"product_name":"Cable","quantity":2,"unit_price":100}]', 0, t.id('q2'));
select t.ok((select invoice_number = 'INV-2026-004' from public.invoices where id = t.id('i4')), 'after cancelling, the quotation can be invoiced again with a new number');
select t.ok((select sum(outstanding) from public.shop_balances where business_id = t.id('biz')) is not distinct from
            (select sum(total_purchased - total_allocated) from public.shop_balances where business_id = t.id('biz')), 'customer invoices do not change supplier balances');
select public.delete_invoice(t.id('i1'));
select t.ok((select count(*) from public.invoice_items where invoice_id = t.id('i1')) = 0, 'owner can delete a draft with its items');

-- ===== Other people =====
select t.be('c');
select t.ok((select count(*) from public.invoices) = 3 and (select count(*) from public.invoice_items) = 3, 'viewer can read invoices');
select t.fails($$select t.inv('[{"product_name":"x","quantity":1,"unit_price":1}]')$$, 'viewer cannot create');
select t.fails($$select public.set_invoice_status(t.id('i4'), 'sent')$$, 'viewer cannot change the status');

select t.be('d');
select t.ok((select count(*) from public.invoices) = 0 and (select count(*) from public.invoice_items) = 0, 'D sees no invoices of business A');
select t.fails($$select t.inv('[{"product_name":"x","quantity":1,"unit_price":1}]')$$, 'D cannot create for business A');
select t.fails($$select public.save_invoice(null, t.id('biz2'), t.id('cust'), current_date, current_date, 0, null, null, '[{"product_name":"x","quantity":1,"unit_price":1}]')$$, 'D cannot use a customer of business A');
select t.fails($$select public.save_invoice(t.id('i4'), t.id('biz2'), t.id('cust'), current_date, current_date, 0, null, null, '[{"product_name":"x","quantity":1,"unit_price":1}]')$$, 'D cannot edit an invoice of business A');
select t.fails($$select public.set_invoice_status(t.id('i4'), 'paid')$$, 'D cannot change the status');
select t.fails($$select public.delete_invoice(t.id('i4'))$$, 'D cannot delete');

reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.fails($$select * from public.invoices$$, 'anonymous cannot read invoices');
select t.fails($$select public.delete_invoice(gen_random_uuid())$$, 'anonymous cannot call invoice functions');
reset role;

-- Left for invoice_payment_tests.sql: a paid invoice from before migration 008.
set role authenticated; select t.be('a');
insert into t.ids select 'i5', t.inv('[{"product_name":"Old sale","quantity":1,"unit_price":700}]');
select public.set_invoice_status(t.id('i5'), 'paid', date '2026-03-05');
reset role;
