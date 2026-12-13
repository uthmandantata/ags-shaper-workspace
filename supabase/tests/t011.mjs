// 011_partners.sql and the Partners page: who sees, adds, edits and deletes partners, who logs contacts and sets
// follow-ups (the relationship owner, even with "view" or no rights), and the owner's overdue follow-ups for Home
import { setup, SCHEMA, runFile, migration } from './run.mjs'
// 001-011 only: 013 lets owners change the stage too (t013.mjs)
const db = await setup(SCHEMA.slice(0, SCHEMA.indexOf('011_partners.sql') + 1))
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
    if (key === 'anon') await db.exec(`set local role anon`)
    else { await db.exec(`set local role authenticated`); await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [P[key].u]) }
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

await person('uthman', 'Super Admin', 'super_admin')
await person('pauline', 'Admin', 'admin')
await person('funmi', 'Grants Member', 'shaper', [['grants-partnerships', 'member']])
await person('andikan', 'Legal Member', 'shaper', [['legal', 'member']])
await person('maxwell', 'Communications Member', 'shaper', [['communications', 'member']])
await person('nelson', 'Impact Office Lead', 'shaper', [['impact-office', 'lead']])
await person('ifechi', 'Climate Lead', 'shaper', [['climate-environment', 'lead']])
await person('onyinye', 'Recruitment Member', 'shaper', [['recruitment', 'member']])
await person('emmanuel', 'Plain Shaper owner', 'shaper')
await person('ada', 'Plain Shaper', 'shaper')
await person('alum', 'Alum', 'alumni')

const add = (key, name, owner, due = null, stage = 'prospect') =>
  as(key, `insert into public.partners (name, stage, owner_id, next_step, next_step_due, main_contact_name, main_contact_email)
           values ($1, $2, $3, 'Intro call', $4, 'Dr A. Bello', 'bello@example.org') returning id, name, owner_id`,
     [name, stage, owner ? P[owner].p : null, due])
const names = async key => (await as(key, `select name from public.partners where deleted_at is null order by name`)).rows.map(r => r.name).join(',')
const log = (key, partner, summary = 'Called them', kind = 'call') =>
  as(key, `insert into public.partner_interactions (partner_id, happened_on, kind, summary) values ($1, current_date, $2, $3) returning id, logged_by`, [partner, kind, summary])

console.log('-- who adds partners')
let hospital, wipo, school, retreat
await ok('an admin adds a partner', async () => { const r = await add('pauline', 'National Hospital', 'nelson', '2026-01-12', 'active'); hospital = r.rows[0].id; return r }, one)
await ok('Grants & Partnerships adds a partner', async () => { const r = await add('funmi', 'WIPO', 'nelson', '2020-01-01', 'active'); wipo = r.rows[0].id; return r }, one)
await ok('Legal adds a partner', async () => { const r = await add('andikan', 'Primary School', 'emmanuel', '2020-02-01', 'active'); school = r.rows[0].id; return r }, one)
await ok('a super admin adds a partner', async () => { const r = await add('uthman', 'Corporate sponsor', 'funmi', '2099-12-14', 'in_talks'); retreat = r.rows[0].id; return r }, one)
await denied('Communications (view) cannot add', () => add('maxwell', 'Comms partner', null))
await denied('a committee lead (view) cannot add', () => add('ifechi', 'Lead partner', null))
await denied('a plain Shaper cannot add', () => add('ada', 'Shaper partner', null))
await denied('Recruitment (no rights) cannot add', () => add('onyinye', 'Recruitment partner', null))
await denied('alumni cannot add', () => add('alum', 'Alum partner', null))
await denied('anon cannot add', () => add('anon', 'Anon partner', null))

console.log('-- who sees partners')
const all = 'Corporate sponsor,National Hospital,Primary School,WIPO'
for (const k of ['uthman', 'pauline', 'funmi', 'andikan', 'maxwell', 'nelson', 'ifechi'])
  await ok(`${k} sees every partner`, async () => ({ rows: [{ n: await names(k) }] }), r => r.rows[0].n === all)
await ok('a plain Shaper who owns a partner sees only that one', async () => ({ rows: [{ n: await names('emmanuel') }] }), r => r.rows[0].n === 'Primary School')
await ok('...with its main contact', () => as('emmanuel', `select main_contact_email from public.partners where id = $1`, [school]), r => r.rows[0]?.main_contact_email === 'bello@example.org')
await ok('a plain Shaper who owns none sees none', async () => ({ rows: [{ n: await names('ada') }] }), r => r.rows[0].n === '')
await ok('Recruitment sees none', async () => ({ rows: [{ n: await names('onyinye') }] }), r => r.rows[0].n === '')
await ok('alumni see none', async () => ({ rows: [{ n: await names('alum') }] }), r => r.rows[0].n === '')
await denied('anon reads nothing', () => as('anon', `select id from public.partners`), none)

console.log('-- Edit (update rights)')
await ok('Grants & Partnerships edits any partner, including the owner', () => as('funmi', `update public.partners set stage = 'committed', owner_id = $2, name = 'WIPO Nigeria' where id = $1 returning stage`, [wipo, P.ifechi.p]), r => r.rows[0]?.stage === 'committed')
await ok('Legal edits the main contact', () => as('andikan', `update public.partners set main_contact_phone = '0800' where id = $1 returning id`, [hospital]), one)
await ok('an admin edits', () => as('pauline', `update public.partners set agreement_label = 'Approval letter, 2025' where id = $1 returning id`, [hospital]), one)
await denied('Communications (view) cannot edit', () => as('maxwell', `update public.partners set name = 'x' where id = $1 returning id`, [hospital]), none)
await denied('a lead who does not own it cannot edit', () => as('ifechi', `update public.partners set name = 'x' where id = $1 returning id`, [hospital]), none)

console.log('-- the relationship owner (011)')
await ok('an owner with no partner rights sets the follow-up', () => as('emmanuel', `update public.partners set next_step = 'Cohort 3 dates', next_step_due = '2027-01-10' where id = $1 returning next_step, updated_at`, [school]), r => r.rows[0]?.next_step === 'Cohort 3 dates')
await denied('...but cannot change the stage', () => as('emmanuel', `update public.partners set stage = 'past' where id = $1 returning id`, [school]))
await denied('...or the name', () => as('emmanuel', `update public.partners set name = 'Renamed' where id = $1 returning id`, [school]))
await denied('...or hand the partner to someone else', () => as('emmanuel', `update public.partners set owner_id = $2 where id = $1 returning id`, [school, P.ada.p]))
await denied('...or the main contact', () => as('emmanuel', `update public.partners set main_contact_email = 'me@x.ng' where id = $1 returning id`, [school]))
await denied('...or delete it', () => as('emmanuel', `update public.partners set deleted_at = now() where id = $1 returning id`, [school]))
await ok('...and the refusal says why', async () => { try { await as('emmanuel', `update public.partners set stage = 'past' where id = $1`, [school]); return { rows: [] } } catch (e) { return { rows: [{ m: e.message }] } } }, r => /log contacts and set the follow-up/.test(r.rows[0]?.m ?? ''))
await ok('a lead (view) who owns a partner sets its follow-up', () => as('ifechi', `update public.partners set next_step = 'Thank-you and next dialogue', next_step_due = '2026-12-01' where id = $1 returning id`, [wipo]), one)
await denied('...but cannot change its stage', () => as('ifechi', `update public.partners set stage = 'active' where id = $1 returning id`, [wipo]))
await ok('an owner who has update rights still changes everything', () => as('funmi', `update public.partners set stage = 'committed', name = 'Corporate sponsor' where id = $1 returning stage`, [retreat]), r => r.rows[0]?.stage === 'committed')
await denied('a plain Shaper cannot set the follow-up of a partner they do not own', () => as('ada', `update public.partners set next_step = 'x' where id = $1 returning id`, [school]), none)
await ok('the SQL editor can change anything', async () => { await db.query(`update public.partners set stage = 'active' where id = $1`, [school]); return (await db.query(`select stage from public.partners where id = $1`, [school])) }, r => r.rows[0].stage === 'active')

console.log('-- Log contact')
let ownerLog, gpLog
await ok('the owner (no partner rights) logs a contact', async () => { const r = await log('emmanuel', school, 'Cohort 3 list confirmed', 'meeting'); ownerLog = r.rows[0].id; return r }, r => r.rows[0].logged_by === P.emmanuel.p)
await ok('Grants & Partnerships logs a contact on any partner', async () => { const r = await log('funmi', hospital, 'Agreed to repeat the drive', 'meeting'); gpLog = r.rows[0].id; return r }, r => r.rows[0].logged_by === P.funmi.p)
await ok('...and cannot log it as someone else', () => as('funmi', `insert into public.partner_interactions (partner_id, happened_on, kind, summary, logged_by) values ($1, current_date, 'email', 'Sent', $2) returning logged_by`, [hospital, P.nelson.p]), r => r.rows[0].logged_by === P.funmi.p)
await ok('the owner (Impact Office lead, view) logs a contact on their partner', () => log('nelson', hospital, 'Phone call'), one)
await denied('Communications (view) cannot log a contact on a partner they do not own', () => log('maxwell', hospital))
await denied('a plain Shaper cannot log a contact on a partner they do not own', () => log('ada', school))
await denied('a former owner cannot log a contact after the partner is handed on', () => log('nelson', wipo))
await ok('the history is visible to everyone who sees the partner', () => as('maxwell', `select id from public.partner_interactions where partner_id = $1 and deleted_at is null`, [hospital]), r => r.rows.length === 3)
await ok('the owner sees their partner\'s history', () => as('emmanuel', `select id from public.partner_interactions where partner_id = $1`, [school]), one)
await denied('a plain Shaper sees no history', () => as('ada', `select id from public.partner_interactions`), none)
await denied('alumni see no history', () => as('alum', `select id from public.partner_interactions`), none)

console.log('-- removing a history entry')
await ok('whoever logged an entry can move it to the trash', () => as('emmanuel', `update public.partner_interactions set deleted_at = now() where id = $1 returning deleted_by`, [ownerLog]), r => r.rows[0]?.deleted_by === P.emmanuel.p)
await denied('someone else with view rights cannot', () => as('maxwell', `update public.partner_interactions set deleted_at = now() where id = $1 returning id`, [gpLog]), none)
await ok('delete rights on partners can', () => as('andikan', `update public.partner_interactions set deleted_at = now() where id = $1 returning id`, [gpLog]), one)

console.log('-- Delete (to the trash)')
let spare
await ok('an admin adds a partner to delete', async () => { const r = await add('pauline', 'Spare partner', 'emmanuel'); spare = r.rows[0].id; return r }, one)
await denied('Communications (view) cannot delete', () => as('maxwell', `update public.partners set deleted_at = now() where id = $1 returning id`, [spare]), none)
await denied('a lead (view) cannot delete', () => as('ifechi', `update public.partners set deleted_at = now() where id = $1 returning id`, [spare]), none)
await ok('Legal moves it to the trash', () => as('andikan', `update public.partners set deleted_at = now() where id = $1 returning deleted_by`, [spare]), r => r.rows[0]?.deleted_by === P.andikan.p)
await ok('...it leaves the list for view-only roles', () => as('maxwell', `select id from public.partners where id = $1`, [spare]), none)
await ok('...and for its owner', () => as('emmanuel', `select id from public.partners where id = $1`, [spare]), none)
await ok('...Grants & Partnerships still see it in the trash', () => as('funmi', `select deleted_at from public.partners where id = $1`, [spare]), r => !!r.rows[0]?.deleted_at)
await ok('...and restore it', () => as('funmi', `update public.partners set deleted_at = null where id = $1 returning deleted_by`, [spare]), r => r.rows[0] && r.rows[0].deleted_by === null)
await ok('an admin moves it to the trash again', () => as('pauline', `update public.partners set deleted_at = now() where id = $1 returning id`, [spare]), one)
await denied('an admin cannot delete it for good', () => as('pauline', `delete from public.partners where id = $1 returning id`, [spare]), none)
await denied('Grants & Partnerships (full) cannot delete it for good', () => as('funmi', `delete from public.partners where id = $1 returning id`, [spare]), none)
await ok('a super admin deletes it for good', () => as('uthman', `delete from public.partners where id = $1 returning id`, [spare]), one)

console.log('-- overdue follow-ups on the owner\'s Home page')
const overdue = key => as(key, `select name from public.partners where owner_id = $1 and deleted_at is null and stage <> 'past' and next_step_due < current_date order by next_step_due`, [P[key].p])
await ok('a plain Shaper owner reads their overdue follow-ups', () => overdue('emmanuel'), r => r.rows.length === 0)
await db.query(`update public.partners set next_step_due = current_date - 3 where id = $1`, [school])
await ok('...and sees one once it is past due', () => overdue('emmanuel'), r => r.rows.map(x => x.name).join() === 'Primary School')
await ok('a lead owner sees theirs', () => overdue('ifechi'), r => r.rows.map(x => x.name).join() === 'WIPO Nigeria')
await ok('a follow-up due later is not overdue', () => overdue('funmi'), none)

console.log('-- access ends with the role')
await db.query(`update public.profiles set workspace_role = 'alumni' where id = $1`, [P.emmanuel.p])
await ok('an owner who becomes alumni no longer sees the partner', () => as('emmanuel', `select id from public.partners`), none)
await denied('...or sets its follow-up', () => as('emmanuel', `update public.partners set next_step = 'x' where id = $1 returning id`, [school]), none)
await denied('...or logs a contact', () => log('emmanuel', school))
await db.query(`update public.profiles set workspace_role = 'shaper' where id = $1`, [P.emmanuel.p])

console.log('-- running 011 again changes nothing')
await runFile(db, migration('011_partners.sql'), '011_partners.sql (second run)')
await ok('one owner guard on partners', async () => db.query(`select count(*)::int as n from pg_trigger where tgrelid = 'public.partners'::regclass and tgname = 'partners_owner_guard'`), r => r.rows[0].n === 1)
await denied('the owner still cannot change the stage', () => as('emmanuel', `update public.partners set stage = 'past' where id = $1 returning id`, [school]))
await ok('...and still sets the follow-up', () => as('emmanuel', `update public.partners set next_step_due = current_date + 7 where id = $1 returning id`, [school]), one)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
