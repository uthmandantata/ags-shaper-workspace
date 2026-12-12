import { setup } from './run.mjs'
import fs from 'fs'
const db = await setup(['001_core.sql', '002_access.sql', '003_modules.sql', '004_elections.sql', '005_storage.sql', '006_seed_demo.sql'])
let pass = 0, fail = 0
const check = async (label, sql, want, params = []) => {
  try { const r = await db.query(sql, params); const got = Object.values(r.rows[0] ?? {})[0]; if (String(got) === String(want)) { pass++; console.log('  pass  ' + label + ' = ' + got) } else { fail++; console.log('**FAIL  ' + label + ': got ' + got + ', want ' + want) } }
  catch (e) { fail++; console.log('**FAIL  ' + label + ': ' + e.message) }
}
const demo = n => '00000000-de00-4000-8000-' + String(n).padStart(12, '0')
await db.query(`insert into public.profiles (id, full_name, workspace_role) values ('${demo(99)}', 'Test Shaper', 'shaper')`)
// Give three demo members a login so we can act as them
for (const [n, email] of [[1, 'solape@t'], [2, 'uthman@t'], [10, 'maxwell@t'], [12, 'esther@t'], [16, 'onyinye@t'], [99, 'plain@t'], [21, 'olamide@t'], [4, 'pauline@t']]) {
  const u = (await db.query(`insert into auth.users (email) values ($1) returning id`, [email])).rows[0].id
  await db.query(`update public.profiles set user_id = $1 where id = $2`, [u, demo(n)])
}
const as = async (n, sql) => {
  const uid = (await db.query(`select user_id::text as u from public.profiles where id = $1`, [demo(n)])).rows[0].u
  await db.exec('begin'); await db.exec('set local role authenticated')
  await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid])
  try { return Object.values((await db.query(sql)).rows[0] ?? {})[0] } finally { await db.exec('rollback') }
}
const checkAs = async (label, n, sql, want) => { try { const got = await as(n, sql); if (String(got) === String(want)) { pass++; console.log('  pass  ' + label + ' = ' + got) } else { fail++; console.log('**FAIL  ' + label + ': got ' + got + ', want ' + want) } } catch (e) { fail++; console.log('**FAIL  ' + label + ': ' + e.message) } }

console.log('-- seeded rows')
await check('members (35 seeded + 1 test)', `select count(*) from public.profiles`, 36)
await check('workspace roles 3 super admins / 3 admins / 29 Shapers', `select string_agg(n::text, '/' order by r) from (select workspace_role r, count(*) n from public.profiles where id::text like '00000000-de00-%' and id <> '${demo(99)}' group by 1) x`, '3/3/29')
await check('made-up emails, all at demo.invalid', `select count(*) from public.profile_contacts where email like '%@demo.invalid'`, 35)
await check('every seeded member has at least one committee role', `select count(*) from public.profiles p where p.id::text like '00000000-de00-%' and p.id <> '${demo(99)}' and not exists (select 1 from public.committee_memberships m where m.profile_id = p.id)`, 0)
await check('Titilayo headline', `select headline from public.profiles where full_name = 'Titilayo Olaniyan'`, 'Co-Lead, Impact Office · Co-Lead, Shaping Politics')
await check('Saraya headline', `select headline from public.profiles where full_name = 'Saraya Yaduma'`, 'Impact Officer')
await check('no placeholder committees left', `select count(*) from public.committees where name like '[%'`, 0)
await check('committee roles (every line of members.md)', `select count(*) from public.committee_memberships`, 50)
await check('projects', `select count(*) from public.projects`, 10)
await check('active projects', `select count(*) from public.projects where stage = 'active'`, 4)
await check('meetings', `select count(*) from public.meetings`, 5)
await check('decisions D12-D16, next number 17', `select nextval(pg_get_serial_sequence('public.meeting_decisions', 'number'))`, 17)
await check('overdue actions from the Nov GM (as of 11 Dec)', `select count(*) from public.tasks where meeting_id = '${demo(301)}' and status = 'open' and due_on < '2026-12-11'`, 2)
await check('events, each with a check-in code', `select count(*) from public.events e join public.event_check_in_codes c on c.event_id = e.id`, 9)
await check('website resources live', `select count(*) from public.website_resources where status = 'live' and deleted_at is null`, 5)
await check('website resources in the trash', `select count(*) from public.website_resources where deleted_at is not null`, 1)
await check('verified impact results', `select count(*) from public.impact_measures where status = 'verified'`, 7)
await check('handover notes done (4 of 9)', `select count(*) || ' of ' || (select count(*) from public.handover_notes) from public.handover_notes where status = 'done'`, '4 of 9')
await check('partners', `select count(*) from public.partners`, 5)
await check('hub account access rows', `select count(*) from public.hub_account_access`, 12)
await check('access log left clean', `select count(*) from public.access_log`, 0)

console.log('-- rules on the seeded data')
await checkAs('Curator (super admin) sees all 10 projects', 1, `select count(*) from public.projects`, 10)
await checkAs('Curator sees the trashed resource', 1, `select count(*) from public.website_resources where deleted_at is not null`, 1)
await checkAs('Secretariat member sees no trashed resource', 12, `select count(*) from public.website_resources where deleted_at is not null`, 0)
await checkAs('Secretariat member sees live resources only (5)', 12, `select count(*) from public.website_resources`, 5)
await checkAs('Communications sees its newsletter draft too', 10, `select count(*) from public.website_resources where status = 'draft' and deleted_at is null`, 1)
await checkAs('Secretariat (view) sees partners', 12, `select count(*) from public.partners`, 5)
await checkAs('Recruitment Chair counts as a lead: lead rights give view', 16, `select count(*) from public.partners`, 5)
await checkAs('plain Shaper with no committee sees no partners', 99, `select count(*) from public.partners`, 0)
await checkAs('plain Shaper sees no draft resources', 99, `select count(*) from public.website_resources where status <> 'live'`, 0)
await checkAs('Communications member (not a lead) sees no handover notes', 21, `select count(*) from public.handover_notes`, 0)
await checkAs('Tech lead sees his own handover note content', 2, `select array_length(open_items, 1) from public.handover_notes where holder_id = '${demo(2)}'`, 3)
await checkAs('Olamide sees her three tasks', 21, `select count(*) from public.tasks where assignee_id = '${demo(21)}' and status = 'open'`, 3)
await checkAs('Olamide is going to the planning call', 21, `select response from public.event_rsvps where profile_id = '${demo(21)}'`, 'going')
await checkAs('handover season found every role holder from members.md', 1, `select count(*) from public.handover_notes where holder_id is not null`, 9)
await checkAs('Super admin Uthman sees the recruitment intake', 2, `select count(*) from public.recruitment_intakes`, 1)

console.log('-- remove_demo_data.sql')
try { await db.exec(fs.readFileSync(new URL('../remove_demo_data.sql', import.meta.url), 'utf8')); pass++; console.log('  pass  removal script ran') } catch (e) { fail++; console.log('**FAIL  removal script: ' + e.message) }
const tables = (await db.query(`select table_name from information_schema.columns where table_schema = 'public' and column_name = 'id' and data_type = 'uuid'`)).rows.map(r => r.table_name)
let left = 0
for (const t of tables) left += +(await db.query(`select count(*) as n from public.${t} where id::text like '00000000-de00-%'`)).rows[0].n
if (left === 0) { pass++; console.log(`  pass  no demo rows left in ${tables.length} tables`) } else { fail++; console.log('**FAIL  demo rows left: ' + left) }
await check('committees and folders kept', `select (select count(*) from public.committees) || '/' || (select count(*) from public.knowledge_folders)`, '19/7')
await check('access log still empty', `select count(*) from public.access_log`, 0)
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
