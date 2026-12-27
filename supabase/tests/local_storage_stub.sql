-- Imitates the parts of Supabase that migrations 003+ rely on. Run after local_auth_stub.sql, before schema.sql.
-- Supabase gives its API roles every privilege on new public tables and functions by default. Copying that
-- means the tests prove that our SQL really takes those privileges away again.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text,
  owner_id text default nullif(current_setting('request.jwt.claim.sub', true), ''), unique (bucket_id, name));
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant all on storage.objects to anon, authenticated;
