// 009_knowledge_approvers.sql: only admins, super admins, the Secretariat and the Communications lead and
// co-lead approve knowledge base uploads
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

await person('uthman', 'Super Admin', 'super_admin')
await person('pauline', 'Admin', 'admin')
await person('glory', 'Secretariat Member', 'shaper', [['secretariat', 'member']])
await person('maxwell', 'Communications Lead', 'shaper', [['communications', 'lead']])
await person('cocomms', 'Communications Co-Lead', 'shaper', [['communications', 'co-lead']])
await person('olamide', 'Communications Member', 'shaper', [['communications', 'member']])
await person('funmi', 'Impact Office Member', 'shaper', [['impact-office', 'member']])
await person('legal', 'Legal Member', 'shaper', [['legal', 'member']])
await person('ifechi', 'Climate Lead', 'shaper', [['climate-environment', 'lead']])
await person('emmanuel', 'Plain Shaper', 'shaper')
await person('alum', 'Alum', 'alumni')

const folder = (await db.query(`select id from public.knowledge_folders where slug = 'templates'`)).rows[0].id
const upload = (key, title) =>
  as(key, `insert into public.knowledge_files (folder_id, title, file_path) values ($1, $2, $3) returning id, status`,
     [folder, title, `${P[key].p}/${crypto.randomUUID()}-file.pdf`])
const approve = (key, id) => as(key, `update public.knowledge_files set status = 'approved' where id = $1 returning approved_by`, [id])
const decline = (key, id) => as(key, `select public.decline_knowledge_file($1)`, [id])
const canApprove = key => as(key, `select public.can_approve_knowledge() as yes`)
const yes = r => r.rows[0].yes === true
const no = r => r.rows[0].yes === false

console.log('-- who approves')
for (const k of ['uthman', 'pauline', 'glory', 'maxwell', 'cocomms'])
  await ok(`${k} approves uploads`, () => canApprove(k), yes)
for (const k of ['olamide', 'funmi', 'legal', 'ifechi', 'emmanuel', 'alum'])
  await ok(`${k} does not approve uploads`, () => canApprove(k), no)

console.log('-- approving')
const files = []
for (let i = 0; i < 7; i++) files.push((await upload('emmanuel', `Shaper upload ${i}`)).rows[0].id)
await ok("a Shaper's upload still waits for approval", () => db.query(`select count(*)::int as n from public.knowledge_files where status = 'pending'`), r => r.rows[0].n === 7)
await denied('a Communications member cannot approve', () => approve('olamide', files[0]), none)
await denied('the Impact Office (manage) cannot approve', () => approve('funmi', files[0]), none)
await denied('Legal (manage) cannot approve', () => approve('legal', files[0]), none)
await ok('the Communications lead approves', () => approve('maxwell', files[0]), r => r.rows[0]?.approved_by === P.maxwell.p)
await ok('the Communications co-lead approves', () => approve('cocomms', files[1]), r => r.rows[0]?.approved_by === P.cocomms.p)
await ok('a Secretariat member approves', () => approve('glory', files[2]), r => r.rows[0]?.approved_by === P.glory.p)
await ok('an admin approves', () => approve('pauline', files[3]), r => r.rows[0]?.approved_by === P.pauline.p)
await ok('a super admin approves', () => approve('uthman', files[4]), r => r.rows[0]?.approved_by === P.uthman.p)

console.log('-- the approval queue')
await ok('a Communications member no longer sees other people’s pending uploads', () => as('olamide', `select id from public.knowledge_files where status = 'pending'`), none)
await ok('...nor do the Impact Office or Legal', async () => ({ rows: [...(await as('funmi', `select id from public.knowledge_files where status = 'pending'`)).rows, ...(await as('legal', `select id from public.knowledge_files where status = 'pending'`)).rows] }), none)
await ok('the Communications lead sees them', () => as('maxwell', `select id from public.knowledge_files where status = 'pending'`), r => r.rows.length === 2)
await ok('a Secretariat member sees them', () => as('glory', `select id from public.knowledge_files where status = 'pending'`), r => r.rows.length === 2)
const pendingPath = (await db.query(`select file_path from public.knowledge_files where id = $1`, [files[5]])).rows[0].file_path
await db.query(`insert into storage.objects (bucket_id, name) values ('knowledge', $1)`, [pendingPath])
await ok('a Communications member cannot open a pending file in storage', () => as('olamide', `select 1 from storage.objects where name = $1`, [pendingPath]), none)
await ok('the Communications co-lead can', () => as('cocomms', `select 1 from storage.objects where name = $1`, [pendingPath]), one)

console.log('-- declining')
await denied('a Communications member cannot decline', () => decline('olamide', files[5]))
await denied('the Impact Office cannot decline', () => decline('funmi', files[5]))
await ok('the Communications co-lead declines', () => decline('cocomms', files[5]))
await ok('a Secretariat member declines', () => decline('glory', files[6]))

console.log('-- still nobody approves their own upload')
const own = (await upload('olamide', 'Comms member upload')).rows[0].id
await db.query(`update public.committee_memberships set role = 'co-lead' where profile_id = $1`, [P.olamide.p])
await ok('after becoming co-lead she approves uploads', () => canApprove('olamide'), yes)
await denied('...but not the one she uploaded before', () => approve('olamide', own))
await ok('the lead approves it', () => approve('maxwell', own), one)

console.log('-- running 009 again changes nothing')
await runFile(db, migration('009_knowledge_approvers.sql'), '009_knowledge_approvers.sql (second run)')
await ok('the Communications lead still approves', () => canApprove('maxwell'), yes)
await ok('a Communications member still does not', () => canApprove('olamide').then(async r => { await db.query(`update public.committee_memberships set role = 'member' where profile_id = $1`, [P.olamide.p]); return canApprove('olamide') }), no)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
