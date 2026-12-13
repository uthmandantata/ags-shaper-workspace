// reset_all.sql: 001-010, then reset, then 001-010 again on the same database
import { blank, runFile, migration, ALL, RESET } from './run.mjs'
import fs from 'fs'
const db = await blank()
let pass = 0, fail = 0
const val = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0] ?? {})[0]
const check = async (label, sql, want, params = []) => {
  try { const got = await val(sql, params); if (String(got) === String(want)) { pass++; console.log('  pass  ' + label + ' = ' + got) } else { fail++; console.log('**FAIL  ' + label + ': got ' + got + ', want ' + want) } }
  catch (e) { fail++; console.log('**FAIL  ' + label + ': ' + e.message) }
}
const ext = cls => `not exists (select 1 from pg_depend d where d.classid = '${cls}'::regclass and d.objid = x.oid and d.deptype = 'e')`
const counts = `select (select count(*) from pg_class x join pg_namespace n on n.oid = x.relnamespace where n.nspname = 'public' and x.relkind in ('r','p','v','m','f','S') and ${ext('pg_class')})
  || '/' || (select count(*) from pg_proc x join pg_namespace n on n.oid = x.pronamespace where n.nspname = 'public' and ${ext('pg_proc')})
  || '/' || (select count(*) from pg_type x join pg_namespace n on n.oid = x.typnamespace where n.nspname = 'public' and x.typtype in ('e','d','c','r') and (x.typrelid = 0 or (select relkind from pg_class where oid = x.typrelid) = 'c') and ${ext('pg_type')})
  || '/' || (select count(*) from pg_trigger where tgrelid = 'auth.users'::regclass)
  || '/' || (select count(*) from pg_policies where schemaname = 'storage')
  || '/' || (select count(*) from storage.buckets)`
// On an error the SQL editor throws the transaction away; PGlite keeps it open, so roll it back here
const reset = async () => { try { await db.exec(fs.readFileSync(RESET, 'utf8')) } catch (e) { await db.exec('rollback'); throw e } }

console.log('-- first run of 001-010')
for (const f of ALL) await runFile(db, migration(f), f)
const before = await val(counts)
console.log('  tables+sequences / functions / types / auth.users triggers / storage policies / buckets: ' + before)

// Logins: one confirmed, one waiting for confirmation, one that was linked to a demo member
await db.query(`insert into auth.users (email, email_confirmed_at, raw_user_meta_data) values ('me@example.com', now(), '{"full_name":"Me"}')`)
await db.query(`insert into auth.users (email) values ('pending@example.com')`)
const meId = await val(`select id from auth.users where email = 'me@example.com'`)
const pendingId = await val(`select id from auth.users where email = 'pending@example.com'`)
await db.query(`update public.profiles set workspace_role = 'super_admin' where user_id = $1`, [meId])
// Something an extension owns in public, which the reset must leave alone
await db.exec(`create function public.ext_owned() returns int language sql as 'select 1'; alter extension pgcrypto add function public.ext_owned();`)
// A file in a 005 bucket
await db.query(`insert into storage.objects (bucket_id, name) values ('photos', 'me.jpg')`)
// Something of Supabase's own in storage, which must stay
await db.exec(`insert into storage.buckets (id, name, public) values ('not-ours', 'not-ours', false);
  create policy not_ours_select on storage.objects for select to authenticated using (bucket_id = 'not-ours');`)

console.log('-- reset refuses while a bucket still holds files')
try { await reset(); fail++; console.log('**FAIL  reset ran with a file still in photos') }
catch (e) { if (/still hold 1 file/.test(e.message)) { pass++; console.log('  pass  refused: ' + e.message.slice(0, 80) + '...') } else { fail++; console.log('**FAIL  wrong error: ' + e.message) } }
await check('nothing changed', `select count(*) from public.profiles`, 36)
await db.exec(`set storage.allow_delete_query = 'true'; delete from storage.objects; reset storage.allow_delete_query;`)  // what "Empty bucket" does

console.log('-- reset')
try { await reset(); pass++; console.log('  pass  reset_all.sql ran') } catch (e) { fail++; console.log('**FAIL  reset_all.sql: ' + e.message) }
await check('public: none of our tables, sequences, functions, types, auth.users triggers, policies or buckets left', counts, '0/0/0/0/1/1')
await check('extension-owned function kept', `select public.ext_owned()`, 1)
await check('pgcrypto still installed', `select count(*) from pg_extension where extname = 'pgcrypto'`, 1)
await check('the 005 buckets gone, the other bucket kept', `select string_agg(id, ',') from storage.buckets`, 'not-ours')
await check('the other storage policy kept', `select string_agg(policyname, ',') from pg_policies where schemaname = 'storage'`, 'not_ours_select')
await check('logins kept', `select count(*) from auth.users`, 2)
await check('public schema still there', `select count(*) from pg_namespace where nspname = 'public'`, 1)
await check('anon / authenticated / service_role keep usage on public', `select has_schema_privilege('anon', 'public', 'usage') and has_schema_privilege('authenticated', 'public', 'usage') and has_schema_privilege('service_role', 'public', 'usage')`, true)
await check('Supabase default grants on public kept', `select count(*) from pg_default_acl a join pg_namespace n on n.oid = a.defaclnamespace where n.nspname = 'public'`, 3)
await check('storage delete guard back on after the transaction', `select coalesce(current_setting('storage.allow_delete_query', true), '')`, '')
await db.exec(`alter extension pgcrypto drop function public.ext_owned(); drop function public.ext_owned();`)

console.log('-- reset again on a clean database (nothing to remove)')
try { await reset(); pass++; console.log('  pass  reset_all.sql ran twice') } catch (e) { fail++; console.log('**FAIL  second reset: ' + e.message) }

console.log('-- second run of 001-010')
for (const f of ALL) await runFile(db, migration(f), f)
// Same as the first run, plus the one storage policy and one bucket that aren't ours
const [t, fn, ty, tg, pol, bk] = before.split('/').map(Number)
await check('same objects as the first run', counts, [t, fn, ty, tg, pol + 1, bk + 1].join('/'))
await check('confirmed login linked again, with no access', `select coalesce(workspace_role::text, 'no access') from public.profiles where user_id = $1`, 'no access', [meId])
await check('its email is on the new profile', `select pc.email from public.profile_contacts pc join public.profiles p on p.id = pc.profile_id where p.user_id = $1`, 'me@example.com', [meId])
await check('unconfirmed login not linked yet', `select count(*) from public.profiles where user_id = $1`, 0, [pendingId])
await db.query(`update auth.users set email_confirmed_at = now() where id = $1`, [pendingId])
await check('linked when it confirms (trigger is back)', `select count(*) from public.profiles where user_id = $1`, 1, [pendingId])
await check('demo data back (35 + 2 logins)', `select count(*) from public.profiles`, 37)
await check('committees back', `select count(*) from public.committees`, 19)
await check('decision numbers start again (D12-D16, next 17)', `select nextval(pg_get_serial_sequence('public.meeting_decisions', 'number'))`, 17)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
