begin;

create function public.gps_delete_team(target uuid, expected_version bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.gps_teams
    where id=target and public.gps_owns_team(target) and version=expected_version;
  if not found then
    raise exception 'Access denied or concurrent change; reload before retrying';
  end if;
  return true;
end $$;

revoke all on function public.gps_delete_team(uuid,bigint) from public, anon;
grant execute on function public.gps_delete_team(uuid,bigint) to authenticated;

commit;
