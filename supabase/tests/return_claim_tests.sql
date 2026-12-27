-- Tests for migration 013. Run after serial_tests.sql, which left this in business D (biz2):
-- invoice 'si' (sent, 2 x Hik Camera at 12000, serials SN1 and SN2, nothing paid), draft 'si2' with SN3, supplier 'Cam Supplier'.
reset role;
create function t.stock_of(name text) returns numeric language sql security definer as $$
  select in_stock from public.product_stock where business_id = t.id('biz2') and product_name = name $$;
create function t.inv_row(k text) returns public.invoices language sql security definer as $$ select * from public.invoices where id = t.id(k) $$;
create function t.claim(k text) returns public.warranty_claims language sql security definer as $$ select * from public.warranty_claims where id = t.id(k) $$;
grant execute on function t.stock_of(text), t.inv_row(text), t.claim(text) to authenticated;
set role authenticated;
select t.be('d');

-- ===== Returns =====
select public.record_invoice_payment(t.id('si'), 10000, 'cash', date '2026-01-10');
create temp table st as select t.stock_of('Hik Camera') as before;
insert into t.ids select 'ret1', public.create_sales_return(t.id('si'), current_date, 'Wrong model', '[{"line_no":1,"quantity":1,"restock":true,"serials":["sn1"]}]', 0, null);
select t.ok((select return_number = 'RET-0001' and value_amount = 12000 and credit_amount = 12000 and refund_amount = 0 from public.sales_returns where id = t.id('ret1')),
  'a return on credit is taken off what the customer owes');
select t.ok((t.inv_row('si')).paid_amount = 22000 and (t.inv_row('si')).status = 'sent', 'the invoice balance goes down by the return');
select t.ok(t.stock_of('Hik Camera') = (select before from st) + 1, 'a good item goes back into stock');
select t.ok((t.serial('SN1')).state = 'in_stock' and (t.serial('SN1')).return_number = 'RET-0001' and (t.serial('SN1')).sold_on is null, 'the returned unit is in stock and no longer under the customer''s warranty');
select t.fails($$select public.create_sales_return(t.id('si'), current_date, null, '[{"line_no":1,"quantity":2,"restock":true}]', 0, null)$$, 'cannot return more than is left on the line');
select t.fails($$select public.create_sales_return(t.id('si'), current_date, null, '[{"line_no":1,"quantity":1,"restock":true,"serials":["SN1"]}]', 0, null)$$, 'a serial already returned is not on the invoice any more');
select t.fails($$select public.create_sales_return(t.id('si'), current_date, null, '[{"line_no":1,"quantity":1,"restock":false}]', 10001, 'cash')$$, 'refund cannot be more than what is left after the credit');
select t.fails($$select public.create_sales_return(t.id('si'), current_date, null, '[{"line_no":1,"quantity":1,"restock":false}]', 100, null)$$, 'a refund needs a method');
insert into t.ids select 'ret2', public.create_sales_return(t.id('si'), current_date, 'Not working', '[{"line_no":1,"quantity":1,"restock":false,"serials":["SN2"]}]', 10000, 'cash');
select t.ok((select return_number = 'RET-0002' and credit_amount = 2000 and refund_amount = 10000 from public.sales_returns where id = t.id('ret2')), 'what is not owed is refunded');
select t.ok((t.inv_row('si')).status = 'paid' and (t.inv_row('si')).paid_amount = 24000, 'credit closes the invoice');
select t.ok(t.stock_of('Hik Camera') = (select before from st) + 1, 'a faulty item does not go back into stock');
select t.ok((t.serial('SN2')).state = 'faulty', 'a unit returned faulty is marked faulty');
select t.ok(public.check_serials(t.id('biz2'), 'sale', null, '[{"product_name":"Hik Camera","serials":["SN2"]}]') ->> 0 like '%Marked faulty%', 'check warns about a faulty unit');
select t.fails($$select public.assign_serials(t.id('biz2'), 'invoice', t.id('si2'), '[{"product_name":"Hik Camera","serials":["SN3","SN2"]}]')$$, 'a faulty unit cannot be sold');
select t.fails($$select public.reverse_invoice_payment((select id from public.invoice_payments where return_id = t.id('ret2')), 'x')$$, 'return credit is not reversed on its own');
select t.ok((select sum(amount) from public.invoice_payments where invoice_id = t.id('si') and status = 'active' and payment_method <> 'return_credit') = 10000, 'money received stays what was really paid');

-- Void
select t.fails($$select public.void_sales_return(t.id('ret2'), '')$$, 'voiding needs a reason');
select public.void_sales_return(t.id('ret2'), 'Entered by mistake');
select t.ok((t.serial('SN2')).state = 'sold' and (t.inv_row('si')).status = 'sent' and (t.inv_row('si')).paid_amount = 22000, 'void: the unit is sold again and the credit is taken back');
select t.fails($$select public.void_sales_return(t.id('ret2'), 'again')$$, 'a void return cannot be voided again');
select public.assign_serials(t.id('biz2'), 'invoice', t.id('si2'), '[{"product_name":"Hik Camera","serials":["SN3","SN1"]}]');
select t.fails($$select public.void_sales_return(t.id('ret1'), 'x')$$, 'cannot void when the returned unit was sold again');
select public.assign_serials(t.id('biz2'), 'invoice', t.id('si2'), '[{"product_name":"Hik Camera","serials":["SN3"]}]');
select t.ok((t.serial('SN1')).state = 'in_stock', 'a returned unit taken off a draft stays (it is not deleted)');

-- ===== Warranty claims =====
select public.set_invoice_status(t.id('si2'), 'sent');
insert into t.ids select 'clm1', public.open_warranty_claim(t.id('biz2'), (t.serial('SN3')).id, null, null, null, null, null, 'No picture', current_date);
select t.ok((t.claim('clm1')).claim_number = 'CLM-0001' and (t.claim('clm1')).in_warranty and (t.claim('clm1')).customer_name = 'Saman' and (t.claim('clm1')).product_name = 'Hik Camera',
  'a claim from a serial knows the product, customer and warranty');
select t.ok((t.serial('SN3')).open_claim_number = 'CLM-0001', 'the unit shows its open claim');
select t.fails($$select public.open_warranty_claim(t.id('biz2'), (t.serial('SN3')).id, null, null, null, null, null, 'Again', current_date)$$, 'one open claim per unit');
select t.fails($$select public.update_warranty_claim(t.id('clm1'), 'close', current_date)$$, 'cannot hand over before it is ready');
select t.fails($$select public.update_warranty_claim(t.id('clm1'), 'send', current_date)$$, 'sending needs a supplier');
select public.update_warranty_claim(t.id('clm1'), 'send', current_date, null, (select id from public.shops where shop_name = 'Cam Supplier'));
select t.ok((t.claim('clm1')).status = 'at_supplier', 'sent to the supplier');
select t.fails($$select public.update_warranty_claim(t.id('clm1'), 'back', current_date, null, null, 'replaced', 'SN3')$$, 'the same unit is not a replacement');
select t.fails($$select public.update_warranty_claim(t.id('clm1'), 'back', current_date, null, null, 'replaced', 'SN2')$$, 'a sold unit is not a replacement');
create temp table w as select (t.serial('SN3')).warranty_until as until;
select public.update_warranty_claim(t.id('clm1'), 'back', current_date, 'Supplier swap', null, 'replaced', 'SN3-NEW');
select t.ok((t.serial('SN3')).state = 'faulty' and (t.serial('SN3')).replaced_by_serial = 'SN3-NEW', 'the old unit is faulty and points to the new one');
select t.ok((t.serial('SN3-NEW')).state = 'sold' and (t.serial('SN3-NEW')).warranty_until = (select until from w) and (t.serial('SN3-NEW')).replaces_serial = 'SN3',
  'the new unit takes the rest of the old warranty');
select public.update_warranty_claim(t.id('clm1'), 'close', current_date, 'Given to Saman');
select t.ok((t.claim('clm1')).status = 'closed' and (select count(*) from public.warranty_claim_events where claim_id = t.id('clm1')) = 4, 'closed, with the whole history');
select t.ok((t.serial('SN3')).open_claim_id is null, 'no open claim after it is closed');

-- A unit with no S/N in the app, replaced from stock
create temp table cs as select t.stock_of('Cable') as before;
insert into t.ids select 'clm2', public.open_warranty_claim(t.id('biz2'), null, ' Cable ', 'OLD-77', null, 'Walk in', '0770000000', 'Broken plug', current_date);
select t.ok((t.claim('clm2')).claim_number = 'CLM-0002' and not (t.claim('clm2')).in_warranty and (t.claim('clm2')).serial_text = 'OLD-77', 'a claim without a known unit');
select public.update_warranty_claim(t.id('clm2'), 'back', current_date, null, null, 'replaced', null, true);
select t.ok(t.stock_of('Cable') = (select before from cs) - 1, 'a replacement from stock takes one from stock');
select t.fails($$select public.update_warranty_claim(t.id('clm2'), 'back', current_date, null, null, 'repaired')$$, 'a ready claim cannot come back again');
select t.fails($$select public.open_warranty_claim(t.id('biz2'), null, 'Cable', null, null, null, null, 'x', current_date)$$, 'a claim needs a customer');
insert into t.ids select 'clm3', public.open_warranty_claim(t.id('biz2'), null, 'Cable', null, null, 'Nimal', null, 'Loose', current_date);
select public.update_warranty_claim(t.id('clm3'), 'note', current_date, 'Called the customer');
select public.update_warranty_claim(t.id('clm3'), 'delete', current_date);
select t.ok((t.claim('clm3')).id is null, 'a claim opened by mistake can be deleted');
select t.fails($$select public.delete_serial((t.serial('SN3')).id)$$, 'a unit on a claim cannot be deleted');

-- ===== Rights =====
select t.be('b');
select t.ok((select count(*) from public.warranty_claims) = 0 and (select count(*) from public.sales_returns where business_id = t.id('biz2')) = 0, 'another business sees no claims or returns');
select t.fails($$select public.create_sales_return(t.id('si'), current_date, null, '[{"line_no":1,"quantity":1,"restock":true}]', 0, null)$$, 'another business cannot make a return');
select t.fails($$select public.update_warranty_claim(t.id('clm2'), 'close', current_date)$$, 'another business cannot change a claim');
select t.fails($$select public.void_sales_return(t.id('ret1'), 'x')$$, 'another business cannot void');
reset role;
