-- =====================================================================
-- CredTrack migration 014 - Partner brand logos (for example the brands you sell),
-- shown in a row at the bottom of quotation and invoice PDFs.
-- Each logo is a small PNG or JPG kept as text (data URL), like the business logo in migration 005.
-- Needs migration 005. Run once, in Supabase Dashboard > SQL Editor.
-- =====================================================================
begin;

create table public.partner_logos (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  -- Only real image data is accepted: this text is placed inside the PDF template.
  logo text not null check (length(logo) <= 150000 and logo ~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/]+=*$'),
  -- Pixel size of the picture, so the PDF can size it exactly.
  width int not null check (width between 1 and 4000),
  height int not null check (height between 1 and 4000),
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.partner_logos (business_id, position);

-- At most 20 logos for a business.
create function public._partner_logos_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('partner_logos:' || new.business_id::text));
  if (select count(*) from public.partner_logos where business_id = new.business_id) >= 20 then
    raise exception 'You can add up to 20 partner logos';
  end if;
  return new;
end $$;
create trigger partner_logos_limit before insert on public.partner_logos for each row execute function public._partner_logos_limit();
revoke all on function public._partner_logos_limit() from public, anon, authenticated;

alter table public.partner_logos enable row level security;
create policy partner_logos_select on public.partner_logos for select using (public.is_member(business_id));
create policy partner_logos_insert on public.partner_logos for insert with check (public.has_role(business_id, array['owner','admin']));
create policy partner_logos_update on public.partner_logos for update
  using (public.has_role(business_id, array['owner','admin'])) with check (public.has_role(business_id, array['owner','admin']));
create policy partner_logos_delete on public.partner_logos for delete using (public.has_role(business_id, array['owner','admin']));
revoke all on public.partner_logos from anon, authenticated;
grant select, insert, update, delete on public.partner_logos to authenticated;

-- Clear data: "Logo and document design" also removes the partner logos.
-- Same list as migration 013 (tables that do not exist yet are skipped).
create or replace function public._clear_sections() returns table (section text, tbl text, filter text)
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
    ('design', 'business_branding', 'business_id = $1'),
    ('design', 'partner_logos', 'business_id = $1'),
    ('claims', 'warranty_claims', 'business_id = $1');
$$;

commit;
