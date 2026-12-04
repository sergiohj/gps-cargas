-- Run in the SQL editor ONLY on bhwmqclqfjqfayjjyorj, after the migration.
-- Synthetic fixtures only. Everything, including Auth fixtures, is rolled back.
begin;
create function pg_temp.assert_true(value boolean, label text) returns void
language plpgsql as $$
begin
  if value is distinct from true then raise exception 'FAIL: %', label; end if;
end $$;
create function pg_temp.denied(statement text) returns boolean language plpgsql as $$
begin
  execute statement;
  return false;
exception when insufficient_privilege or raise_exception then return true;
end $$;
select set_config('gps.test_a',gen_random_uuid()::text,true);
select set_config('gps.test_b',gen_random_uuid()::text,true);
select set_config('gps.test_c',gen_random_uuid()::text,true);
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
values
 (current_setting('gps.test_a')::uuid,current_setting('gps.test_a')||'@example.invalid',now(),'{}'),
 (current_setting('gps.test_b')::uuid,current_setting('gps.test_b')||'@example.invalid',now(),'{}');

set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('gps.test_a'),true);
select set_config('gps.test_team',(public.gps_create_team('Synthetic A','[{"name":"2026","files":[]}]')).id::text,true);
select pg_temp.assert_true((select count(*)=1 from public.gps_teams),'owner reads own team');
select pg_temp.assert_true(pg_temp.denied('insert into public.gps_teams(owner_id,name) values(auth.uid(),''bypass'')'),'direct insert denied');
select pg_temp.assert_true(pg_temp.denied('update public.gps_teams set owner_id=gen_random_uuid()'),'direct update denied');
select set_config('gps.test_invitation',public.gps_invite(current_setting('gps.test_team')::uuid,current_setting('gps.test_b')||'@example.invalid')::text,true);
select pg_temp.assert_true(pg_temp.denied(format('select public.gps_accept_invitation(%L)',current_setting('gps.test_invitation'))),'owner cannot accept on behalf of recipient');

select set_config('request.jwt.claim.sub',current_setting('gps.test_b'),true);
select pg_temp.assert_true((select count(*)=0 from public.gps_teams),'B cannot read A before acceptance');
select pg_temp.assert_true((select count(*)=1 from public.gps_invitations),'recipient sees own invitation');
select pg_temp.assert_true(pg_temp.denied(format('select public.gps_save_team(%L,1,''forged'',''[]'')',current_setting('gps.test_team'))),'B cannot write A');
select pg_temp.assert_true(pg_temp.denied(format('select public.gps_invite(%L,''other@example.invalid'')',current_setting('gps.test_team'))),'B cannot share A');
select pg_temp.assert_true(pg_temp.denied(format('select public.gps_revoke_invitation(%L)',current_setting('gps.test_invitation'))),'B cannot revoke A invitation');
select public.gps_accept_invitation(current_setting('gps.test_invitation')::uuid);
select pg_temp.assert_true((select count(*)=1 from public.gps_teams),'B reads shared team after acceptance');
select pg_temp.assert_true(pg_temp.denied(format('select public.gps_save_team(%L,1,''forged'',''[]'')',current_setting('gps.test_team'))),'accepted share still read only');
select set_config('gps.test_team_b',(public.gps_create_team('Synthetic B')).id::text,true);
select pg_temp.assert_true((select count(*)=2 from public.gps_teams),'B sees shared plus own team');

select set_config('request.jwt.claim.sub',current_setting('gps.test_a'),true);
select pg_temp.assert_true((select count(*)=1 from public.gps_teams),'A cannot read B private team');
select (public.gps_save_team(current_setting('gps.test_team')::uuid,1,'Synthetic saved','[{"name":"2027","files":[]}]')).version;
select pg_temp.assert_true(pg_temp.denied(format('select public.gps_save_team(%L,1,''stale'',''[]'')',current_setting('gps.test_team'))),'stale version cannot overwrite');
select pg_temp.assert_true((select name='Synthetic saved' and version=2 and seasons->0->>'name'='2027' from public.gps_teams),'saved payload survives fresh read');
select public.gps_revoke_invitation(current_setting('gps.test_invitation')::uuid);
select set_config('request.jwt.claim.sub',current_setting('gps.test_b'),true);
select pg_temp.assert_true((select count(*)=1 from public.gps_teams),'revocation immediately removes shared team');
select pg_temp.assert_true(pg_temp.denied(format('select public.gps_accept_invitation(%L)',current_setting('gps.test_invitation'))),'revoked invitation cannot be reused');

select set_config('request.jwt.claim.sub',current_setting('gps.test_a'),true);
select set_config('gps.test_invitation',public.gps_invite(current_setting('gps.test_team')::uuid,current_setting('gps.test_c')||'@example.invalid')::text,true);
reset role;
-- The invitation predates registration; no lookup of registered users is needed.
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
values(current_setting('gps.test_c')::uuid,current_setting('gps.test_c')||'@example.invalid',null,'{}');
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('gps.test_c'),true);
select pg_temp.assert_true((select count(*)=0 from public.gps_invitations),'unverified account cannot see invitation');
select pg_temp.assert_true(pg_temp.denied(format('select public.gps_accept_invitation(%L)',current_setting('gps.test_invitation'))),'unverified account cannot accept');
select pg_temp.assert_true(pg_temp.denied('select public.gps_create_team(''unverified'')'),'unverified account cannot create');
reset role;
update auth.users set email_confirmed_at=now() where id=current_setting('gps.test_c')::uuid;
set local role authenticated;
select public.gps_accept_invitation(current_setting('gps.test_invitation')::uuid);
select pg_temp.assert_true((select count(*)=1 from public.gps_teams),'invite before registration works only after confirmation');
reset role;
update public.gps_invitations set accepted_by=null where id=current_setting('gps.test_invitation')::uuid;
update public.gps_invitations set expires_at=now()-interval '1 second' where id=current_setting('gps.test_invitation')::uuid;
set local role authenticated;
select pg_temp.assert_true(pg_temp.denied(format('select public.gps_accept_invitation(%L)',current_setting('gps.test_invitation'))),'expired invitation cannot be accepted');
reset role;
update auth.users set raw_user_meta_data=jsonb_build_object('email',current_setting('gps.test_a')||'@example.invalid') where id=current_setting('gps.test_c')::uuid;
set local role authenticated;
select pg_temp.assert_true((select count(*)=0 from public.gps_teams),'metadata cannot impersonate another email');
select pg_temp.assert_true(pg_temp.denied(format('select public.gps_accept_invitation(%L)',current_setting('gps.test_invitation'))),'wrong identity cannot accept expired invitation');
reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
select pg_temp.assert_true(pg_temp.denied('select * from public.gps_teams'),'anonymous cannot read');
select pg_temp.assert_true(pg_temp.denied('select * from public.gps_invitations'),'anonymous cannot enumerate email');
select pg_temp.assert_true(pg_temp.denied('select public.gps_create_team(''anonymous'')'),'anonymous cannot write');
reset role;
rollback;
