-- Tests for migrations 002-004. Run after schema_tests.sql (uses its users, businesses and helpers).
-- A = owner, B = staff, C = viewer, D = owner of another business.
reset role;
create function t.id(key text) returns uuid language sql security definer as $$ select v from t.ids where k = key $$;
create function t.be(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000' || u, false) $$;
grant execute on function t.id(text), t.be(text) to authenticated;
grant usage on schema t to anon; grant execute on function t.ok, t.fails to anon;
set role authenticated;

-- ===== Expenses =====
select t.be('b');
select t.ok((select count(*) from public.expense_categories where business_id = t.id('biz')) = 10, '10 default categories');
insert into t.ids select 'cat', id from public.expense_categories where name = 'Electricity' and business_id = t.id('biz');
insert into t.ids select 'e1', public.save_expense(null, t.id('biz'), t.id('cat'), 4500.75, public.business_today(t.id('biz')), 'CEB bill', 'cash', null, null, '11111111-1111-1111-1111-111111111111');
select t.ok(public.save_expense(null, t.id('biz'), t.id('cat'), 4500.75, public.business_today(t.id('biz')), 'CEB bill', 'cash', null, null, '11111111-1111-1111-1111-111111111111') = t.id('e1'), 'repeated save returns the first expense');
select t.ok((select count(*) from public.expenses) = 1, 'repeated save does not create a second expense');
select t.ok((select month_total = 4500.75 and today_total = 4500.75 and year_total = 4500.75 from public.expense_summary(t.id('biz'))), 'expense summary totals');
select t.ok((select sum(outstanding) from public.shop_balances where business_id = t.id('biz')) = 4000, 'expenses do not change supplier balances');
select t.fails($$select public.save_expense(null, t.id('biz'), t.id('cat'), -5, current_date - 1, 'x', 'cash', null, null)$$, 'negative expense rejected');
select t.fails($$select public.save_expense(null, t.id('biz'), t.id('cat'), 1.005, current_date - 1, 'x', 'cash', null, null)$$, '3 decimals rejected');
select t.fails($$select public.save_expense(null, t.id('biz'), t.id('cat'), 5, current_date + 5, 'x', 'cash', null, null)$$, 'future expense rejected');
select t.fails($$select public.save_expense(null, t.id('biz'), t.id('cat'), 5, current_date - 1, '  ', 'cash', null, null)$$, 'empty description rejected');
select t.fails($$select public.save_expense(null, t.id('biz'), t.id('cat'), 5, current_date - 1, 'x', 'cheque', null, null)$$, 'unknown payment method rejected');
select public.save_expense(t.id('e1'), t.id('biz'), t.id('cat'), 5000, public.business_today(t.id('biz')), 'CEB bill Dec', 'card', 'R9', null);
select t.ok((select amount = 5000 and payment_method = 'card' from public.expenses where id = t.id('e1')), 'staff can edit an expense');
select t.fails($$select public.void_expense(t.id('e1'), 'mistake')$$, 'staff cannot void');
select t.fails($$update public.expenses set amount = 1$$, 'direct update on expenses denied');
select t.fails($$delete from public.expenses$$, 'direct delete on expenses denied');
select t.fails($$insert into public.expense_categories(business_id, name) values (t.id('biz'), 'Hack')$$, 'direct insert into categories denied');
select t.ok(public.save_expense_category(t.id('biz'), ' electricity ') = t.id('cat'), 'category names are unique, ignoring case');

select t.be('a');
select t.ok((select details->'old'->>'amount' = '4500.75' and details->'new'->>'amount' = '5000' from public.audit_logs where action = 'update' and entity_type = 'expense'), 'edit keeps old and new values in the audit log');

select t.be('c');
select t.ok((select count(*) from public.expenses) = 1, 'viewer can read expenses');
select t.fails($$select public.save_expense(null, t.id('biz'), t.id('cat'), 5, current_date - 1, 'x', 'cash', null, null)$$, 'viewer cannot add an expense');

select t.be('d');
select t.ok((select count(*) from public.expenses) = 0, 'D sees no expenses of business A');
select t.ok((select count(*) from public.expense_categories) = 10, 'D sees only own categories');
select t.fails($$select public.save_expense(null, t.id('biz2'), t.id('cat'), 5, current_date - 1, 'x', 'cash', null, null)$$, 'D cannot use a category of business A');
select t.fails($$select public.save_expense(t.id('e1'), t.id('biz2'), (select id from public.expense_categories limit 1), 5, current_date - 1, 'x', 'cash', null, null)$$, 'D cannot edit an expense of business A through own business');
select t.ok((select year_total from public.expense_summary(t.id('biz'))) = 0, 'D gets no expense totals of business A');

-- ===== Duplicate payments =====
select t.be('b');
insert into t.ids select 'dup', public.record_payment(t.id('biz'), t.id('shop'), 100, 'cash', now(), null, null, 'auto', '[]', '22222222-2222-2222-2222-222222222222');
select t.ok(public.record_payment(t.id('biz'), t.id('shop'), 100, 'cash', now(), null, null, 'auto', '[]', '22222222-2222-2222-2222-222222222222') = t.id('dup'), 'repeated payment returns the first one');
select t.ok((select count(*) from public.payments where client_ref is not null) = 1, 'repeated payment is recorded once');
select t.ok((select outstanding from public.shop_balances where shop_id = t.id('shop')) = 3900, 'balance reduced once, not twice');

-- ===== Photos =====
select set_config('t.path', t.id('biz') || '/purchase/' || t.id('p1') || '/a.jpg', false);
select t.fails($$select public.add_attachment(current_setting('t.path'), 'image/jpeg', 1000)$$, 'cannot register a photo that was not uploaded');
insert into storage.objects(bucket_id, name) values ('attachments', current_setting('t.path'));
insert into t.ids select 'att', public.add_attachment(current_setting('t.path'), 'image/jpeg', 1000);
select t.ok((select purchase_id = t.id('p1') and business_id = t.id('biz') from public.attachments where id = t.id('att')), 'staff can attach a photo to a purchase');
select t.fails($$insert into storage.objects(bucket_id, name) values ('attachments', t.id('biz') || '/purchase/' || gen_random_uuid() || '/a.jpg')$$, 'upload for an unknown purchase denied');
select t.fails($$insert into storage.objects(bucket_id, name) values ('attachments', 'loose.jpg')$$, 'upload outside a business folder denied');
select t.fails($$insert into storage.objects(bucket_id, name) values ('attachments', t.id('biz') || '/purchase/' || t.id('p1') || '/a.pdf')$$, 'non-image file name denied');
delete from storage.objects;
select t.ok((select count(*) from storage.objects) = 1, 'a registered photo cannot be deleted from storage directly');
select t.fails($$select public.remove_attachment(t.id('att'))$$, 'staff cannot remove a photo');
insert into storage.objects(bucket_id, name) values ('attachments', t.id('biz') || '/expense/' || t.id('e1') || '/r.jpg');
delete from storage.objects where name like '%/r.jpg';
select t.ok((select count(*) from storage.objects) = 1, 'staff can clean up own unregistered upload');

select t.be('c');
select t.ok((select count(*) from storage.objects) = 1 and (select count(*) from public.attachments) = 1, 'viewer can see photos');
select t.fails($$insert into storage.objects(bucket_id, name) values ('attachments', t.id('biz') || '/purchase/' || t.id('p1') || '/c.jpg')$$, 'viewer cannot upload');

select t.be('d');
select t.ok((select count(*) from storage.objects) = 0 and (select count(*) from public.attachments) = 0, 'D cannot see photos of business A');
select t.fails($$insert into storage.objects(bucket_id, name) values ('attachments', t.id('biz') || '/purchase/' || t.id('p1') || '/d.jpg')$$, 'D cannot upload into business A');
select t.fails($$insert into storage.objects(bucket_id, name) values ('attachments', t.id('biz2') || '/purchase/' || t.id('p1') || '/d.jpg')$$, 'D cannot attach to a purchase of business A from own folder');

select t.be('a');
select t.ok(public.remove_attachment(t.id('att')) = current_setting('t.path'), 'owner can remove a photo');
delete from storage.objects where name = current_setting('t.path');
select t.ok((select count(*) from storage.objects) = 0, 'owner can delete the file after removing the record');

-- ===== Dashboard =====
select t.ok((select total_outstanding = 3900 and suppliers_owing = 1 and month_expenses = 5000 from public.dashboard_summary(t.id('biz'))), 'dashboard totals');
select t.ok((select overdue_count = 0 and overdue_amount = 0 and due_soon_count = 1 from public.dashboard_summary(t.id('biz'))), 'a paid invoice past its due date is not overdue');
select t.ok((select count(*) = 12 and sum(purchases) = 18000 and sum(payments) = 14100 and sum(expenses) = 5000
             from public.monthly_totals(t.id('biz'), (public.business_today(t.id('biz')) - interval '11 months')::date, public.business_today(t.id('biz')))),
            'monthly totals: 12 months, reversed payment excluded, three separate sums');
select public.void_expense(t.id('e1'), 'entered twice');
select t.ok((select year_total from public.expense_summary(t.id('biz'))) = 0 and (select count(*) from public.expenses) = 1, 'a void expense stays in history but not in totals');
select t.fails($$select public.save_expense(t.id('e1'), t.id('biz'), t.id('cat'), 1, current_date - 1, 'x', 'cash', null, null)$$, 'a void expense cannot be edited');
select t.fails($$update public.businesses set timezone = 'Mars/Base'$$, 'unknown time zone rejected');
-- 31 Dec 20:00 UTC is already 1 January in Sri Lanka.
select public.record_payment(t.id('biz'), t.id('shop2'), 7, 'cash', '2020-12-31 20:00+00', null, null, 'none');
select t.ok((select payments from public.monthly_totals(t.id('biz'), '2021-01-01', '2021-01-31')) = 7, 'a late-night payment counts in the local month');
select t.be('d');
select t.ok((select total_outstanding = 0 and month_purchases = 0 and month_expenses = 0 from public.dashboard_summary(t.id('biz'))), 'D gets zeros for business A');

-- ===== Not signed in =====
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.fails($$select * from public.expenses$$, 'anonymous cannot read expenses');
select t.fails($$select * from public.attachments$$, 'anonymous cannot read attachments');
select t.fails($$select * from public.dashboard_summary(gen_random_uuid())$$, 'anonymous cannot call the dashboard');
select t.fails($$select public.record_payment(gen_random_uuid(), gen_random_uuid(), 1, 'cash', now(), null, null, 'none')$$, 'anonymous cannot record a payment');
select t.fails($$select public._seed_expense_categories()$$, 'internal function is not callable');
reset role;
