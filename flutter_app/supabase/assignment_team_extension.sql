-- Additive team membership, email invitations, and user notifications.
-- Prerequisite: apply assignment_schema.sql first in the NEW Supabase project.
-- This file does not connect to or modify any existing/live project.

create table if not exists public.team_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  invited_email text not null check (invited_email = lower(trim(invited_email))),
  role text not null check (role in ('admin', 'staff', 'viewer')),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid not null references public.profiles(id),
  accepted_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  check (expires_at > created_at)
);

create unique index if not exists team_invitations_pending_email
  on public.team_invitations (business_id, invited_email)
  where status = 'pending';
create index if not exists team_invitations_email_status
  on public.team_invitations (invited_email, status);

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete set null,
  title text not null check (length(trim(title)) > 0),
  body text not null default '',
  kind text not null,
  metadata jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists user_notifications_user_created
  on public.user_notifications (user_id, created_at desc);
create index if not exists user_notifications_user_unread
  on public.user_notifications (user_id, created_at desc)
  where read_at is null;

alter table public.team_invitations enable row level security;
alter table public.user_notifications enable row level security;

drop policy if exists team_invitations_select on public.team_invitations;
create policy team_invitations_select on public.team_invitations for select
  using (
    public.has_role(business_id, array['owner', 'admin'])
    or (
      status = 'pending'
      and lower(invited_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  );

drop policy if exists user_notifications_select on public.user_notifications;
create policy user_notifications_select on public.user_notifications for select
  using (user_id = auth.uid());

drop policy if exists user_notifications_update on public.user_notifications;
create policy user_notifications_update on public.user_notifications for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.team_invitations, public.user_notifications
  from public, anon, authenticated;
grant select on public.team_invitations to authenticated;
grant select on public.user_notifications to authenticated;
grant update (read_at) on public.user_notifications to authenticated;

create or replace function public.create_team_invitation(
  p_business uuid,
  p_email text,
  p_role text
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_actor_role text;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_invited_user uuid;
  v_invitation uuid;
  v_business_name text;
begin
  select role into v_actor_role
  from public.business_members
  where business_id = p_business
    and user_id = auth.uid()
    and status = 'active'
  for update;
  if not found or v_actor_role not in ('owner', 'admin') then
    raise exception 'Only a business owner or admin can invite members';
  end if;
  if p_role not in ('admin', 'staff', 'viewer') then
    raise exception 'Invalid team role';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    raise exception 'Enter a valid email address';
  end if;

  select id into v_invited_user
  from public.profiles
  where lower(email) = v_email
  order by created_at
  limit 1;
  if v_invited_user is null then
    raise exception 'No registered account uses this email address';
  end if;
  if exists (
    select 1 from public.business_members
    where business_id = p_business
      and user_id = v_invited_user
      and status = 'active'
  ) then
    raise exception 'This user is already an active business member';
  end if;

  select id into v_invitation
  from public.team_invitations
  where business_id = p_business
    and invited_email = v_email
    and status = 'pending'
  for update;
  if v_invitation is not null then
    update public.team_invitations
    set role = p_role,
        invited_by = auth.uid(),
        created_at = now(),
        expires_at = now() + interval '7 days'
    where id = v_invitation;
    update public.user_notifications
    set read_at = null,
        title = 'Business team invitation',
        body = 'Your invitation role has been updated.'
    where kind = 'team_invitation'
      and user_id = v_invited_user
      and metadata ->> 'invitation_id' = v_invitation::text;
    return v_invitation;
  end if;

  insert into public.team_invitations (
    business_id, invited_email, role, invited_by
  )
  values (p_business, v_email, p_role, auth.uid())
  returning id into v_invitation;

  select business_name into v_business_name
  from public.businesses where id = p_business;
  insert into public.user_notifications (
    user_id, business_id, title, body, kind, metadata
  )
  values (
    v_invited_user,
    p_business,
    'Business team invitation',
    'You have been invited to join ' || coalesce(v_business_name, 'a business')
      || ' as ' || p_role || '.',
    'team_invitation',
    jsonb_build_object('invitation_id', v_invitation)
  );
  return v_invitation;
end $$;

create or replace function public.accept_team_invitation(p_invitation uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_invitation public.team_invitations%rowtype;
  v_user_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null or v_user_email = '' then
    raise exception 'Sign in with the invited account to accept this invitation';
  end if;
  select * into v_invitation
  from public.team_invitations
  where id = p_invitation
  for update;
  if not found
     or v_invitation.status <> 'pending'
     or v_invitation.expires_at <= now()
     or lower(v_invitation.invited_email) <> v_user_email then
    raise exception 'Invitation is invalid, expired, or belongs to another account';
  end if;

  insert into public.business_members (business_id, user_id, role, status)
  values (v_invitation.business_id, auth.uid(), v_invitation.role, 'active')
  on conflict (business_id, user_id) do update
    set role = excluded.role, status = 'active', joined_at = now();

  update public.team_invitations
  set status = 'accepted',
      accepted_by = auth.uid(),
      accepted_at = now()
  where id = p_invitation;
  update public.user_notifications
  set read_at = coalesce(read_at, now())
  where user_id = auth.uid()
    and kind = 'team_invitation'
    and metadata ->> 'invitation_id' = p_invitation::text;

  return v_invitation.business_id;
end $$;

create or replace function public.revoke_team_invitation(p_invitation uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_business uuid;
begin
  select business_id into v_business
  from public.team_invitations
  where id = p_invitation and status = 'pending'
  for update;
  if not found or not public.has_role(v_business, array['owner', 'admin']) then
    raise exception 'Invitation not found or not allowed';
  end if;

  update public.team_invitations
  set status = 'revoked'
  where id = p_invitation;
  update public.user_notifications
  set read_at = coalesce(read_at, now())
  where kind = 'team_invitation'
    and metadata ->> 'invitation_id' = p_invitation::text;
end $$;

create or replace function public.set_team_member_role(
  p_business uuid,
  p_user uuid,
  p_role text
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_actor_role text;
  v_target_role text;
begin
  select role into v_actor_role
  from public.business_members
  where business_id = p_business
    and user_id = auth.uid()
    and status = 'active'
  for update;
  if not found or v_actor_role not in ('owner', 'admin') then
    raise exception 'Only a business owner or admin can change team roles';
  end if;
  if p_role not in ('admin', 'staff', 'viewer') then
    raise exception 'Invalid team role';
  end if;
  select role into v_target_role
  from public.business_members
  where business_id = p_business
    and user_id = p_user
    and status = 'active'
  for update;
  if not found or v_target_role = 'owner' or p_user = auth.uid() then
    raise exception 'This member role cannot be changed';
  end if;
  if v_actor_role = 'admin'
     and (v_target_role = 'admin' or p_role = 'admin') then
    raise exception 'Admins can only change staff and viewer roles';
  end if;

  update public.business_members
  set role = p_role
  where business_id = p_business and user_id = p_user;
end $$;

create or replace function public.remove_team_member(
  p_business uuid,
  p_user uuid
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_actor_role text;
  v_target_role text;
begin
  select role into v_actor_role
  from public.business_members
  where business_id = p_business
    and user_id = auth.uid()
    and status = 'active'
  for update;
  if not found or v_actor_role not in ('owner', 'admin') then
    raise exception 'Only a business owner or admin can remove members';
  end if;
  select role into v_target_role
  from public.business_members
  where business_id = p_business
    and user_id = p_user
    and status = 'active'
  for update;
  if not found or v_target_role = 'owner' or p_user = auth.uid() then
    raise exception 'This member cannot be removed';
  end if;
  if v_actor_role = 'admin' and v_target_role = 'admin' then
    raise exception 'Admins cannot remove another admin';
  end if;

  update public.business_members
  set status = 'removed'
  where business_id = p_business and user_id = p_user;
end $$;

revoke all on function public.create_team_invitation(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.create_team_invitation(uuid, text, text)
  to authenticated;
revoke all on function public.accept_team_invitation(uuid)
  from public, anon, authenticated;
grant execute on function public.accept_team_invitation(uuid)
  to authenticated;
revoke all on function public.revoke_team_invitation(uuid)
  from public, anon, authenticated;
grant execute on function public.revoke_team_invitation(uuid)
  to authenticated;
revoke all on function public.set_team_member_role(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.set_team_member_role(uuid, uuid, text)
  to authenticated;
revoke all on function public.remove_team_member(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.remove_team_member(uuid, uuid)
  to authenticated;
