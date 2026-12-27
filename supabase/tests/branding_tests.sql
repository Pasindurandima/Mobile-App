-- Tests for migration 005. Run after premium_tests.sql (uses its users, businesses and helpers).
-- A = owner, B = staff, C = viewer, D = owner of another business.
reset role; set role authenticated;

select t.be('a');
insert into public.business_branding(business_id, logo) values (t.id('biz'), 'data:image/png;base64,iVBORw0KGgo=');
insert into public.business_branding(business_id, quotation_settings) values (t.id('biz'), '{"color":"#1D4ED8"}')
  on conflict (business_id) do update set quotation_settings = excluded.quotation_settings;
select t.ok((select logo is not null and quotation_settings->>'color' = '#1D4ED8' from public.business_branding), 'saving the design keeps the logo');
select t.fails($$update public.business_branding set logo = 'data:image/svg+xml;base64,AAAA'$$, 'only PNG and JPEG logos');
select t.fails($$update public.business_branding set logo = 'data:image/png;base64,AA"><script>'$$, 'HTML inside a logo rejected');
select t.fails($$update public.business_branding set logo = 'data:image/png;base64,' || repeat('A', 400000)$$, 'very large logo rejected');
select t.fails($$update public.business_branding set quotation_settings = '[]'$$, 'settings must be an object');

select t.be('b');
select t.ok((select count(*) from public.business_branding) = 1, 'staff can read the logo for PDFs');
update public.business_branding set logo = null;
select t.ok((select logo is not null from public.business_branding), 'staff cannot change the logo');

select t.be('c');
select t.ok((select count(*) from public.business_branding) = 1, 'viewer can read the logo for PDFs');

select t.be('d');
select t.ok((select count(*) from public.business_branding) = 0, 'D cannot see the branding of business A');
select t.fails($$insert into public.business_branding(business_id) values (t.id('biz'))$$, 'D cannot add branding to business A');
insert into public.business_branding(business_id) values (t.id('biz2'));
select t.fails($$update public.business_branding set business_id = t.id('biz')$$, 'D cannot move branding to business A');

select t.be('a');
update public.business_branding set logo = null;
select t.ok((select logo is null from public.business_branding), 'owner can remove the logo');
select t.fails($$delete from public.business_branding$$, 'direct delete denied');

reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.fails($$select * from public.business_branding$$, 'anonymous cannot read branding');
reset role;
