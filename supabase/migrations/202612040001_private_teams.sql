begin;

create table public.gps_teams (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  seasons jsonb not null default '[]' check (jsonb_typeof(seasons) = 'array'),
  version bigint not null default 1
);
create index gps_teams_owner on public.gps_teams(owner_id);
create table public.gps_invitations (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.gps_teams(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and length(email) between 3 and 254 and email like '%@%'),
  accepted_by uuid references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '14 days',
  unique(team_id, email)
);
create index gps_invitations_team on public.gps_invitations(team_id);

-- Resolve identity from Auth, never from editable user_metadata or a supplied email.
create function public.gps_verified_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(email) from auth.users
  where id = (select auth.uid()) and email_confirmed_at is not null
$$;
create function public.gps_owns_team(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.gps_teams
    where id = target and owner_id = (select auth.uid())
    and public.gps_verified_email() is not null)
$$;
create function public.gps_can_read_team(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.gps_owns_team(target) or exists(
    select 1 from public.gps_invitations
    where team_id = target and accepted_by = (select auth.uid())
    and email = public.gps_verified_email())
$$;
alter table public.gps_teams enable row level security;
alter table public.gps_invitations enable row level security;
create policy gps_read_team on public.gps_teams for select to authenticated
  using (public.gps_can_read_team(id));
create policy gps_read_invitation on public.gps_invitations for select to authenticated
  using (public.gps_owns_team(team_id) or
    (email = public.gps_verified_email() and (accepted_by = (select auth.uid()) or expires_at > now())));

-- All writes use locked, narrow RPCs; direct DML is deliberately not granted.
create function public.gps_create_team(team_name text, team_seasons jsonb default '[]')
returns public.gps_teams language plpgsql security definer set search_path = '' as $$
declare result public.gps_teams;
begin
  if public.gps_verified_email() is null then raise exception 'Verified account required'; end if;
  insert into public.gps_teams(owner_id,name,seasons)
    values(auth.uid(),team_name,team_seasons) returning * into result;
  return result;
end $$;
create function public.gps_save_team(target uuid, expected_version bigint, team_name text, team_seasons jsonb)
returns public.gps_teams language plpgsql security definer set search_path = '' as $$
declare result public.gps_teams;
begin
  update public.gps_teams set name=team_name,seasons=team_seasons,version=version+1
    where id=target and public.gps_owns_team(target) and version=expected_version returning * into result;
  if not found then raise exception 'Access denied or concurrent change; reload before retrying'; end if;
  return result;
end $$;
create function public.gps_invite(target uuid, recipient text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
  perform 1 from public.gps_teams where id=target for update;
  if not public.gps_owns_team(target) then raise exception 'Owner required'; end if;
  if lower(btrim(recipient)) = public.gps_verified_email() then raise exception 'Cannot invite yourself'; end if;
  insert into public.gps_invitations(team_id,email) values(target,lower(btrim(recipient)))
    on conflict(team_id,email) do update set expires_at=now()+interval '14 days'
    returning id into result;
  return result;
end $$;
create function public.gps_accept_invitation(invitation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  select team_id into target from public.gps_invitations where id=invitation;
  perform 1 from public.gps_teams where id=target for update;
  update public.gps_invitations set accepted_by=auth.uid()
    where id=invitation and email=public.gps_verified_email() and expires_at>now()
    and (accepted_by is null or accepted_by=auth.uid());
  if not found then raise exception 'Invitation unavailable for this verified account'; end if;
end $$;
create function public.gps_revoke_invitation(invitation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  select team_id into target from public.gps_invitations where id=invitation;
  perform 1 from public.gps_teams where id=target for update;
  if not public.gps_owns_team(target) then raise exception 'Owner required'; end if;
  delete from public.gps_invitations where id=invitation;
end $$;

revoke all on public.gps_teams, public.gps_invitations from anon, authenticated;
grant select on public.gps_teams, public.gps_invitations to authenticated;
revoke all on function public.gps_verified_email(), public.gps_owns_team(uuid),
  public.gps_can_read_team(uuid), public.gps_create_team(text,jsonb),
  public.gps_save_team(uuid,bigint,text,jsonb), public.gps_invite(uuid,text),
  public.gps_accept_invitation(uuid), public.gps_revoke_invitation(uuid) from public, anon;
grant execute on function public.gps_verified_email(), public.gps_owns_team(uuid),
  public.gps_can_read_team(uuid), public.gps_create_team(text,jsonb),
  public.gps_save_team(uuid,bigint,text,jsonb), public.gps_invite(uuid,text),
  public.gps_accept_invitation(uuid), public.gps_revoke_invitation(uuid) to authenticated;
commit;
