-- Tests for migration 011. Run after clear_data_tests.sql (business D still has its own purchase data).
reset role; set role authenticated;
select t.be('d');
insert into public.shops(business_id, shop_name) select t.id('biz2'), 'Due Shop';
insert into t.ids select 'dp', public.create_purchase(t.id('biz2'), (select id from public.shops where shop_name = 'Due Shop'), 'DUE1', date '2026-03-01', null, null, '[{"product_name":"x","quantity":1,"unit_price":10}]');
select public.set_purchase_due_date(t.id('dp'), date '2026-03-31');
select t.ok((select due_date = date '2026-03-31' from public.purchases where id = t.id('dp')), 'owner sets a due date');
select t.ok((select due_date = date '2026-03-31' from public.purchase_balances where purchase_id = t.id('dp')), 'the calendar sees it');
select public.set_purchase_due_date(t.id('dp'), null);
select t.ok((select due_date is null from public.purchases where id = t.id('dp')), 'the due date can be removed');
select t.fails($$select public.set_purchase_due_date(t.id('dp'), date '2026-02-28')$$, 'before the purchase date rejected');
select t.be('a');
select t.fails($$select public.set_purchase_due_date(t.id('dp'), date '2026-03-31')$$, 'another business cannot change it');
select t.be('c');
select t.fails($$select public.set_purchase_due_date(t.id('dp'), date '2026-03-31')$$, 'a viewer of another business cannot change it');
select t.fails($$update public.purchases set due_date = null where id = t.id('dp')$$, 'direct update denied');
reset role;
