create schema t; grant usage on schema t to authenticated;
create function t.ok(c boolean, msg text) returns void language plpgsql as $$ begin
  if c is not true then raise exception 'ASSERT FAILED: %', msg; end if; raise notice 'PASS: %', msg; end $$;
create function t.fails(q text, msg text) returns void language plpgsql as $$ begin
  begin execute q; exception when others then raise notice 'PASS (rejected: %): %', sqlerrm, msg; return; end;
  raise exception 'ASSERT FAILED (should have been rejected): %', msg; end $$;
grant execute on function t.ok, t.fails to authenticated;

insert into auth.users(id,email,raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.com','{"full_name":"Owner A"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.com','{"full_name":"Staff B"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.com','{"full_name":"Viewer C"}'),
 ('00000000-0000-0000-0000-00000000000d','d@x.com','{"full_name":"Other D"}');
create table t.ids(k text primary key, v uuid);
grant all on t.ids to authenticated;

-- ===== Owner A =====
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
insert into t.ids select 'biz', public.create_business('Alpha Electronics','LKR','077','Colombo');
insert into t.ids select 'invB', public.create_invitation((select v from t.ids where k='biz'),'b@x.com','staff');
insert into t.ids select 'invC', public.create_invitation((select v from t.ids where k='biz'),'c@x.com','viewer');
select t.fails($$select public.create_invitation((select v from t.ids where k='biz'),'z@x.com','owner')$$,'cannot invite owner role');
insert into public.shops(business_id,shop_name,phone) select v,'Kandy Wholesale','071' from t.ids where k='biz';
insert into public.shops(business_id,shop_name) select v,'Second Shop' from t.ids where k='biz';
insert into public.customers(business_id,customer_name,phone) select v,'ABC Computer Shop','0771234567' from t.ids where k='biz';
insert into t.ids select 'shop', id from public.shops where shop_name='Kandy Wholesale';
insert into t.ids select 'shop2', id from public.shops where shop_name='Second Shop';
insert into t.ids select 'cust', id from public.customers limit 1;

-- ===== Staff B accepts =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
select public.respond_invitation((select v from t.ids where k='invB'),true);
select t.fails($$select public.respond_invitation((select v from t.ids where k='invC'),true)$$,'B cannot accept invitation addressed to C');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
select public.respond_invitation((select v from t.ids where k='invC'),true);

-- ===== Staff B purchases =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
insert into t.ids select 'p1', public.create_purchase((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),'INV1',current_date-10,current_date-2,null,
  '[{"product_name":"Keyboard","quantity":5,"unit_price":1000},{"product_name":"Mouse","quantity":10,"unit_price":500}]');
insert into t.ids select 'p2', public.create_purchase((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),'INV2',current_date-5,current_date+2,null,
  '[{"product_name":"Monitor","quantity":0.5,"unit_price":10000}]');
insert into t.ids select 'p3', public.create_purchase((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),'INV3',current_date-1,null,null,
  '[{"product_name":"HDMI Cable","quantity":3,"unit_price":1000}]');
select t.ok((select total_amount from public.purchases where id=(select v from t.ids where k='p1'))=10000,'purchase total computed = 10000');
select t.fails($$select public.create_purchase((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),'inv1',current_date,null,null,'[{"product_name":"x","quantity":1,"unit_price":1}]')$$,'duplicate invoice (case-insensitive) rejected');
select t.fails($$select public.create_purchase((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),'EMPTY',current_date,null,null,'[]')$$,'purchase without items rejected');
select t.fails($$select public.create_purchase((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),'NEG',current_date,null,null,'[{"product_name":"x","quantity":-1,"unit_price":5}]')$$,'negative quantity rejected');

-- FIFO payment of 12,000 => INV1 10,000 + INV2 2,000 (INV2 total 5,000)
insert into t.ids select 'pay1', public.record_payment((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),12000,'cash',now(),'R1',null,'auto');
select t.ok((select outstanding from public.purchase_balances where purchase_id=(select v from t.ids where k='p1'))=0,'FIFO: INV1 fully settled');
select t.ok((select outstanding from public.purchase_balances where purchase_id=(select v from t.ids where k='p2'))=3000,'FIFO: INV2 outstanding 3000 (partial settlement)');
select t.ok((select outstanding from public.shop_balances where shop_id=(select v from t.ids where k='shop'))=6000,'shop outstanding 6000');

-- manual allocation to INV3 (3000 total): pay 2000
insert into t.ids select 'pay2', public.record_payment((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),2000,'bank_transfer',now(),'R2',null,'manual',
  jsonb_build_array(jsonb_build_object('purchase_id',(select v from t.ids where k='p3'),'amount',2000)));
select t.ok((select outstanding from public.purchase_balances where purchase_id=(select v from t.ids where k='p3'))=1000,'manual: INV3 outstanding 1000');
select t.fails($$select public.record_payment((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),500,'cash',now(),null,null,'manual',
  jsonb_build_array(jsonb_build_object('purchase_id',(select v from t.ids where k='p3'),'amount',1500)))$$,'manual allocation above outstanding rejected');
select t.fails($$select public.record_payment((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),500,'cash',now(),null,null,'manual',
  jsonb_build_array(jsonb_build_object('purchase_id',(select v from t.ids where k='p3'),'amount',800)))$$,'manual allocation above payment amount rejected');
select t.fails($$select public.record_payment((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),0,'cash',now(),null,null,'none')$$,'zero payment rejected');
select t.fails($$select public.record_payment((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),100,'cash',now(),null,null,'manual',
  jsonb_build_array(jsonb_build_object('purchase_id',(select v from t.ids where k='p3'),'amount',100),jsonb_build_object('purchase_id',(select v from t.ids where k='p3'),'amount',950)))$$,'duplicate manual rows cannot exceed outstanding');

-- overpay: 20000 auto => settles 3000 + 1000, 16000 unallocated credit
insert into t.ids select 'pay3', public.record_payment((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),20000,'cash',now(),'R3',null,'auto');
select t.ok((select outstanding from public.shop_balances where shop_id=(select v from t.ids where k='shop'))=0,'all invoices settled after FIFO');
select t.ok((select unallocated_credit from public.shop_balances where shop_id=(select v from t.ids where k='shop'))=16000,'unallocated credit = 16000');

-- staff cannot reverse; owner can
select t.fails($$select public.reverse_payment((select v from t.ids where k='pay3'),'mistake')$$,'staff cannot reverse payment');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
select public.reverse_payment((select v from t.ids where k='pay3'),'entered twice');
select t.ok((select outstanding from public.shop_balances where shop_id=(select v from t.ids where k='shop'))=4000,'after reversal outstanding = 4000 again');
select t.fails($$select public.reverse_payment((select v from t.ids where k='pay3'),'again')$$,'cannot reverse twice');
select t.fails($$select public.delete_purchase((select v from t.ids where k='p1'))$$,'cannot delete purchase with allocations');
select t.fails($$insert into public.payment_allocations(payment_id,purchase_id,allocated_amount,allocation_type) values ((select v from t.ids where k='pay2'),(select v from t.ids where k='p3'),500,'manual')$$,'direct insert into allocations denied');
select t.fails($$update public.purchases set total_amount=1$$,'direct update on purchases denied');
-- later allocation of remaining credit of pay2? (pay2 fully used) -> allocate pay1 none left
select t.fails($$select public.allocate_payment((select v from t.ids where k='pay3'),'auto')$$,'cannot allocate a reversed payment');

-- ===== Viewer C =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
select t.ok((select count(*) from public.purchases)=3,'viewer can read purchases');
select t.fails($$insert into public.shops(business_id,shop_name) values ((select v from t.ids where k='biz'),'Hack')$$,'viewer cannot add shop');
select t.fails($$select public.record_payment((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),10,'cash',now(),null,null,'auto')$$,'viewer cannot record payment');
select t.fails($$select public.create_invitation((select v from t.ids where k='biz'),'q@x.com','viewer')$$,'viewer cannot invite');

-- ===== Other business D =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
insert into t.ids select 'biz2', public.create_business('Delta Traders','LKR',null,null);
select t.ok((select count(*) from public.shops)=0,'D sees none of business A shops');
select t.ok((select count(*) from public.purchases)=0,'D sees none of business A purchases');
select t.ok((select count(*) from public.business_members)=1,'D sees only own membership');
select t.fails($$select public.create_purchase((select v from t.ids where k='biz'),(select v from t.ids where k='shop'),'X',current_date,null,null,'[{"product_name":"x","quantity":1,"unit_price":1}]')$$,'D cannot create purchase in A');
insert into public.shops(business_id,shop_name) select v,'D Shop' from t.ids where k='biz2';
select t.fails($$select public.create_purchase((select v from t.ids where k='biz2'),(select v from t.ids where k='shop'),'X',current_date,null,null,'[{"product_name":"x","quantity":1,"unit_price":1}]')$$,'D cannot use shop of another business');
select t.fails($$insert into public.shops(business_id,shop_name) values ((select v from t.ids where k='biz'),'Evil')$$,'D cannot insert shop into A');

-- ===== Quotations (Owner A) =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
insert into t.ids select 'q1', public.save_quotation(null,(select v from t.ids where k='biz'),(select v from t.ids where k='cust'),current_date,current_date+7,2500,'Valid 7 days',null,
 '[{"product_name":"Keyboard","quantity":5,"unit_price":3000},{"product_name":"Mouse","quantity":5,"unit_price":1500},{"product_name":"Monitor","quantity":2,"unit_price":30000},{"product_name":"HDMI Cable","quantity":5,"unit_price":1000}]');
select t.ok((select subtotal from public.quotations where id=(select v from t.ids where k='q1'))=87500 and (select total_amount from public.quotations where id=(select v from t.ids where k='q1'))=85000,'quotation example: subtotal 87,500, discount 2,500, total 85,000');
select t.ok((select quotation_number from public.quotations where id=(select v from t.ids where k='q1'))=('QT-'||extract(year from current_date)::int||'-001'),'quotation number QT-YYYY-001');
insert into t.ids select 'q2', public.save_quotation(null,(select v from t.ids where k='biz'),(select v from t.ids where k='cust'),current_date,current_date+7,0,null,null,'[{"product_name":"Cable","quantity":1,"unit_price":100,"discount_amount":10}]');
select t.ok((select quotation_number from public.quotations where id=(select v from t.ids where k='q2'))=('QT-'||extract(year from current_date)::int||'-002'),'quotation number increments to 002');
select t.ok((select total_amount from public.quotations where id=(select v from t.ids where k='q2'))=90,'item-level discount applied (90)');
select t.fails($$select public.save_quotation(null,(select v from t.ids where k='biz'),(select v from t.ids where k='cust'),current_date,current_date+7,0,null,null,'[]')$$,'quotation without items rejected');
select t.fails($$select public.save_quotation(null,(select v from t.ids where k='biz'),(select v from t.ids where k='cust'),current_date,current_date+7,500,null,null,'[{"product_name":"x","quantity":1,"unit_price":100}]')$$,'discount above subtotal rejected');
select t.fails($$select public.save_quotation(null,(select v from t.ids where k='biz'),(select v from t.ids where k='cust'),current_date,current_date-1,0,null,null,'[{"product_name":"x","quantity":1,"unit_price":100}]')$$,'valid_until before date rejected');
select public.save_quotation((select v from t.ids where k='q2'),(select v from t.ids where k='biz'),(select v from t.ids where k='cust'),current_date,current_date+7,0,null,null,'[{"product_name":"Cable","quantity":2,"unit_price":100}]');
select t.ok((select total_amount from public.quotations where id=(select v from t.ids where k='q2'))=200,'draft edit recalculates total');
select public.set_quotation_status((select v from t.ids where k='q2'),'sent');
select t.fails($$select public.save_quotation((select v from t.ids where k='q2'),(select v from t.ids where k='biz'),(select v from t.ids where k='cust'),current_date,current_date+7,0,null,null,'[{"product_name":"Cable","quantity":1,"unit_price":1}]')$$,'sent quotation cannot be edited');
select t.ok((select count(*) from public.purchase_balances)=3 and (select sum(outstanding) from public.shop_balances)=4000,'quotations do not affect supplier balances');

-- notifications
select t.ok(public.generate_due_notifications((select v from t.ids where k='biz'))>=0,'due notifications generated');
select t.ok(public.generate_due_notifications((select v from t.ids where k='biz'))=0,'notifications are not duplicated');
select t.ok((select count(*) from public.audit_logs)>5,'audit log records actions');
select t.ok(public.expire_quotations((select v from t.ids where k='biz'))=0,'nothing expired yet');

-- ===== Product catalog (needs migration 006) =====
-- Staff B
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
insert into public.products(business_id,product_name,unit,cost_price) select v,'Rice 5kg','bag',1500 from t.ids where k='biz';
select t.ok((select count(*) from public.products)=1,'staff can add a product');
select t.fails($$insert into public.products(business_id,product_name) select v,'RICE 5KG' from t.ids where k='biz'$$,'duplicate product name rejected, ignoring case');
select t.fails($$insert into public.products(business_id,product_name) select v,' Rice 5kg ' from t.ids where k='biz'$$,'product name with outer spaces rejected');
select t.fails($$insert into public.products(business_id,product_name) select v,'' from t.ids where k='biz'$$,'empty product name rejected');
select t.fails($$insert into public.products(business_id,product_name,cost_price) select v,'Zero',0 from t.ids where k='biz'$$,'zero cost price rejected');
select t.fails($$insert into public.products(business_id,product_name,selling_price) select v,'Minus',-1 from t.ids where k='biz'$$,'negative selling price rejected');
select t.fails($$delete from public.products$$,'products cannot be deleted');

select public.upsert_products((select v from t.ids where k='biz'),'[{"product_name":" rice 5KG ","unit_price":1600},{"product_name":"Dhal","unit_price":300},{"product_name":"dhal","unit_price":310}]','purchase');
select t.ok((select count(*) from public.products)=2,'a purchase adds only new names');
select t.ok((select product_name='Rice 5kg' and unit='bag' and cost_price=1600 and selling_price is null from public.products where lower(product_name)='rice 5kg'),'a purchase updates the cost price and keeps the rest');
select t.ok((select cost_price=310 from public.products where product_name='Dhal'),'same product twice in one purchase: the last price is kept');
select public.upsert_products((select v from t.ids where k='biz'),'[{"product_name":"Rice 5kg","unit_price":2000},{"product_name":"Soap","unit_price":150.5}]','quotation');
select t.ok((select cost_price=1600 and selling_price=2000 from public.products where product_name='Rice 5kg'),'a quotation fills an empty selling price');
select t.ok((select cost_price is null and selling_price=150.5 from public.products where product_name='Soap'),'a quotation adds a new product with a selling price only');
select public.upsert_products((select v from t.ids where k='biz'),'[{"product_name":"Rice 5kg","unit_price":1}]','quotation');
select t.ok((select selling_price=2000 from public.products where product_name='Rice 5kg'),'a quotation does not replace a selling price');
update public.products set is_active=false where product_name='Soap';
select public.upsert_products((select v from t.ids where k='biz'),'[{"product_name":"Soap","unit_price":100}]','purchase');
select t.ok((select not is_active and cost_price=100 from public.products where product_name='Soap'),'a deactivated product stays inactive');
select t.fails($$select public.upsert_products((select v from t.ids where k='biz'),'[]','other')$$,'unknown kind rejected');
select t.fails($$select public.upsert_products((select v from t.ids where k='biz'),'{}','purchase')$$,'items must be a list');
select t.ok((select sum(outstanding) from public.shop_balances)=4000
  and (select subtotal from public.quotations where id=(select v from t.ids where k='q1'))=87500,'old purchases and quotations are not changed');

-- Viewer C
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
select t.ok((select count(*) from public.products)=3,'viewer can read products');
select t.fails($$insert into public.products(business_id,product_name) select v,'Hack' from t.ids where k='biz'$$,'viewer cannot add a product');
select t.fails($$select public.upsert_products((select v from t.ids where k='biz'),'[]','purchase')$$,'viewer cannot call upsert_products');
update public.products set cost_price=1;
select t.ok((select count(*) from public.products where cost_price=1)=0,'viewer cannot edit products');

-- Owner D of another business
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
select t.ok((select count(*) from public.products)=0,'D sees no products of business A');
select t.fails($$insert into public.products(business_id,product_name) select v,'Evil' from t.ids where k='biz'$$,'D cannot add a product to business A');
select t.fails($$select public.upsert_products((select v from t.ids where k='biz'),'[{"product_name":"Evil","unit_price":1}]','purchase')$$,'D cannot call upsert_products for business A');
select public.upsert_products((select v from t.ids where k='biz2'),'[{"product_name":"Rice 5kg","unit_price":9}]','purchase');
select t.ok((select count(*) from public.products)=1,'the same name is allowed in another business');

-- Leave the session as it was before this section.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
select t.ok((select cost_price=1600 from public.products where product_name='Rice 5kg' and business_id=(select v from t.ids where k='biz')),'business A prices are untouched by business D');
