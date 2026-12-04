begin;

insert into auth.users(id,email,email_confirmed_at) values
  ('e0000000-0000-0000-0000-000000000001','delete-owner@example.invalid',now()),
  ('e0000000-0000-0000-0000-000000000002','delete-reader@example.invalid',now()),
  ('e0000000-0000-0000-0000-000000000003','delete-unverified@example.invalid',null);
insert into public.gps_teams(id,owner_id,name,seasons,version) values
  ('e1000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','Deletion test','[{"name":"Synthetic","files":[]}]',2);
insert into public.gps_invitations(team_id,email,accepted_by) values
  ('e1000000-0000-0000-0000-000000000001','delete-reader@example.invalid','e0000000-0000-0000-0000-000000000002');

set local role anon;
do $$ begin
  begin
    perform public.gps_delete_team('e1000000-0000-0000-0000-000000000001',2);
    raise exception 'Anonymous delete unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','e0000000-0000-0000-0000-000000000002',true);
do $$ begin
  begin
    perform public.gps_delete_team('e1000000-0000-0000-0000-000000000001',2);
    raise exception 'Shared reader delete unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Access denied or concurrent change; reload before retrying' then raise; end if;
  end;
end $$;
select set_config('request.jwt.claim.sub','e0000000-0000-0000-0000-000000000001',true);
do $$ begin
  begin
    perform public.gps_delete_team('e1000000-0000-0000-0000-000000000001',1);
    raise exception 'Stale delete unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Access denied or concurrent change; reload before retrying' then raise; end if;
  end;
end $$;
reset role;

update public.gps_teams set owner_id='e0000000-0000-0000-0000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub','e0000000-0000-0000-0000-000000000003',true);
do $$ begin
  begin
    perform public.gps_delete_team('e1000000-0000-0000-0000-000000000001',2);
    raise exception 'Unverified owner delete unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Access denied or concurrent change; reload before retrying' then raise; end if;
  end;
end $$;
reset role;
update public.gps_teams set owner_id='e0000000-0000-0000-0000-000000000001';

set local role authenticated;
select set_config('request.jwt.claim.sub','e0000000-0000-0000-0000-000000000001',true);
select public.gps_delete_team('e1000000-0000-0000-0000-000000000001',2);
reset role;
do $$ begin
  if exists(select 1 from public.gps_teams where id='e1000000-0000-0000-0000-000000000001')
    or exists(select 1 from public.gps_invitations where team_id='e1000000-0000-0000-0000-000000000001') then
    raise exception 'Delete must remove the team and its invitations';
  end if;
end $$;

rollback;
