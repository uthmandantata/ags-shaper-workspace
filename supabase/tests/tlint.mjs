// Lint every function 001-005 create. A test only finds a bad table name if it
// happens to run that exact line; this reads every line of every function body,
// including branches no test reaches.
import { setup } from './run.mjs'
import { unqualifiedRelations } from './sqllex.mjs'
const db = await setup(['001_core.sql', '002_access.sql', '003_modules.sql', '004_elections.sql', '005_storage.sql'])
let pass = 0, fail = 0
const fns = (await db.query(`
  select p.oid::regprocedure::text as sig, l.lanname as lang, p.prosrc as src, coalesce(array_to_string(p.proconfig, ','), '') as config
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang
  where n.nspname = 'public' and l.lanname in ('sql', 'plpgsql') order by 1`)).rows

console.log(`-- ${fns.length} functions in public`)
const noPath = fns.filter(f => !/(^|,)search_path=("")?(,|$)/.test(f.config))
if (noPath.length) { fail++; console.log('**FAIL  functions without search_path = \'\': ' + noPath.map(f => f.sig).join(', ')) }
else { pass++; console.log('  pass  every function has search_path = \'\', so every table must be written as schema.table') }

const bad = []
for (const f of fns) for (const r of unqualifiedRelations(f.src)) bad.push(`${f.sig} body line ${r.line}: "${r.after} ${r.name}"`)
if (bad.length) { fail++; console.log('**FAIL  unqualified table names (a stray word, or a missing "public."):\n          ' + bad.join('\n          ')) }
else { pass++; console.log('  pass  no unqualified table names in any function body') }

// The lint itself: it must catch the bug class, and not flag normal code
const lint = (src) => unqualifiedRelations(src).map(r => r.after + ' ' + r.name).join(', ')
const cases = [
  ['stray word as a table', `begin select 1 into v from the profiles p; end`, 'from the'],
  ['comment that lost its --', `begin\n  insert into the access log values (1);\nend`, 'into the'],
  ['join on a stray word', `select 1 from public.a x join the b on true`, 'join the'],
  ['inside dynamic SQL', `begin execute $q$delete from the trash$q$; end`, 'from the'],
  ['missing schema', `select count(*) from profiles`, 'from profiles'],
  ['schema-qualified table is fine', `select 1 from public.profiles p join public.committees c on true`, ''],
  ['select ... into a variable is fine', `begin select id into v_id from public.profiles; end`, ''],
  ['is distinct from is fine', `begin if new.a is distinct from old.a then null; end if; end`, ''],
  ['extract / trim ... from is fine', `select extract(year from now()), trim(both '.' from x)`, ''],
  ['CTEs and temp tables are fine', `with x as (select 1) select * from x; create temporary table seal_b as select 1; select * from seal_b`, ''],
  ['set-returning functions are fine', `select * from unnest(array[1]) u join jsonb_array_elements(j) e on true`, ''],
  ['for update / on conflict do update are fine', `select 1 from public.a for update; insert into public.a values (1) on conflict do update set b = 1`, ''],
  ['comments and strings are ignored', `-- from the trash\nselect 'from the trash' /* join the b */`, ''],
]
for (const [label, src, want] of cases) {
  const got = lint(src)
  if (got === want) { pass++; console.log(`  pass  lint: ${label}`) } else { fail++; console.log(`**FAIL  lint: ${label}: got "${got}", want "${want}"`) }
}
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
