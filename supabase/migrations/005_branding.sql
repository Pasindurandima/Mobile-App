-- =====================================================================
-- CredTrack migration 005 - Business logo and quotation design.
-- The logo is a small PNG kept as text (data URL), so quotation PDFs can include it without another download.
-- Needs only schema.sql. Run once, in Supabase Dashboard > SQL Editor.
-- =====================================================================
begin;

create table public.business_branding (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  -- Only real image data is accepted: this text is placed inside the PDF template.
  logo text check (length(logo) <= 400000 and logo ~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/]+=*$'),
  quotation_settings jsonb not null default '{}'
    check (jsonb_typeof(quotation_settings) = 'object' and length(quotation_settings::text) <= 10000)
);

alter table public.business_branding enable row level security;
create policy business_branding_select on public.business_branding for select using (public.is_member(business_id));
create policy business_branding_insert on public.business_branding for insert
  with check (public.has_role(business_id, array['owner','admin']));
create policy business_branding_update on public.business_branding for update
  using (public.has_role(business_id, array['owner','admin'])) with check (public.has_role(business_id, array['owner','admin']));

revoke all on public.business_branding from anon, authenticated;
grant select, insert, update on public.business_branding to authenticated;

commit;
