// patches/check_functions.sql and patches/fix_relation_the.sql against a database
// whose functions have drifted from the files, which is what the live project hit.
import { setup, runFile, migration } from './run.mjs'
import { buildPatches, CHECK, FIX, TRIGGERS } from './build_patches.mjs'
import fs from 'fs'
let pass = 0, fail = 0
const ok = (label, cond, detail = '') => { if (cond) { pass++; console.log('  pass  ' + label) } else { fail++; console.log('**FAIL  ' + label + (detail ? ': ' + detail : '')) } }

console.log('-- patch files are up to date with 001-005')
const built = await buildPatches()
ok('check_functions.sql is current (else run: node supabase/tests/build_patches.mjs)', fs.existsSync(CHECK) && fs.readFileSync(CHECK, 'utf8') === built.check)
ok('fix_relation_the.sql is current (else run: node supabase/tests/build_patches.mjs)', fs.existsSync(FIX) && fs.readFileSync(FIX, 'utf8') === built.fix)

const db = await setup(['001_core.sql', '002_access.sql', '003_modules.sql', '004_elections.sql', '005_storage.sql'])
const last = async path => { const r = await db.exec(fs.readFileSync(path, 'utf8')); return r.at(-1).rows }
const show = rows => rows.map(r => Object.values(r).map(v => v ?? '').join(' | ')).join('\n          ')

console.log('-- on a database built from the files')
let rows = await last(CHECK)
ok('check: a single "ok" row', rows.length === 1 && rows[0].problem === 'ok', show(rows))
rows = await last(FIX)
ok('fix: nothing to fix', rows.length === 1 && /Nothing to fix/.test(rows[0].action), show(rows))

console.log('-- check_triggers.sql')
ok('check_triggers.sql is current (else run: node supabase/tests/build_patches.mjs)', fs.existsSync(TRIGGERS) && fs.readFileSync(TRIGGERS, 'utf8') === built.triggers)
ok(`covers the ${built.tables.length} tables 006 and its triggers write to, including event_check_in_codes`, built.tables.includes('event_check_in_codes') && built.tables.includes('access_log') && built.tables.includes('profiles'))
rows = await last(TRIGGERS)
ok(`clean database: all ${built.expTrig.length} triggers match the files, nothing else`, rows.length === built.expTrig.length && rows.every(r => r.status === 'matches the files'), show(rows.filter(r => r.status !== 'matches the files')))
// Like a Database Webhook: a trigger 001-005 don't create, calling a function in another schema with text arguments
await db.exec(`create schema hooks;
  create function hooks.http_request() returns trigger language plpgsql as $$ begin return new; end $$;
  create trigger events_webhook after insert on public.events for each row execute function hooks.http_request('https://example.invalid/hook', 'POST', 'the events table');
  create or replace trigger meetings_actor before insert on public.meetings for each row execute function public.set_actor('the');
  create rule events_rule as on insert to public.events where false do also select 1;
  create function hooks.on_ddl() returns event_trigger language plpgsql as $$ begin end $$;
  create event trigger ddl_hook on ddl_command_end execute function hooks.on_ddl();`)
rows = await last(TRIGGERS)
ok('flags the extra trigger first, with its function and arguments', rows[0].status === 'not in the files' && rows[0].trigger_name === 'events_webhook' && /hooks\.http_request\('https:\/\/example\.invalid\/hook', 'POST', 'the events table'\)/.test(rows[0].details), show(rows.slice(0, 3)))
ok('flags a trigger whose argument changed', rows.some(r => r.status === 'differs' && r.trigger_name === 'meetings_actor' && /set_actor\('the'\)/.test(r.details)), show(rows.slice(0, 4)))
ok('lists rewrite rules on the tables', rows.some(r => r.status === 'rewrite rule' && r.trigger_name === 'events_rule'))
ok('lists event triggers', rows.some(r => r.status === 'event trigger' && r.trigger_name === 'ddl_hook' && /hooks\.on_ddl/.test(r.details)))
await db.exec(`drop event trigger ddl_hook; drop rule events_rule on public.events; drop schema hooks cascade;
  create or replace trigger meetings_actor before insert on public.meetings for each row execute function public.set_actor('created_by');`)
rows = await last(TRIGGERS)
ok('back to all matching', rows.every(r => r.status === 'matches the files'), show(rows.filter(r => r.status !== 'matches the files')))

console.log('-- the live problem: a function body with a stray "the"')
// Turn the first "from public.<table>" in a trigger 006 runs into "from the <table>"
const victim = 'public.log_membership_change()'
const def = (await db.query(`select pg_get_functiondef($1::regprocedure) as d`, [victim])).rows[0].d
await db.exec(def.replace(/from public\.(\w+)/, 'from the $1'))
// An old leftover function, and a missing one
await db.exec(`create function public.old_helper() returns int language plpgsql set search_path = '' as $$ begin return (select count(*) from the profiles); end $$`)
await db.exec(`drop function public.recruitment_counts(uuid)`)

let err = ''
try { await db.exec('begin;' + fs.readFileSync(migration('006_seed_demo.sql'), 'utf8')) } catch (e) { err = e.message } finally { await db.exec('rollback') }
ok('006 now fails with the same error as the live project', err === 'relation "the" does not exist', err)

rows = await last(CHECK)
const byProblem = p => rows.filter(r => r.problem === p)
ok('check: flags the changed function and shows the stray line',
   byProblem('differs from the files').length === 1 && byProblem('differs from the files')[0].function === victim && /from the /.test(byProblem('differs from the files')[0].detail), show(rows))
ok('check: flags the leftover function', byProblem('not in the files').some(r => r.function === 'public.old_helper()' && /from the profiles/.test(r.detail)), show(rows))
ok('check: flags the missing function', byProblem('missing').some(r => r.function === 'public.recruitment_counts(uuid)'), show(rows))

rows = await last(FIX)
ok('fix: replaces the changed function and shows the line that was wrong',
   rows.some(r => r.function === victim && /replaced/.test(r.action) && /from the /.test(r.lines_not_in_the_files)), show(rows))
ok('fix: recreates the missing function', rows.some(r => r.function === 'public.recruitment_counts(uuid)' && /created/.test(r.action)), show(rows))
ok('fix: touches nothing else', rows.length === 2, show(rows))
const priv = async (role, fn) => (await db.query(`select has_function_privilege($1, $2::regprocedure, 'execute') as p`, [role, fn])).rows[0].p
ok('recreated function: same rights as 001-005 (authenticated yes, anon no)', await priv('authenticated', 'public.recruitment_counts(uuid)') && !(await priv('anon', 'public.recruitment_counts(uuid)')))
ok('replaced function: rights kept (anon still no)', !(await priv('anon', victim)))

rows = await last(CHECK)
ok('check afterwards: only the leftover is reported (fix leaves extras alone)', rows.length === 1 && rows[0].function === 'public.old_helper()', show(rows))
await db.exec(`drop function public.old_helper()`)
rows = await last(CHECK)
ok('check afterwards: ok', rows.length === 1 && rows[0].problem === 'ok', show(rows))

try { await runFile(db, migration('006_seed_demo.sql')); ok('006 runs after the fix', true) } catch (e) { ok('006 runs after the fix', false, e.message) }
ok('demo members and committee roles are in', (await db.query(`select (select count(*) from public.profiles) || '/' || (select count(*) from public.committee_memberships) as n`)).rows[0].n === '35/50')

rows = await last(FIX)
ok('fix run twice: nothing to fix', rows.length === 1 && /Nothing to fix/.test(rows[0].action), show(rows))

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
