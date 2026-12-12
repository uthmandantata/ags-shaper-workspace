// seed_parts/006i/ (006i split into one file per statement) and patches/check_006i.sql
import { setup, runFile, seedParts } from './run.mjs'
import { build006i, SPLIT_DIR, CHECK_006I, STATEMENTS } from './build_006i.mjs'
import fs from 'fs'
let pass = 0, fail = 0
const ok = (label, cond, detail = '') => { if (cond) { pass++; console.log('  pass  ' + label) } else { fail++; console.log('**FAIL  ' + label + (detail ? ': ' + detail : '')) } }
const show = rows => rows.map(r => Object.values(r).map(v => String(v ?? '').replace(/\n/g, ' / ')).join(' | ')).join('\n          ')

console.log('-- the files are up to date with 006')
const built = await build006i()
const onDisk = fs.existsSync(SPLIT_DIR) ? fs.readdirSync(SPLIT_DIR).filter(f => f.endsWith('.sql')).sort() : []
ok('seed_parts/006i/ has exactly the 5 files (else run: node supabase/tests/build_006i.mjs)', JSON.stringify(onDisk) === JSON.stringify(built.files.map(f => f[0])), onDisk.join(', '))
ok('every file in seed_parts/006i/ is current', built.files.every(([f, t]) => fs.existsSync(SPLIT_DIR + f) && fs.readFileSync(SPLIT_DIR + f, 'utf8') === t))
ok('check_006i.sql is current', fs.existsSync(CHECK_006I) && fs.readFileSync(CHECK_006I, 'utf8') === built.check)
ok('the 5 statements, put back together, are exactly the 006i section', built.chunks.join('\n\n') === built.section)
ok('every file creates its own pg_temp.demo()', built.files.every(([, t]) => t.includes('create or replace function pg_temp.demo(')))
ok('new headers have no apostrophes', built.files.every(([, t]) => !/'/.test(t.split('create or replace function')[0])) && !/'/.test(built.check.split('create or replace function')[0]))

const parts = seedParts(), iAt = parts.findIndex(p => p.endsWith('006i_handover.sql'))
const fresh = async () => {
  const db = await setup(['001_core.sql', '002_access.sql', '003_modules.sql', '004_elections.sql', '005_storage.sql'])
  for (const p of parts.slice(0, iAt)) { await db.exec('discard temp'); await runFile(db, p, 'seed_parts/' + p.split(/[\\/]/).pop()) }
  return db
}
const check = async db => { await db.exec('discard temp'); return (await db.exec(fs.readFileSync(CHECK_006I, 'utf8'))).at(-1).rows }
const saved = async db => (await db.query(`select (select count(*) from public.handover_notes) || '/' || (select count(*) from public.hub_accounts) || '/' ||
  (select count(*) from public.hub_account_access) || '/' || (select count(*) from public.workspace_settings where handover_season_started_at is not null) as n`)).rows[0].n

console.log('-- check_006i.sql on a database built from the files, after 006a-006h')
let db = await fresh()
let rows = await check(db)
const st = rows.filter(r => /^statement /.test(r.section))
ok('all 5 statements ok, with the row counts the files give', st.length === 5 && st.every(r => /^ok, \d+ rows$/.test(r.status)), show(st))
ok('objects: all match the files', rows.some(r => r.section === 'objects' && /^all \d+ match/.test(r.status)) && !rows.some(r => ['not in the files', 'differs', 'missing'].includes(r.status)), show(rows))
ok('no function uses "the" as a table name', !rows.some(r => r.status === 'uses "the" as a table name'), show(rows.filter(r => /^function/.test(r.section))))
ok('info rows: session and 6 tables', rows.filter(r => r.section === 'info').length === 7, show(rows.filter(r => r.section === 'info')))
ok('saves nothing', await saved(db) === '0/0/0/0', await saved(db))
rows = await check(db)
ok('can be run again: same result', rows.filter(r => /^statement /.test(r.section)).every(r => /^ok/.test(r.status)))

console.log('-- the 5 files, each in a fresh session, instead of 006i')
for (const [f] of built.files) { await db.exec('discard temp'); await runFile(db, SPLIT_DIR + f, 'seed_parts/006i/' + f) }
ok('same rows as 006i: 9 notes, 6 accounts, 12 access rows, season started', await saved(db) === '9/6/12/1', await saved(db))
for (const p of parts.slice(iAt + 1)) { await db.exec('discard temp'); await runFile(db, p, 'seed_parts/' + p.split(/[\\/]/).pop()) }
const ref = await setup(['001_core.sql', '002_access.sql', '003_modules.sql', '004_elections.sql', '005_storage.sql', '006_seed_demo.sql'])
const tables = (await db.query(`select tablename from pg_tables where schemaname = 'public' order by 1`)).rows.map(r => r.tablename)
const counts = async d => { const o = {}; for (const t of tables) o[t] = (await d.query(`select count(*)::int as n from public.${t}`)).rows[0].n; return o }
const a = await counts(db), b = await counts(ref)
const diff = tables.filter(t => a[t] !== b[t]).map(t => `${t}: split ${a[t]}, 006 ${b[t]}`)
ok(`then 006j and 006k: same row count as 006 in all ${tables.length} tables`, diff.length === 0, diff.join('; '))
await db.close(); await ref.close()

console.log('-- the live problem: something outside the public functions says "from the"')
db = await fresh()
await db.exec(`create schema legacy;
  create function legacy.log_access_change() returns trigger language plpgsql as $$
  begin
    -- copy the row to the old log
    perform 1 from the access_history;
    return new;
  end $$;
  create trigger hub_account_access_log after insert on public.hub_account_access
    for each row execute function legacy.log_access_change();
  alter table public.handover_notes alter column status set default 'in_progress';
  create policy extra on public.hub_accounts for select to anon using (false);`)
let err = ''
try { await db.exec(fs.readFileSync(parts[iAt], 'utf8')) } catch (e) { err = e.message + ' | where: ' + (e.where ?? '') }
ok('006i fails with the live error', /^relation "the" does not exist/.test(err), err)
rows = await check(db)
const s = n => rows.find(r => r.section === 'statement ' + n)
ok('statements 1-3 ok, 4 FAILED, 5 not run', ['ok', 'ok', 'ok'].every((_, i) => /^ok/.test(s(i + 1).status)) && s(4).status === 'FAILED' && s(5).status === 'not run', show(rows.filter(r => /^statement/.test(r.section))))
ok('the failure shows the error and the CONTEXT naming the function and line', /relation "the" does not exist/.test(s(4).detail) && /CONTEXT: .*legacy\.log_access_change\(\) line 4 at PERFORM/.test(s(4).detail.replace(/\n/g, ' ')), s(4).detail)
ok('flags the extra trigger', rows.some(r => r.section === 'trigger hub_account_access.hub_account_access_log' && r.status === 'not in the files' && /legacy\.log_access_change/.test(r.detail)), show(rows))
ok('flags the changed default, with both versions', rows.some(r => r.section === 'column handover_notes.status' && r.status === 'differs' && /here: .*in_progress/.test(r.detail) && /files: .*not_started/.test(r.detail)), show(rows))
ok('flags the extra policy', rows.some(r => r.section === 'policy hub_accounts.extra' && r.status === 'not in the files'))
ok('finds the function that says "from the", in any schema', rows.some(r => r.section === 'function legacy.log_access_change()' && /line 4: perform 1 from the access_history/.test(r.detail)), show(rows.filter(r => /^function/.test(r.section))))
ok('does not flag the comment in that function', !rows.some(r => /copy the row/.test(r.detail ?? '')))
ok('saves nothing', await saved(db) === '0/0/0/0', await saved(db))
await db.close()

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
