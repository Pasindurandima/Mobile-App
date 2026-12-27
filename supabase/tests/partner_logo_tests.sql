-- Tests for migration 014. Uses business D (biz2). B is not a member of biz2.
reset role; set role authenticated;
select t.be('d');
insert into public.partner_logos(business_id, name, logo, width, height, position) values (t.id('biz2'), 'Hikvision', 'data:image/png;base64,iVBORw0KGgo=', 300, 60, 0);
select t.ok((select count(*) from public.partner_logos where business_id = t.id('biz2')) = 1, 'owner adds a partner logo');
select t.fails($$insert into public.partner_logos(business_id, name, logo, width, height) values (t.id('biz2'), 'Bad', 'data:image/svg+xml;base64,AAAA', 10, 10)$$, 'only PNG and JPEG');
select t.fails($$insert into public.partner_logos(business_id, name, logo, width, height) values (t.id('biz2'), 'Bad', 'data:image/png;base64,AA"><script>', 10, 10)$$, 'HTML inside a logo rejected');
select t.fails($$insert into public.partner_logos(business_id, name, logo, width, height) values (t.id('biz2'), '  ', 'data:image/png;base64,AAAA', 10, 10)$$, 'a name is needed');
insert into public.partner_logos(business_id, name, logo, width, height, position)
  select t.id('biz2'), 'Brand ' || n, 'data:image/png;base64,AAAA', 100, 40, n from generate_series(1, 19) n;
select t.fails($$insert into public.partner_logos(business_id, name, logo, width, height) values (t.id('biz2'), 'One too many', 'data:image/png;base64,AAAA', 10, 10)$$, 'at most 20 logos');
update public.partner_logos set position = 5 where name = 'Hikvision';
select t.ok((select position = 5 from public.partner_logos where name = 'Hikvision'), 'owner can reorder');
select t.be('b');
select t.ok((select count(*) from public.partner_logos where business_id = t.id('biz2')) = 0, 'another business sees no partner logos');
select t.fails($$insert into public.partner_logos(business_id, name, logo, width, height) values (t.id('biz2'), 'X', 'data:image/png;base64,AAAA', 10, 10)$$, 'another business cannot add');
select t.be('d');
delete from public.partner_logos where name like 'Brand %';
select t.ok((select count(*) from public.partner_logos where business_id = t.id('biz2')) = 1, 'owner can remove logos');
reset role;
