-- =====================================================================
-- CredTrack migration 010 - Clear data (for example test data), chosen by section.
-- Only the owner can do it, and only within 10 minutes of typing their password again.
-- The business, its team and its settings are never deleted here.
-- Works with any of the migrations 002-009 run or not: missing tables are skipped.
-- Run once, in Supabase Dashboard > SQL Editor.
-- =====================================================================
begin;

-- True when the user typed their password within the last p_minutes minutes.
-- Supabase writes the time of each sign-in into the "amr" part of the login token.
create function public._password_confirmed(p_minutes int default 10) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
     where a ->> 'method' = 'password'
       and (a ->> 'timestamp')::bigint >= extract(epoch from now())::bigint - p_minutes * 60);
$$;

-- Which tables belong to each section. A section that needs others (suppliers need their purchases) lists them in _clear_needs.
create function public._clear_sections() returns table (section text, tbl text, filter text)
language sql immutable as $$
  values
    ('purchases', 'payments', 'business_id = $1'),
    ('purchases', 'purchases', 'business_id = $1'),
    ('suppliers', 'shops', 'business_id = $1'),
    ('quotations', 'quotations', 'business_id = $1'),
    ('invoices', 'invoices', 'business_id = $1'),
    ('customers', 'customers', 'business_id = $1'),
    ('orders', 'online_orders', 'business_id = $1'),
    ('stock', 'stock_adjustments', 'business_id = $1'),
    ('products', 'products', 'business_id = $1'),
    ('expenses', 'expenses', 'business_id = $1'),
    ('alerts', 'notifications', 'business_id = $1'),
    ('design', 'business_branding', 'business_id = $1');
$$;

create function public._clear_needs(p_sections text[]) returns text[]
language sql immutable as $$
  select array(select distinct s from unnest(p_sections || case when 'suppliers' = any(p_sections) then array['purchases'] else '{}' end
                                                   || case when 'customers' = any(p_sections) then array['quotations','invoices'] else '{}' end
                                                   || case when 'products' = any(p_sections) then array['stock'] else '{}' end) s);
$$;

-- How many records each section has. Sections whose table does not exist are left out.
create function public.business_data_counts(p_business uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r record; n bigint; result jsonb := '{}';
begin
  if not public.has_role(p_business, array['owner']) then raise exception 'Only the owner can do this'; end if;
  for r in select * from public._clear_sections() loop
    continue when to_regclass('public.' || r.tbl) is null;
    execute format('select count(*) from public.%I where ' || r.filter, r.tbl) into n using p_business;
    result := jsonb_set(result, array[r.section], to_jsonb(coalesce((result ->> r.section)::bigint, 0) + n));
  end loop;
  return result;
end $$;

-- Everything in the chosen sections as one JSON document (with the product rows of purchases, invoices...), for a copy before deleting.
create function public.export_business_data(p_business uuid, p_sections text[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r record; rows jsonb; result jsonb := jsonb_build_object('exported_at', now(), 'business_id', p_business);
  children constant jsonb := '{"purchases":["purchase_items","purchase_id"],"payments":["payment_allocations","payment_id"],"quotations":["quotation_items","quotation_id"],
    "invoices":["invoice_items","invoice_id"],"online_orders":["online_order_items","order_id"]}';
begin
  if not public.has_role(p_business, array['owner']) then raise exception 'Only the owner can do this'; end if;
  for r in select * from public._clear_sections() where section = any(public._clear_needs(p_sections)) loop
    continue when to_regclass('public.' || r.tbl) is null;
    execute format('select coalesce(jsonb_agg(t), ''[]'') from public.%I t where ' || r.filter, r.tbl) into rows using p_business;
    result := result || jsonb_build_object(r.tbl, rows);
    if children ? r.tbl then
      execute format('select coalesce(jsonb_agg(c), ''[]'') from public.%I c where c.%I in (select id from public.%I where ' || r.filter || ')',
                     children -> r.tbl ->> 0, children -> r.tbl ->> 1, r.tbl) into rows using p_business;
      result := result || jsonb_build_object(children -> r.tbl ->> 0, rows);
    end if;
    if r.tbl = 'invoices' and to_regclass('public.invoice_payments') is not null then
      execute 'select coalesce(jsonb_agg(p), ''[]'') from public.invoice_payments p where business_id = $1' into rows using p_business;
      result := result || jsonb_build_object('invoice_payments', rows);
    end if;
  end loop;
  return result;
end $$;

-- Deletes the chosen sections and returns how many records went from each table.
create function public.clear_business_data(p_business uuid, p_sections text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; n bigint; secs text[]; result jsonb := '{}';
begin
  if not public.has_role(p_business, array['owner']) then raise exception 'Only the owner can clear data'; end if;
  if not public._password_confirmed(10) then raise exception 'Please confirm your password again'; end if;
  if p_sections is null or cardinality(p_sections) = 0 then raise exception 'Choose what to delete'; end if;
  if exists (select 1 from unnest(p_sections) s where s not in (select section from public._clear_sections())) then raise exception 'Unknown section'; end if;
  secs := public._clear_needs(p_sections);
  -- One clear at a time for each business.
  perform pg_advisory_xact_lock(hashtext('clear:' || p_business::text));
  -- The order matters: records are deleted before the suppliers, customers and products they point to.
  for r in select s.* from public._clear_sections() s
            where s.section = any(secs)
            order by array_position(array['purchases','suppliers','invoices','quotations','customers','orders','stock','products','expenses','alerts','design'], s.section),
                     case s.tbl when 'payments' then 0 else 1 end loop
    continue when to_regclass('public.' || r.tbl) is null;
    execute format('delete from public.%I where ' || r.filter, r.tbl) using p_business;
    get diagnostics n = row_count;
    result := result || jsonb_build_object(r.tbl, n);
  end loop;
  insert into public.audit_logs (business_id, user_id, action, entity_type, entity_id)
  values (p_business, auth.uid(), 'clear:' || array_to_string(secs, ','), 'business', p_business);
  return result;
end $$;

revoke all on function public._password_confirmed(int), public._clear_sections(), public._clear_needs(text[]),
  public.business_data_counts(uuid), public.export_business_data(uuid, text[]), public.clear_business_data(uuid, text[]) from public, anon, authenticated;
grant execute on function public.business_data_counts(uuid), public.export_business_data(uuid, text[]), public.clear_business_data(uuid, text[]) to authenticated;

commit;
