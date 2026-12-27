-- Tests for migration 012. Run after purchase_due_tests.sql. Uses business D (biz2), whose data was not cleared.
-- D = owner of biz2. B = staff of business A (not a member of biz2).
reset role;
create function t.serial(s text) returns public.serial_details language sql security definer as $$
  select * from public.serial_details where business_id = t.id('biz2') and serial = s $$;
grant execute on function t.serial(text) to authenticated;
set role authenticated;
select t.be('d');

-- ===== Barcodes =====
insert into public.products(business_id, product_name, warranty_months, track_serials) values (t.id('biz2'), 'Hik Camera', 24, true), (t.id('biz2'), 'Cable', null, false);
insert into t.ids select 'cam', id from public.products where product_name = 'Hik Camera';
update public.products set barcode = '6901234567890' where id = t.id('cam');
select t.fails($$update public.products set barcode = '6901234567890' where product_name = 'Cable'$$, 'one barcode for one product');
select t.fails($$update public.products set barcode = ' 123' where product_name = 'Cable'$$, 'barcode with spaces rejected');
select t.ok(public.set_product_barcodes(t.id('biz2'), '[{"product_name":" cable ","barcode":"4800001"},{"product_name":"Cable","barcode":"4800002"},{"product_name":"Hik Camera","barcode":"999"},{"product_name":"Nothing","barcode":"777"}]') = 3, 'barcodes saved, by product name');
select t.ok((select barcode = '4800001' and alt_barcodes = '{4800002}' from public.products where product_name = 'Cable')
  and (select barcode = '6901234567890' and alt_barcodes = '{999}' from public.products where product_name = 'Hik Camera'), 'a product with a barcode keeps it and gets the new one as another barcode');
update public.products set alt_barcodes = array[' 111 ', '111', '', '6901234567890', '222'] where id = t.id('cam');
select t.ok((select alt_barcodes = '{111,222}' from public.products where id = t.id('cam')), 'other barcodes are tidied: trimmed, no blanks, no repeats, not the main one');
select t.fails($$update public.products set alt_barcodes = '{111}' where product_name = 'Cable'$$, 'another barcode cannot be on two products');
select t.fails($$update public.products set barcode = '222' where product_name = 'Cable'$$, 'a main barcode cannot be another product''s other barcode');
select t.ok(public.set_product_barcodes(t.id('biz2'), '[{"product_name":"Cable","barcode":"111"}]') = 0, 'a barcode already on a product is not saved again');

-- ===== Receive on a purchase =====
insert into public.shops(business_id, shop_name) select t.id('biz2'), 'Cam Supplier';
insert into t.ids select 'sp', public.create_purchase(t.id('biz2'), (select id from public.shops where shop_name = 'Cam Supplier'), 'PUR-0001', current_date, null, null, '[{"product_name":"Hik Camera","quantity":3,"unit_price":9000}]');
select t.ok(public.assign_serials(t.id('biz2'), 'purchase', t.id('sp'), '[{"product_name":"hik camera","serials":["SN1","SN2","SN3"]}]') = 3, 'three serials received');
select t.ok((t.serial('SN1')).state = 'in_stock' and (t.serial('SN1')).purchase_number = 'PUR-0001' and (t.serial('SN1')).shop_name = 'Cam Supplier', 'a received unit is in stock, with its supplier');
select t.ok(public.check_serials(t.id('biz2'), 'purchase', null, '[{"product_name":"Hik Camera","serials":["sn1","SN9","SN9"]}]')
  = '[{"serial":"sn1","reason":"Already received on PUR-0001","product_name":"Hik Camera"},{"serial":"SN9","reason":"Scanned twice","product_name":"Hik Camera"}]'::jsonb, 'check finds a serial received before and one scanned twice');

-- ===== Sell on an invoice =====
insert into public.customers(business_id, customer_name, phone) select t.id('biz2'), 'Saman', '0771234567';
insert into t.ids select 'sc', id from public.customers where customer_name = 'Saman';
insert into t.ids select 'si', public.save_invoice(null, t.id('biz2'), t.id('sc'), date '2026-01-10', date '2026-01-20', 0, null, null, '[{"product_name":"Hik Camera","quantity":2,"unit_price":12000}]');
select public.assign_serials(t.id('biz2'), 'invoice', t.id('si'), '[{"product_name":"Hik Camera","serials":["SN1","SN2"]}]');
select t.ok((t.serial('SN1')).state = 'reserved', 'on a draft invoice the unit is reserved');
select public.set_invoice_status(t.id('si'), 'sent');
select t.ok((select state = 'sold' and customer_name = 'Saman' and customer_phone = '0771234567' and sold_on = date '2026-01-10' and warranty = 24 and warranty_until = date '2028-01-10'
  from public.serial_details where serial = 'SN1'), 'sold: customer, sale date and warranty end are known');
select t.fails($$select public.assign_serials(t.id('biz2'), 'invoice', t.id('si'), '[]')$$, 'serials of a sent invoice cannot be changed');
update public.products set warranty_months = 6 where id = t.id('cam');
select t.ok((t.serial('SN1')).warranty_until = date '2028-01-10', 'changing the product later keeps the warranty of units already sold');

-- ===== Same serial twice =====
insert into t.ids select 'si2', public.save_invoice(null, t.id('biz2'), t.id('sc'), current_date, current_date, 0, null, null, '[{"product_name":"Hik Camera","quantity":1,"unit_price":12000}]');
select t.ok(public.check_serials(t.id('biz2'), 'sale', t.id('si2'), '[{"product_name":"Hik Camera","serials":["sn2","SN3"]}]') ->> 0 like '%Already on INV-%(Saman)%', 'check warns about a serial already sold, letter case ignored');
select t.fails($$select public.assign_serials(t.id('biz2'), 'invoice', t.id('si2'), '[{"product_name":"Hik Camera","serials":["SN2"]}]')$$, 'a sold serial cannot be sold again');
select public.assign_serials(t.id('biz2'), 'invoice', t.id('si2'), '[{"product_name":"Hik Camera","serials":["SN3","NEW1"]}]');
select t.ok((t.serial('NEW1')).state = 'reserved' and (t.serial('NEW1')).purchase_id is null, 'a serial never received can still be sold');
select public.assign_serials(t.id('biz2'), 'invoice', t.id('si2'), '[{"product_name":"Hik Camera","serials":["SN3"]}]');
select t.ok((t.serial('NEW1')).id is null, 'removing it from the draft removes a unit that was only on that draft');
select t.ok(public.check_serials(t.id('biz2'), 'sale', t.id('si2'), '[{"product_name":"Hik Camera","serials":["SN3"]}]') = '[]', 'the draft''s own serials are not a problem');

-- ===== Cancelling frees the serial =====
insert into t.ids select 'si3', public.save_invoice(null, t.id('biz2'), t.id('sc'), current_date, current_date, 0, null, null, '[{"product_name":"Hik Camera","quantity":1,"unit_price":12000}]');
select public.assign_serials(t.id('biz2'), 'invoice', t.id('si3'), '[{"product_name":"Hik Camera","serials":["SN4"]}]');
select public.set_invoice_status(t.id('si3'), 'sent');
select public.set_invoice_status(t.id('si3'), 'cancelled');
select t.ok((t.serial('SN4')).state = 'unknown', 'cancelled sale: no longer sold');
insert into t.ids select 'so', public.save_online_order(null, t.id('biz2'), 'Daraz', 'platform', 'D-1', current_date, null, null, null, null, null, 0, null, null, '[{"product_name":"Hik Camera","quantity":1,"unit_price":11000}]');
select public.assign_serials(t.id('biz2'), 'order', t.id('so'), '[{"product_name":"Hik Camera","serials":["SN4"]}]');
select t.ok((t.serial('SN4')).state = 'sold' and (t.serial('SN4')).order_number = 'D-1', 'a freed serial can go on an order');
select public.set_online_order_status(t.id('so'), 'shipped');
select public.set_online_order_status(t.id('so'), 'returned');
select t.ok((t.serial('SN4')).state = 'unknown' and (t.serial('SN4')).sold_on is null, 'a returned order frees the serial');

-- ===== Deleting and rights =====
select t.fails($$select public.delete_serial((t.serial('SN1')).id)$$, 'a sold serial cannot be deleted');
select public.delete_serial((t.serial('SN4')).id);
select t.ok((t.serial('SN4')).id is null, 'an unsold serial can be deleted');
select t.fails($$insert into public.serial_numbers(business_id, product_id, serial) values (t.id('biz2'), t.id('cam'), 'X')$$, 'direct insert denied');
select t.be('b');
select t.ok((select count(*) from public.serial_details where business_id = t.id('biz2')) = 0, 'another business sees no serials');
select t.fails($$select public.assign_serials(t.id('biz2'), 'purchase', t.id('sp'), '[]')$$, 'another business cannot assign');
select t.fails($$select public.check_serials(t.id('biz2'), 'sale', null, '[]')$$, 'another business cannot check');
select t.fails($$select public.set_product_barcodes(t.id('biz2'), '[]')$$, 'another business cannot set barcodes');
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.fails($$select * from public.serial_details$$, 'anonymous cannot read serials');
reset role;
