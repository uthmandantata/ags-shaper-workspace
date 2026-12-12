// seed_parts/: the same as 006, split so each section can be run on its own
import { setup, runFile, migration, seedParts } from './run.mjs'
import { buildSeedParts, PARTS_DIR } from './build_seed_parts.mjs'
import fs from 'fs'
let pass = 0, fail = 0
const ok = (label, cond, detail = '') => { if (cond) { pass++; console.log('  pass  ' + label) } else { fail++; console.log('**FAIL  ' + label + (detail ? ': ' + detail : '')) } }

console.log('-- the parts match 006')
const { parts, helper, lines, starts } = buildSeedParts()
const onDisk = fs.readdirSync(PARTS_DIR).filter(f => /^006[a-z]_.*\.sql$/.test(f)).sort()
ok('the same parts are on disk (else run: node supabase/tests/build_seed_parts.mjs)', JSON.stringify(onDisk) === JSON.stringify(parts.map(p => p[0])), onDisk.join(', '))
ok('every part on disk is current', parts.every(([f, t]) => fs.existsSync(PARTS_DIR + f) && fs.readFileSync(PARTS_DIR + f, 'utf8') === t),
   parts.filter(([f, t]) => !fs.existsSync(PARTS_DIR + f) || fs.readFileSync(PARTS_DIR + f, 'utf8') !== t).map(p => p[0]).join(', '))
ok('every part creates its own pg_temp.demo()', parts.every(([, t]) => t.includes(helper)))
// Put the parts' section text back together: it must be 006 from the first section on, line for line
const rejoined = parts.slice(1).map(([, t]) => t.slice(t.indexOf(helper) + helper.length).replace(/^\n\n/, '')).join('\n').replace(/\n+$/, '')
ok('the parts, put back together, are exactly 006 (no line lost, changed or reordered)', rejoined === lines.slice(starts[0]).join('\n').replace(/\n+$/, ''))
ok('nothing in 006 outside the sections except the header and helper',
   lines.slice(0, starts[0]).filter(l => l.trim() && !l.startsWith('--')).join('\n') === helper)

console.log('-- running the parts one at a time, each in a fresh session')
const db = await setup(['001_core.sql', '002_access.sql', '003_modules.sql', '004_elections.sql', '005_storage.sql'])
await db.exec(fs.readFileSync(seedParts()[0], 'utf8'))
await db.exec('discard temp')
let gone = false
try { await db.query('select pg_temp.demo(1)') } catch { gone = true }
ok('"discard temp" really removes pg_temp.demo() between parts (so each part is tested on its own)', gone)
for (const p of seedParts()) { await db.exec('discard temp'); await runFile(db, p, 'seed_parts/' + p.split(/[\\/]/).pop()) }

const ref = await setup(['001_core.sql', '002_access.sql', '003_modules.sql', '004_elections.sql', '005_storage.sql', '006_seed_demo.sql'])
const tables = (await db.query(`select tablename from pg_tables where schemaname = 'public' order by 1`)).rows.map(r => r.tablename)
const counts = async d => { const o = {}; for (const t of tables) o[t] = (await d.query(`select count(*)::int as n from public.${t}`)).rows[0].n; return o }
const a = await counts(db), b = await counts(ref)
const diff = tables.filter(t => a[t] !== b[t]).map(t => `${t}: parts ${a[t]}, 006 ${b[t]}`)
ok(`same row count as 006 in all ${tables.length} tables`, diff.length === 0, diff.join('; '))
// Same demo rows, by id, in every table with a uuid id
const idTables = (await db.query(`select table_name from information_schema.columns where table_schema = 'public' and column_name = 'id' and data_type = 'uuid' order by 1`)).rows.map(r => r.table_name)
const ids = async d => { const o = []; for (const t of idTables) o.push(t + ':' + (await d.query(`select coalesce(string_agg(id::text, ',' order by id), '') as s from public.${t} where id::text like '00000000-de00-%'`)).rows[0].s); return o.join('|') }
ok('same demo rows (by id) as 006', (await ids(db)) === (await ids(ref)))
ok('access log left clean, as with 006', a.access_log === 0)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
