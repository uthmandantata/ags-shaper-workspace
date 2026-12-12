// Splits the 006i section of 006 (handover) into one file per statement, and writes a
// read-only check that runs all five statements, reports which one fails and its full
// error context, then undoes them. Both are generated from 006, so they can't drift:
//   supabase/seed_parts/006i/006i1_... to 006i5_...
//   supabase/patches/check_006i.sql
// Run again whenever 001-006 change:  node supabase/tests/build_006i.mjs
// (t006i.mjs fails if these files are out of date.)
import { setup, seedParts } from './run.mjs'
import { buildSeedParts } from './build_seed_parts.mjs'
import fs from 'fs'
import { fileURLToPath } from 'url'

export const SPLIT_DIR = fileURLToPath(new URL('../seed_parts/006i/', import.meta.url))
export const CHECK_006I = fileURLToPath(new URL('../patches/check_006i.sql', import.meta.url))

// [file, how the statement starts, what it does] in the order they appear in 006
export const STATEMENTS = [
  ['006i1_handover_notes.sql',     'insert into public.handover_notes',     'Inserts the 9 handover notes. Fills hub_year from its default, public.current_hub_year().'],
  ['006i2_handover_completed.sql', 'update public.handover_notes',          'Stamps completed_at on the finished notes. Fires the trigger guard_handover_note.'],
  ['006i3_hub_accounts.sql',       'insert into public.hub_accounts',       'Inserts the 6 hub accounts. Reads leadership_roles.'],
  ['006i4_hub_account_access.sql', 'insert into public.hub_account_access', 'Inserts who has access to each account. Checks the "one of person or role" rule.'],
  ['006i5_handover_season.sql',    'update public.workspace_settings',      'Starts the handover season. Fires touch_updated_at (log_hub_year_change should not fire).'],
]
// The tables 006i reads or writes, plus access_log (log_hub_year_change writes to it)
export const TABLES = ['access_log', 'handover_notes', 'hub_account_access', 'hub_accounts', 'leadership_roles', 'workspace_settings']

// Every column, constraint, trigger, policy, rule and dependent view on TABLES, as text that
// compares the same on any database. Runs with search_path = '' so every name has its schema.
const OBJECTS_FN = `create or replace function pg_temp.objects_006i()
returns table (tbl text, kind text, name text, def text)
language sql stable set search_path = ''
as $f$
  with t as (
    select c.oid, c.relname::text as tbl from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relname = any (array[${TABLES.map(t => `'${t}'`).join(', ')}])
  )
  select t.tbl, 'table', t.tbl,
         format('kind %s, row level security %s, forced %s', c.relkind, c.relrowsecurity, c.relforcerowsecurity)
  from t join pg_class c on c.oid = t.oid
  union all
  select t.tbl, 'column', a.attname::text,
         format_type(a.atttypid, a.atttypmod)
         || case when a.attnotnull then ' not null' else '' end
         || case when a.attgenerated <> '' then ' generated always as (' || pg_get_expr(d.adbin, d.adrelid) || ') stored'
                 when d.adbin is not null then ' default ' || pg_get_expr(d.adbin, d.adrelid) else '' end
         || case when a.attidentity <> '' then ' identity ' || a.attidentity::text else '' end
  from t join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  union all
  select t.tbl, 'constraint', k.conname::text, pg_get_constraintdef(k.oid)
  from t join pg_constraint k on k.conrelid = t.oid and k.contype <> 'n'
  union all
  select t.tbl, 'trigger', g.tgname::text, pg_get_triggerdef(g.oid) || case g.tgenabled when 'D' then ' (disabled)' else '' end
  from t join pg_trigger g on g.tgrelid = t.oid and not g.tgisinternal
  union all
  select t.tbl, 'policy', p.polname::text,
         format('%s for %s to %s using (%s) with check (%s)',
                case when p.polpermissive then 'permissive' else 'restrictive' end, p.polcmd,
                array_to_string(array(select case when r = 0 then 'public' else pg_get_userbyid(r)::text end
                                      from unnest(p.polroles) r order by 1), ','),
                coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'))
  from t join pg_policy p on p.polrelid = t.oid
  union all
  select t.tbl, 'rule', r.rulename::text, pg_get_ruledef(r.oid)
  from t join pg_rewrite r on r.ev_class = t.oid and r.rulename <> '_RETURN'
  union all
  select distinct t.tbl, 'view', v.oid::regclass::text, 'reads this table'
  from t join pg_depend dp on dp.refobjid = t.oid and dp.classid = 'pg_rewrite'::regclass
  join pg_rewrite r on r.oid = dp.objid join pg_class v on v.oid = r.ev_class and v.oid <> t.oid
  union all
  select distinct t.tbl, 'domain check', format('%s: %s', a.atttypid::regtype, k.conname), pg_get_constraintdef(k.oid)
  from t join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
  join pg_constraint k on k.contypid = a.atttypid
$f$;`

const q = s => `'${String(s).replace(/'/g, "''")}'`

export function splitStatements() {
  const { parts, helper, sectionBodies } = buildSeedParts()
  const k = parts.findIndex(([f]) => f === '006i_handover.sql')
  if (k < 1) throw new Error('006i_handover.sql not found in build_seed_parts.mjs')
  const section = sectionBodies[k - 1].replace(/\n+$/, '')
  const chunks = section.split(/\n[ \t]*\n/)
  if (chunks.length !== STATEMENTS.length) throw new Error(`006i has ${chunks.length} statements, expected ${STATEMENTS.length}: update STATEMENTS in build_006i.mjs`)
  chunks.forEach((c, i) => {
    const first = c.split('\n').find(l => l.trim() && !l.trim().startsWith('--'))
    if (!first.startsWith(STATEMENTS[i][1]) || !c.trimEnd().endsWith(';'))
      throw new Error(`006i statement ${i + 1} should start with "${STATEMENTS[i][1]}" and end with ";": update STATEMENTS in build_006i.mjs`)
  })
  return { section, chunks, helper }
}

export async function build006i() {
  const { section, chunks, helper } = splitStatements()
  const n = STATEMENTS.length

  const files = STATEMENTS.map(([file, , what], i) => [file, `-- =====================================================================
-- ${file}: statement ${i + 1} of ${n} of 006i_handover.sql
-- ${what}
--
-- These ${n} files are 006i_handover.sql with one statement each, to see which
-- statement fails. Use them instead of 006i, in order, one at a time, after 006h
-- and before 006j. Each file is saved as soon as it works: do not run it again
-- after that, and do not run 006i_handover.sql once you have used these.
-- If a file fails, nothing from it is saved: run the same file again once the
-- problem is fixed.${i === 1 ? `
-- Needs 006i1 (it updates the notes 006i1 inserts).` : i === 3 ? `
-- Needs 006i3 (the accounts it gives access to).` : ''}
-- To try all ${n} without saving anything, run patches/check_006i.sql instead.
-- Generated from 006_seed_demo.sql by supabase/tests/build_006i.mjs.
-- Do not edit by hand.
-- =====================================================================

${helper}

${chunks[i].replace(/^\n+/, '')}
`])

  // Expected objects and row counts, from a database built from the files
  const db = await setup(['001_core.sql', '002_access.sql', '003_modules.sql', '004_elections.sql', '005_storage.sql'])
  for (const p of seedParts()) {
    if (p.endsWith('006i_handover.sql')) break
    await db.exec('discard temp'); await db.exec(fs.readFileSync(p, 'utf8'))
  }
  await db.exec(OBJECTS_FN)
  const objects = (await db.query(`select * from pg_temp.objects_006i() order by 1, 2, 3`)).rows
  const counts = []
  for (const c of chunks) counts.push((await db.query(c)).affectedRows)
  await db.close()

  const steps = chunks.map((c, i) => `    v_step := ${i + 1};
${c.replace(/^\n+/, '').replace(/^/gm, '    ')}
    get diagnostics v_rows = row_count;
    v_counts := v_counts || v_rows;`).join('\n\n')
  if (/\$trace\$/.test(steps)) throw new Error('006i contains $trace$')

  const check = `-- =====================================================================
-- check_006i.sql: find which statement of 006i_handover.sql fails, and why.
-- Saves nothing: paste it into the SQL editor and run it, after 006h.
--
-- It runs the ${n} statements of 006i in order, exactly as 006 has them, then
-- undoes them, so it can be run any number of times. The result shows:
--   statement 1-${n}       ok (with row counts), FAILED, or not run. A failure
--                        shows the full error, including the CONTEXT (which
--                        function and line raised it) that the SQL editor
--                        does not show.
--   not in the files /   columns, defaults, generated columns, constraints,
--   differs / missing    triggers, policies, rules and views on the ${TABLES.length}
--                        tables 006i touches that do not match 001-005
--   uses "the" as a      any function, in any schema, with "from the",
--   table name           "into the", "update the"... outside a comment
--   info                 who you are running as, and row level security
-- The only thing it creates is a temporary table and two temporary functions,
-- which go away when the session ends.
-- Generated from 001-006 by supabase/tests/build_006i.mjs. Do not edit by hand.
-- =====================================================================

${helper}

${OBJECTS_FN}

drop table if exists pg_temp.trace_006i;
create temporary table trace_006i (step integer, result text, detail text);

do $trace$
declare
  v_step    integer := 0;
  v_rows    bigint;
  v_counts  bigint[] := '{}';
  v_done    boolean := false;
  v_state   text;
  v_message text;
  v_detail  text;
  v_hint    text;
  v_context text;
  v_expect  bigint[] := array[${counts.join(', ')}];
  v_what    text[] := array[${STATEMENTS.map(s => q(s[1])).join(', ')}];
begin
  begin
${steps}

    v_done := true;
    raise exception 'undo';  -- every statement worked: throw away what they did
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail,
                            v_hint = pg_exception_hint, v_context = pg_exception_context;
  end;
  for i in 1 .. ${n} loop
    insert into pg_temp.trace_006i values (i,
      case when i < v_step or v_done then
             case when v_counts[i] = v_expect[i] then format('ok, %s rows', v_counts[i])
                  else format('ok, but %s rows (the files give %s)', v_counts[i], v_expect[i]) end
           when i = v_step then 'FAILED'
           else 'not run' end,
      case when i = v_step and not v_done then
             concat_ws(E'\\n', 'ERROR: ' || v_state || ': ' || v_message, 'DETAIL: ' || nullif(v_detail, ''),
                       'HINT: ' || nullif(v_hint, ''), 'CONTEXT: ' || nullif(v_context, ''))
           else v_what[i] || ' ...' end);
  end loop;
end;
$trace$;

with expected (tbl, kind, name, def) as (
  values
${objects.map(o => `    (${q(o.tbl)}, ${q(o.kind)}, ${q(o.name)}, ${q(o.def)})`).join(',\n')}
),
live as (select * from pg_temp.objects_006i()),
compared as (
  select case when e.name is null then 'not in the files' when l.name is null then 'missing' else 'differs' end as status,
         coalesce(l.tbl, e.tbl) as tbl, coalesce(l.kind, e.kind) as kind, coalesce(l.name, e.name) as name,
         concat_ws(E'\\n', 'here:  ' || l.def, 'files: ' || e.def) as detail
  from live l full join expected e on e.tbl = l.tbl and e.kind = l.kind and e.name = l.name
  where l.def is distinct from e.def
),
the_lines as (
  select format('%s.%s(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)) as fn,
         format('line %s: %s', l.no, trim(l.line)) as line, l.no
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  join pg_language lang on lang.oid = p.prolang and lang.lanname in ('sql', 'plpgsql')
  cross join lateral regexp_split_to_table(replace(p.prosrc, E'\\r', ''), E'\\n') with ordinality l (line, no)
  cross join lateral (select regexp_replace(regexp_replace(l.line, '''[^'']*''', '', 'g'), '--.*$', '') as code) c
  where n.nspname not in ('pg_catalog', 'information_schema')
    and (c.code ~* '\\m(from|join|into|update|table|only)\\s+"?the"?(\\s|$|[,;()])' or c.code ~* '^\\s*"?the"?\\s')
)
select section, status, detail from (
  select 0 as o, step as o2, 'statement ' || step as section, result as status, detail from pg_temp.trace_006i
  union all
  select 1, 0, kind || ' ' || tbl || '.' || name, status, detail from compared
  union all
  select 1, 1, 'objects', 'all ${objects.length} match the files',
         'Columns, defaults, constraints, triggers, policies, rules and views on ${TABLES.join(', ')}.'
  where not exists (select 1 from compared)
  union all
  select 2, 0, 'function ' || fn, 'uses "the" as a table name', string_agg(line, E'\\n' order by no) from the_lines group by fn
  union all
  select 3, 0, 'info', 'session',
         format('current_user %s, session_user %s, superuser %s, bypasses row level security %s, search_path %s, %s',
                current_user, session_user, r.rolsuper, r.rolbypassrls, current_setting('search_path'), split_part(version(), ' on ', 1))
  from pg_roles r where r.rolname = current_user
  union all
  select 3, 1, 'info', 'table ' || c.relname,
         format('owner %s, row level security %s, forced %s, applies to you: %s', pg_get_userbyid(c.relowner),
                c.relrowsecurity, c.relforcerowsecurity,
                c.relrowsecurity and not r.rolsuper and not r.rolbypassrls
                and (c.relforcerowsecurity or not pg_has_role(current_user, c.relowner, 'usage')))
  from pg_class c cross join pg_roles r
  where r.rolname = current_user and c.relnamespace = 'public'::regnamespace
    and c.relname = any (array[${TABLES.map(t => `'${t}'`).join(', ')}])
) x
order by o, o2, section, status;
`
  return { files, check, section, chunks, objects, counts }
}

if (fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const { files, check } = await build006i()
  fs.mkdirSync(SPLIT_DIR, { recursive: true })
  for (const f of fs.readdirSync(SPLIT_DIR)) if (/\.sql$/.test(f) && !files.some(([n]) => n === f)) fs.unlinkSync(SPLIT_DIR + f)
  for (const [f, t] of files) fs.writeFileSync(SPLIT_DIR + f, t)
  fs.writeFileSync(CHECK_006I, check)
  console.log(`wrote ${files.length} files to ${SPLIT_DIR} and ${CHECK_006I}`)
}
