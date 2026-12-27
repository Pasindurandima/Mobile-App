-- Tests for migration 010. Run after inventory_tests.sql.
-- A = owner, B = staff, C = viewer, D = owner of another business.
reset role;
-- Imitates the login token: "password typed N seconds ago".
create function t.typed_password(seconds_ago int) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint - seconds_ago)))::text, false) $$;
create function t.count(tbl text) returns bigint language plpgsql security definer as $$
declare n bigint; begin execute format('select count(*) from public.%I where business_id = $1', tbl) into n using t.id('biz'); return n; end $$;
create function t.count2(tbl text) returns bigint language plpgsql security definer as $$
declare n bigint; begin execute format('select count(*) from public.%I where business_id = $1', tbl) into n using t.id('biz2'); return n; end $$;
grant execute on function t.typed_password(int), t.count(text), t.count2(text) to authenticated;
set role authenticated;

select t.be('a');
select t.ok((public.business_data_counts(t.id('biz')) ->> 'purchases')::int > 0 and (public.business_data_counts(t.id('biz')) ->> 'customers')::int > 0, 'owner sees how many records each section has');
select t.ok((select jsonb_array_length(x -> 'purchases') > 0 and jsonb_array_length(x -> 'purchase_items') > 0 and jsonb_array_length(x -> 'shops') > 0 and not x ? 'customers'
  from public.export_business_data(t.id('biz'), array['suppliers']) x), 'the copy has the chosen sections, the sections they need, and their product rows');

-- ===== Password =====
select set_config('request.jwt.claims', '{}', false);
select t.fails($$select public.clear_business_data(t.id('biz'), array['alerts'])$$, 'no password typed: refused');
select t.typed_password(11 * 60);
select t.fails($$select public.clear_business_data(t.id('biz'), array['alerts'])$$, 'password typed 11 minutes ago: refused');
select t.typed_password(30);
select t.fails($$select public.clear_business_data(t.id('biz'), array[]::text[])$$, 'nothing chosen: refused');
select t.fails($$select public.clear_business_data(t.id('biz'), array['users'])$$, 'unknown section: refused');

-- ===== Other people, even with a fresh password =====
select t.be('b');
select t.fails($$select public.clear_business_data(t.id('biz'), array['alerts'])$$, 'staff cannot clear data');
select t.fails($$select public.business_data_counts(t.id('biz'))$$, 'staff cannot see the counts');
select t.fails($$select public.export_business_data(t.id('biz'), array['customers'])$$, 'staff cannot export');
select t.be('c');
select t.fails($$select public.clear_business_data(t.id('biz'), array['alerts'])$$, 'viewer cannot clear data');
select t.be('d');
select t.fails($$select public.clear_business_data(t.id('biz'), array['customers'])$$, 'D cannot clear business A');
select t.fails($$select public.export_business_data(t.id('biz'), array['customers'])$$, 'D cannot export business A');

-- ===== Clearing =====
select t.be('a');
select public.clear_business_data(t.id('biz'), array['quotations']);
select t.ok(t.count('quotations') = 0 and t.count('customers') > 0 and t.count('invoices') > 0, 'only quotations went');
select t.ok((select count(*) from public.invoices where business_id = t.id('biz') and quotation_id is not null) = 0, 'invoices made from those quotations stay');
select t.ok((public.clear_business_data(t.id('biz'), array['customers']) ->> 'customers')::int > 0, 'customers can be cleared');
select t.ok(t.count('customers') = 0 and t.count('invoices') = 0 and (select count(*) from public.invoice_payments where business_id = t.id('biz')) = 0, 'clearing customers also clears their invoices and payments');
select t.ok(t.count('shops') > 0 and t.count('purchases') > 0, 'suppliers and purchases are untouched');
select public.clear_business_data(t.id('biz'), array['suppliers', 'products', 'orders', 'alerts', 'design', 'expenses']);
select t.ok(t.count('shops') = 0 and t.count('purchases') = 0 and t.count('payments') = 0 and t.count('products') = 0
  and t.count('stock_adjustments') = 0 and t.count('online_orders') = 0 and t.count('notifications') = 0 and t.count('business_branding') = 0 and t.count('expenses') = 0, 'everything chosen is gone');
select t.ok((select count(*) from public.businesses where id = t.id('biz')) = 1 and (select count(*) from public.business_members where business_id = t.id('biz')) >= 3, 'the business and its team stay');
select t.ok((select count(*) from public.expense_categories where business_id = t.id('biz')) > 0, 'settings like expense categories stay');
select t.ok(t.count2('products') > 0 and t.count2('shops') > 0, 'business D is untouched');
select t.ok((select count(*) from public.audit_logs where business_id = t.id('biz') and action like 'clear:%') = 3, 'each clear is written to the audit log');
select t.ok((public.business_data_counts(t.id('biz')) ->> 'purchases')::int = 0, 'the counts show nothing left');
select t.ok(public.clear_business_data(t.id('biz'), array['customers']) ->> 'customers' = '0', 'clearing again is harmless');
select set_config('request.jwt.claims', '{}', false);
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.fails($$select public.business_data_counts(gen_random_uuid())$$, 'anonymous cannot call it');
reset role;
