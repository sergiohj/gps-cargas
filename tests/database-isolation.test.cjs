const test=require("node:test");
const fs=require("node:fs");
const {PGlite}=require("@electric-sql/pglite");

test("PostgreSQL RLS, verified invitations, revocation and optimistic concurrency",async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create schema auth;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      grant usage on schema auth to anon,authenticated;
      grant execute on function auth.uid() to anon,authenticated;
    `);
    await db.exec(fs.readFileSync("supabase/migrations/202612040001_private_teams.sql","utf8"));
    await db.exec(fs.readFileSync("supabase/migrations/202612040002_delete_team.sql","utf8"));
    await db.exec(fs.readFileSync("supabase/tests/isolation.sql","utf8"));
    await db.exec(fs.readFileSync("supabase/tests/deletion.sql","utf8"));
  }finally{await db.close();}
});
