// 007_meeting_rights.sql: only the Secretariat, admins, super admins and committee leads create meetings.
// Shapers read meetings and tick off their own action items; the Impact Office edits but doesn't create.
import { setup, SCHEMA, runFile, migration } from './run.mjs'
const db = await setup(SCHEMA)
let pass = 0, fail = 0
const P = {}
async function person(key, name, role, comms = []) {
  const u = (await db.query(`insert into auth.users (email, email_confirmed_at) values ($1, null) returning id`, [key + '@x.ng'])).rows[0].id
  const p = (await db.query(`insert into public.profiles (full_name, workspace_role) values ($1, $2) returning id`, [name, role])).rows[0].id
  await db.query(`insert into public.profile_contacts (profile_id, email) values ($1, $2)`, [p, key + '@x.ng'])
  await db.query(`update auth.users set email_confirmed_at = now() where id = $1`, [u])
  for (const [slug, r] of comms)
    await db.query(`insert into public.committee_memberships (profile_id, committee_id, role) select $1, id, $3 from public.committees where slug = $2`, [p, slug, r])
  P[key] = { u, p }
}
async function as(key, sql, params = []) {
  await db.exec('begin')
  try {
    await db.exec(`set local role authenticated`)
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [P[key].u])
    const r = await db.query(sql, params)
    await db.exec('commit'); return r
  } catch (e) { await db.exec('rollback'); throw e }
}
async function ok(label, fn, check) {
  try { const r = await fn(); if (check && !check(r)) throw new Error('check failed: ' + JSON.stringify(r.rows ?? r)); pass++; console.log('  pass  ' + label) }
  catch (e) { fail++; console.log('**FAIL  ' + label + ' -> ' + e.message) }
}
async function denied(label, fn, check) {
  try { const r = await fn(); if (check && check(r)) { pass++; console.log('  pass  ' + label + ' (no rows)'); return } fail++; console.log('**FAIL  ' + label + ' -> was allowed: ' + JSON.stringify(r.rows)) }
  catch (e) { pass++; console.log('  pass  ' + label + ' (' + e.message.slice(0, 80) + ')') }
}
const none = r => r.rows.length === 0 || r.affectedRows === 0
const one = r => r.rows.length === 1
const addMeeting = (key, committee = null) =>
  as(key, `insert into public.meetings (title, held_on, committee_id) values ('Test meeting', '2026-12-20', $1) returning id`, [committee])

await person('solape', 'Super Admin', 'super_admin')
await person('pauline', 'Admin', 'admin')
await person('glory', 'Secretariat Member', 'shaper', [['secretariat', 'member']])
await person('ifechi', 'Climate Lead', 'shaper', [['climate-environment', 'lead']])
await person('funmi', 'Impact Office Member', 'shaper', [['impact-office', 'member']])
await person('olamide', 'Plain Shaper', 'shaper', [['communications', 'member']])
await person('emmanuel', 'Another Shaper', 'shaper')
const committee = async slug => (await db.query(`select id from public.committees where slug = $1`, [slug])).rows[0].id
const climate = await committee('climate-environment')
const comms = await committee('communications')

console.log('-- the permissions table')
await ok('Shapers: view on meetings', () => db.query(`select level from public.access_matrix where role_key = 'shaper' and area = 'meetings'`), r => r.rows[0].level === 'view')
await ok('Impact Office: update on meetings', () => db.query(`select level from public.access_matrix where role_key = 'committee:impact-office' and area = 'meetings'`), r => r.rows[0].level === 'update')
await ok('nobody else changed: Secretariat full, admin manage, leads team', () => db.query(`select string_agg(level, '/' order by role_key) as l from public.access_matrix where area = 'meetings' and role_key in ('committee:secretariat', 'admin', 'lead')`), r => r.rows[0].l === 'manage/full/team')
await denied('the level list still refuses made-up levels', () => db.query(`insert into public.access_matrix values ('shaper', 'settings', 'bogus')`))

console.log('-- who can create a meeting')
let hubMeeting, climateMeeting
await ok('super admin creates a hub-wide meeting', () => addMeeting('solape'), one)
await ok('admin creates a hub-wide meeting', () => addMeeting('pauline'), one)
await ok('Secretariat member creates a hub-wide meeting', async () => { const r = await addMeeting('glory'); hubMeeting = r.rows[0].id; return r }, one)
await ok('lead creates a meeting for their committee', async () => { const r = await addMeeting('ifechi', climate); climateMeeting = r.rows[0].id; return r }, one)
await denied('lead cannot create a hub-wide meeting', () => addMeeting('ifechi'))
await denied('lead cannot create a meeting for another committee', () => addMeeting('ifechi', comms))
await denied('Shaper cannot create a hub-wide meeting', () => addMeeting('olamide'))
await denied('Shaper cannot create a meeting for their committee', () => addMeeting('olamide', comms))
await denied('Impact Office member cannot create a meeting', () => addMeeting('funmi'))

console.log('-- what the Impact Office can still do')
await ok('Impact Office member edits an existing meeting', () => as('funmi', `update public.meetings set notes = 'Updated' where id = $1 returning id`, [hubMeeting]), one)
await ok('Impact Office member records a decision', () => as('funmi', `insert into public.meeting_decisions (meeting_id, decided_on, body) values ($1, '2026-12-20', 'Test') returning id`, [hubMeeting]), one)
await denied('Impact Office member cannot delete a meeting', () => as('funmi', `update public.meetings set deleted_at = now() where id = $1 returning id`, [hubMeeting]), none)

console.log('-- Shapers and action items')
let olamideTask, emmanuelTask
await ok('Secretariat adds an action item owned by a Shaper', async () => { const r = await as('glory', `insert into public.tasks (title, meeting_id, assignee_id, due_on) values ('Book venue', $1, $2, '2026-12-27') returning id`, [hubMeeting, P.olamide.p]); olamideTask = r.rows[0].id; return r }, one)
await ok('...and one owned by another Shaper', async () => { const r = await as('glory', `insert into public.tasks (title, meeting_id, assignee_id) values ('Send minutes', $1, $2) returning id`, [hubMeeting, P.emmanuel.p]); emmanuelTask = r.rows[0].id; return r }, one)
await ok('Shaper still sees every meeting', () => as('olamide', `select id from public.meetings`), r => r.rows.length === 4)
await ok('Shaper ticks off their own action item', () => as('olamide', `update public.tasks set status = 'done' where id = $1 returning status`, [olamideTask]), r => r.rows[0]?.status === 'done')
await ok('...and reopens it', () => as('olamide', `update public.tasks set status = 'open' where id = $1 returning status`, [olamideTask]), r => r.rows[0]?.status === 'open')
await denied("Shaper cannot tick off someone else's action item", () => as('olamide', `update public.tasks set status = 'done' where id = $1 returning id`, [emmanuelTask]), none)
await denied('Shaper cannot add an action item to a meeting, even for themselves', () => as('olamide', `insert into public.tasks (title, meeting_id, assignee_id) values ('Mine', $1, $2)`, [hubMeeting, P.olamide.p]))
await denied('Shaper cannot edit a meeting', () => as('olamide', `update public.meetings set notes = 'x' where id = $1 returning id`, [hubMeeting]), none)
await denied('Shaper cannot record a decision', () => as('olamide', `insert into public.meeting_decisions (meeting_id, decided_on, body) values ($1, '2026-12-20', 'x')`, [hubMeeting]))
await denied("lead cannot edit another committee's or a hub-wide meeting", () => as('ifechi', `update public.meetings set notes = 'x' where id = $1 returning id`, [hubMeeting]), none)
await ok('lead edits their committee meeting', () => as('ifechi', `update public.meetings set notes = 'x' where id = $1 returning id`, [climateMeeting]), one)

console.log('-- the note-taker')
await ok('Secretariat makes a Shaper the note-taker', () => as('glory', `update public.meetings set notes_by = $2 where id = $1 returning id`, [hubMeeting, P.olamide.p]), one)
await ok('the note-taker can update that meeting', () => as('olamide', `update public.meetings set notes = 'Minutes' where id = $1 returning id`, [hubMeeting]), one)
await ok('...and add action items to it', () => as('olamide', `insert into public.tasks (title, meeting_id, assignee_id) values ('Follow up', $1, $2) returning id`, [hubMeeting, P.emmanuel.p]), one)

console.log('-- running 007 again changes nothing')
await runFile(db, migration('007_meeting_rights.sql'), '007_meeting_rights.sql (second run)')
await ok('levels unchanged', () => db.query(`select string_agg(role_key || '=' || level, ',' order by role_key) as l from public.access_matrix where role_key in ('shaper', 'committee:impact-office') and area = 'meetings'`), r => r.rows[0].l === 'committee:impact-office=update,shaper=view')

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
