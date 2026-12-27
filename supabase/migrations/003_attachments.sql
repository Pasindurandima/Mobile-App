-- =====================================================================
-- CredTrack migration 003 - Invoice and receipt photos.
-- Files live in a PRIVATE Storage bucket; the database keeps only the path.
-- Path: {business_id}/{purchase|expense}/{record_id}/{file}.jpg
-- Run after 002, once, in Supabase Dashboard > SQL Editor.
-- =====================================================================
begin;

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  purchase_id uuid references public.purchases(id) on delete cascade,
  expense_id uuid references public.expenses(id) on delete cascade,
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp')),
  size_bytes int not null check (size_bytes between 1 and 5242880),
  uploaded_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (num_nonnulls(purchase_id, expense_id) = 1)
);
create index on public.attachments (purchase_id);
create index on public.attachments (expense_id);

alter table public.attachments enable row level security;
create policy attachments_select on public.attachments for select using (public.is_member(business_id));
revoke all on public.attachments from anon, authenticated;
grant select on public.attachments to authenticated;

-- Business that owns a storage path, or null when the path is malformed or the record
-- does not belong to that business. Nothing can be uploaded to a path that returns null.
create function public.attachment_business(p_path text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare p text[]; b uuid;
begin
  if p_path !~ '^[0-9a-f-]{36}/(purchase|expense)/[0-9a-f-]{36}/[0-9a-zA-Z-]+\.(jpg|jpeg|png|webp)$' then return null; end if;
  p := string_to_array(p_path, '/');
  if p[2] = 'purchase' then
    select business_id into b from public.purchases where id = p[3]::uuid and business_id = p[1]::uuid;
  else
    select business_id into b from public.expenses where id = p[3]::uuid and business_id = p[1]::uuid;
  end if;
  return b;
exception when invalid_text_representation then return null;
end $$;

create function public.add_attachment(p_path text, p_mime text, p_size int) returns uuid
language plpgsql security definer set search_path = public as $$
declare b uuid := public.attachment_business(p_path); p text[] := string_to_array(p_path, '/'); aid uuid; kind text;
begin
  if b is null or not public.has_role(b, array['owner','admin','staff']) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'attachments' and name = p_path) then
    raise exception 'The photo was not uploaded';
  end if;
  kind := p[2];
  if kind = 'expense' and exists (select 1 from public.expenses where id = p[3]::uuid and status = 'void') then
    raise exception 'A void expense cannot be changed';
  end if;
  if (select count(*) from public.attachments where coalesce(purchase_id, expense_id) = p[3]::uuid) >= 10 then
    raise exception 'A record can have at most 10 photos';
  end if;
  insert into public.attachments (business_id, purchase_id, expense_id, storage_path, mime_type, size_bytes, uploaded_by)
  values (b, case when kind = 'purchase' then p[3]::uuid end, case when kind = 'expense' then p[3]::uuid end,
          p_path, p_mime, p_size, auth.uid()) returning id into aid;
  perform public._log(b, 'add_photo', kind, p[3]::uuid);
  return aid;
end $$;

-- Removes the record and returns the path, so the app can delete the file next.
create function public.remove_attachment(p_attachment uuid) returns text
language plpgsql security definer set search_path = public as $$
declare a public.attachments;
begin
  select * into a from public.attachments where id = p_attachment for update;
  if not found or not public.has_role(a.business_id, array['owner','admin']) then
    raise exception 'Only an owner or admin can remove a photo';
  end if;
  delete from public.attachments where id = p_attachment;
  perform public._log(a.business_id, 'remove_photo', case when a.purchase_id is null then 'expense' else 'purchase' end,
                      coalesce(a.purchase_id, a.expense_id));
  return a.storage_path;
end $$;

revoke all on function public.attachment_business(text), public.add_attachment(text, text, int), public.remove_attachment(uuid) from public, anon;
grant execute on function public.attachment_business(text), public.add_attachment(text, text, int), public.remove_attachment(uuid) to authenticated;

-- ---------- Storage bucket and rules -----------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The first folder of the path is the business.
create policy credtrack_attachments_read on storage.objects for select to authenticated using (
  bucket_id = 'attachments'
  and split_part(name, '/', 1) in (select m.business_id::text from public.business_members m
                                   where m.user_id = auth.uid() and m.status = 'active'));
create policy credtrack_attachments_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'attachments'
  and public.has_role(public.attachment_business(name), array['owner','admin','staff']));
-- Files still listed in public.attachments cannot be deleted directly: remove_attachment() goes first.
-- Staff may clean up their own upload when registering it failed.
create policy credtrack_attachments_delete on storage.objects for delete to authenticated using (
  bucket_id = 'attachments'
  and not exists (select 1 from public.attachments a where a.storage_path = objects.name)
  and (objects.owner_id = auth.uid()::text
       or split_part(name, '/', 1) in (select m.business_id::text from public.business_members m
                                       where m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner','admin'))));

commit;
