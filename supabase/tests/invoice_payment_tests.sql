-- Tests for migration 008.
-- Order: invoice_tests.sql, then 008_invoice_payments.sql, then this file. (This also tests upgrading existing invoices.)
-- A = owner, B = staff, C = viewer, D = owner of another business.
reset role;
create function t.due(k text) returns numeric language sql security definer as $$ select total_amount - paid_amount from public.invoices where id = t.id(k) $$;
create function t.pay(k text, amt numeric, ref uuid default null, due date default null) returns uuid language sql as $$
  select public.record_invoice_payment(t.id(k), amt, 'cash', current_date, null, due, ref) $$;
grant execute on function t.due(text), t.pay(text, numeric, uuid, date) to authenticated;
set role authenticated;

select t.be('a');
select t.ok((select status = 'paid' and paid_amount = total_amount from public.invoices where id = t.id('i5')), 'upgrade: a paid invoice stays paid');
select t.ok((select amount = 700 and paid_on = date '2026-03-05' from public.invoice_payments where invoice_id = t.id('i5')), 'upgrade: it gets one payment with the old date');

-- ===== Part payments (staff) =====
select t.be('b');
insert into t.ids select 'j1', t.inv('[{"product_name":"Camera","quantity":1,"unit_price":10000},{"product_name":"Installation charge","quantity":1,"unit_price":2500}]');
select t.fails($$select t.pay('j1', 0)$$, 'zero payment rejected');
select t.fails($$select t.pay('j1', -5)$$, 'negative payment rejected');
select t.fails($$select t.pay('j1', 12500.01)$$, 'more than the total rejected');
select t.fails($$select public.record_invoice_payment(t.id('j1'), 5, 'cash', current_date + 5)$$, 'future date rejected');
select t.fails($$select public.record_invoice_payment(t.id('j1'), 5, 'magic', current_date)$$, 'unknown method rejected');
insert into t.ids select 'ip1', t.pay('j1', 4000, '33333333-3333-3333-3333-333333333333', current_date + 30);
select t.ok((select status = 'sent' and paid_amount = 4000 and due_date = current_date + 30 and paid_on is null from public.invoices where id = t.id('j1')), 'part payment makes the draft final, and sets the new due date');
select t.ok(t.due('j1') = 8500, 'the rest is still owed');
select t.ok(t.pay('j1', 4000, '33333333-3333-3333-3333-333333333333') = t.id('ip1') and t.due('j1') = 8500, 'the same request twice is saved once');
select t.fails($$select t.pay('j1', 1, '33333333-3333-3333-3333-333333333333')$$, 'the same request with another amount is refused');
select t.fails($$select t.inv('[{"product_name":"x","quantity":1,"unit_price":1}]', 0, null, t.id('j1'))$$, 'invoice with a payment cannot be edited');
select t.fails($$select t.pay('j1', 8500.01)$$, 'more than the balance rejected');
insert into t.ids select 'ip2', t.pay('j1', 8500);
select t.ok((select status = 'paid' and paid_amount = 12500 and paid_on = current_date from public.invoices where id = t.id('j1')), 'paying the rest makes it paid');
select t.fails($$select t.pay('j1', 1)$$, 'paid invoice takes no more money');

-- ===== Reversing =====
select t.fails($$select public.reverse_invoice_payment(t.id('ip2'), 'x')$$, 'staff cannot reverse');
select t.be('a');
select t.fails($$select public.reverse_invoice_payment(t.id('ip2'), '  ')$$, 'a reason is needed');
select public.reverse_invoice_payment(t.id('ip2'), 'Cheque returned');
select t.ok((select status = 'sent' and paid_on is null from public.invoices where id = t.id('j1')) and t.due('j1') = 8500, 'reversing makes the money owed again');
select t.fails($$select public.reverse_invoice_payment(t.id('ip2'), 'again')$$, 'cannot reverse twice');
select t.ok((select count(*) from public.invoice_payments where invoice_id = t.id('j1')) = 2, 'a reversed payment stays in the history');
select t.fails($$select public.set_invoice_status(t.id('j1'), 'cancelled')$$, 'invoice with money received cannot be cancelled');
select public.reverse_invoice_payment(t.id('ip1'), 'Wrong invoice');
select public.set_invoice_status(t.id('j1'), 'cancelled');
select t.fails($$select t.pay('j1', 1)$$, 'cancelled invoice takes no money');

-- ===== Credit =====
select t.be('b');
insert into t.ids select 'j2', t.inv('[{"product_name":"Camera","quantity":1,"unit_price":100}]');
select public.set_invoice_status(t.id('j2'), 'sent', date '2026-04-30');
select t.ok((select status = 'sent' and due_date = date '2026-04-30' and paid_amount = 0 from public.invoices where id = t.id('j2')), 'credit: nothing paid, new due date');
select public.set_invoice_status(t.id('j2'), 'sent', date '2026-05-30');
select t.ok((select due_date = date '2026-05-30' from public.invoices where id = t.id('j2')), 'the due date can be moved later');
select t.fails($$select public.set_invoice_status(t.id('j2'), 'sent', date '2026-01-01')$$, 'due date before the invoice date rejected');
select t.fails($$select public.set_invoice_status(t.id('j2'), 'paid')$$, 'paid only through a payment');
insert into t.ids select 'j3', t.inv('[{"product_name":"Gift","quantity":1,"unit_price":100}]', 100);
select public.set_invoice_status(t.id('j3'), 'sent');
select t.ok((select status = 'paid' from public.invoices where id = t.id('j3')), 'an invoice of 0 needs no payment');

select t.fails($$update public.invoices set paid_amount = 5$$, 'direct change of the paid amount denied');
select t.fails($$insert into public.invoice_payments(business_id, invoice_id, amount, payment_method, paid_on) values (t.id('biz'), t.id('j2'), 5, 'cash', current_date)$$, 'direct insert of a payment denied');
select t.fails($$select public._refresh_invoice(t.id('j2'))$$, 'internal function is not callable');

-- ===== Other people =====
select t.be('c');
select t.ok((select count(*) from public.invoice_payments) = 3, 'viewer can read payments');
select t.fails($$select t.pay('j2', 5)$$, 'viewer cannot record a payment');
select t.be('d');
select t.ok((select count(*) from public.invoice_payments) = 0, 'D sees no payments of business A');
select t.fails($$select t.pay('j2', 5)$$, 'D cannot record a payment for business A');
select t.fails($$select public.reverse_invoice_payment((select v from t.ids where k = 'ip1'), 'x')$$, 'D cannot reverse a payment of business A');
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.fails($$select * from public.invoice_payments$$, 'anonymous cannot read payments');
reset role;
