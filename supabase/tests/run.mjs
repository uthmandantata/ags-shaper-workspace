import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import fs from 'fs'
import { fileURLToPath } from 'url'
const MIG = new URL('../migrations/', import.meta.url)
// Every migration in order, and the same without the optional demo data (006)
export const SCHEMA = ['001_core.sql', '002_access.sql', '003_modules.sql', '004_elections.sql', '005_storage.sql', '007_meeting_rights.sql', '008_knowledge.sql', '009_knowledge_approvers.sql', '010_website_resources.sql', '011_partners.sql', '012_recruitment.sql', '013_partner_owner_stage.sql', '014_apply.sql', '015_roles_access.sql', '016_approval_inbox.sql', '017_elections.sql', '018_elections_voting.sql']
export const ALL = ['001_core.sql', '002_access.sql', '003_modules.sql', '004_elections.sql', '005_storage.sql', '006_seed_demo.sql', '007_meeting_rights.sql', '008_knowledge.sql', '009_knowledge_approvers.sql', '010_website_resources.sql', '011_partners.sql', '012_recruitment.sql', '013_partner_owner_stage.sql', '014_apply.sql', '015_roles_access.sql', '016_approval_inbox.sql', '017_elections.sql', '018_elections_voting.sql']
export const RESET = fileURLToPath(new URL('../reset_all.sql', import.meta.url))
// With --reset-cycle on the command line, every suite first runs 001-018, then reset_all.sql,
// and only then the files it asked for. That proves the migrations work again after a reset.
export const RESET_CYCLE = process.argv.includes('--reset-cycle')

// A fresh database with stand-ins for Supabase's auth and storage schemas, no migrations yet
export async function blank() {
  const db = new PGlite({ extensions: { pgcrypto } })
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create schema extensions;
    grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant execute on function auth.uid() to anon, authenticated;
    create schema storage; grant usage on schema storage to anon, authenticated;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text, unique (bucket_id, name));
    alter table storage.objects enable row level security;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
    -- Like Supabase: direct deletes from storage tables are refused unless storage.allow_delete_query is 'true'
    create function storage.protect_delete() returns trigger language plpgsql as $$
    begin
      if coalesce(current_setting('storage.allow_delete_query', true), 'false') <> 'true' then
        raise exception 'Direct deletion from storage tables is not allowed. Use the Storage API instead.';
      end if;
      return null;
    end $$;
    create trigger protect_buckets_delete before delete on storage.buckets for each statement execute function storage.protect_delete();
    create trigger protect_objects_delete before delete on storage.objects for each statement execute function storage.protect_delete();
    -- Supabase's default grants on the public schema
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  `)
  return db
}

export async function runFile(db, path, label = path) {
  const sql = fs.readFileSync(path, 'utf8')
  try { await db.exec(sql); console.log('OK   ' + label) }
  catch (e) { console.log('FAIL ' + label + ': ' + e.message + (e.position ? ' at char ' + e.position + ': ' + JSON.stringify(sql.slice(Math.max(0, e.position - 200), +e.position + 100)) : '')); process.exit(1) }
}

export const migration = f => fileURLToPath(new URL(f, MIG))

export async function setup(files) {
  const db = await blank()
  if (RESET_CYCLE) {
    for (const f of ALL) await runFile(db, migration(f), f + ' (before reset)')
    await runFile(db, RESET, 'reset_all.sql')
  }
  for (const f of files) {
    if (f === '006_seed_demo.sql' && SEED_PARTS) await runSeedParts(db)
    else await runFile(db, migration(f), f)
  }
  return db
}

// With --seed-parts, 006 is run as the files in seed_parts/ instead, each in a
// fresh temp schema (as if each were a new SQL editor session).
export const SEED_PARTS = process.argv.includes('--seed-parts')
export const seedParts = () => fs.readdirSync(fileURLToPath(new URL('../seed_parts/', import.meta.url)))
  .filter(f => /^006[a-z]_.*\.sql$/.test(f)).sort()
  .map(f => fileURLToPath(new URL('../seed_parts/' + f, import.meta.url)))
export async function runSeedParts(db) {
  for (const p of seedParts()) { await db.exec('discard temp'); await runFile(db, p, 'seed_parts/' + p.split(/[\\/]/).pop()) }
}

// node supabase/tests/run.mjs 001_core.sql 002_access.sql ... [--reset-cycle]
if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const files = process.argv.slice(2).filter(a => !a.startsWith('--'))
  if (files.length) await setup(files)
}
