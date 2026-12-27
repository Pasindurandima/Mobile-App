-- =====================================================================
-- CredTrack migration 006 - Product catalog for purchases and quotations.
-- The catalog only helps with typing. Purchases and quotations keep their own copy of the name and price,
-- so changing the catalog never changes old records.
-- Needs only schema.sql. Run once, in Supabase Dashboard > SQL Editor.
-- =====================================================================
begin;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_name text not null check (length(product_name) > 0 and product_name = trim(product_name)),
  unit text,
  cost_price numeric(12,2) check (cost_price > 0),
  selling_price numeric(12,2) check (selling_price > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
-- "Rice" and "rice" are the same product.
create unique index products_name_unique on public.products (business_id, lower(product_name));

alter table public.products enable row level security;
create policy products_select on public.products for select using (public.is_member(business_id));
create policy products_insert on public.products for insert with check (public.has_role(business_id, array['owner','admin','staff']));
create policy products_update on public.products for update
  using (public.has_role(business_id, array['owner','admin','staff']))
  with check (public.has_role(business_id, array['owner','admin','staff']));

revoke all on public.products from anon, authenticated;
grant select, insert, update on public.products to authenticated; -- no delete: use is_active

-- Remembers the products of a saved purchase or quotation.
--   purchase:  cost_price becomes the newest price paid.
--   quotation: selling_price is filled in only when it is still empty.
create function public.upsert_products(p_business uuid, p_items jsonb, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if not public.has_role(p_business, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if p_kind is null or p_kind not in ('purchase','quotation') then raise exception 'Invalid kind'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'Items must be a list'; end if;

  -- Sorted by name, so two people saving at the same time cannot block each other.
  for r in
    select trim(i.item->>'product_name') as name,
           case when round((i.item->>'unit_price')::numeric, 2) > 0 then round((i.item->>'unit_price')::numeric, 2) end as price
    from jsonb_array_elements(p_items) with ordinality as i(item, pos)
    where length(trim(i.item->>'product_name')) > 0
    order by lower(trim(i.item->>'product_name')), i.pos
  loop
    insert into public.products as p (business_id, product_name, cost_price, selling_price)
    values (p_business, r.name, case when p_kind = 'purchase' then r.price end, case when p_kind = 'quotation' then r.price end)
    on conflict (business_id, lower(product_name)) do update
      set cost_price = coalesce(excluded.cost_price, p.cost_price),
          selling_price = coalesce(p.selling_price, excluded.selling_price);
  end loop;
end $$;

revoke all on function public.upsert_products(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.upsert_products(uuid, jsonb, text) to authenticated;

commit;
