// 010_website_resources.sql and the Website resources page: who adds, edits, publishes, deletes and restores,
// and public_resources() for the public website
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
await person('maxwell', 'Communications Member', 'shaper', [['communications', 'member']])
await person('nelson', 'Impact Office Member', 'shaper', [['impact-office', 'member']])
await person('ifechi', 'Climate Lead', 'shaper', [['climate-environment', 'lead']])
await person('emmanuel', 'Plain Shaper', 'shaper')
await person('alum', 'Alum', 'alumni')

const add = (key, type, title, status = 'draft', file = true) =>
  as(key, `insert into public.website_resources (type, title, description, file_path, file_type, status) values ($1, $2, 'One line', $3, $4, $5) returning id, status, created_by`,
     [type, title, file ? `${P[key].p}/${crypto.randomUUID()}-file.pdf` : null, file ? 'pdf' : null, status])
const setStatus = (key, id, status) => as(key, `update public.website_resources set status = $2 where id = $1 returning status, published_by`, [id, status])
const statusOf = async id => (await db.query(`select status from public.website_resources where id = $1`, [id])).rows[0].status
const publicList = (key = 'anon', type = null) => as(key, `select * from public.public_resources($1)`, [type])

console.log('-- admins (010)')
let adminNews
await ok('an admin adds a newsletter', async () => { const r = await add('pauline', 'newsletter', 'Admin newsletter'); adminNews = r.rows[0].id; return r }, r => r.rows[0].created_by === P.pauline.p)
await ok('...a project report', () => add('pauline', 'project_report', 'Admin project report'), one)
await ok('...an annual report', () => add('pauline', 'annual_report', 'Admin annual report'), one)
await ok('...and another resource', () => add('pauline', 'other', 'Admin other'), one)
await ok('an admin uploads a file to the resources bucket', () => as('pauline', `insert into storage.objects (bucket_id, name) values ('resources', $1) returning id`, [`${P.pauline.p}/x-file.pdf`]), one)
const commsNews = (await add('maxwell', 'newsletter', 'Comms newsletter')).rows[0].id
await ok("an admin edits a Communications newsletter", () => as('pauline', `update public.website_resources set title = 'Edited by admin' where id = $1 returning updated_by`, [commsNews]), r => r.rows[0]?.updated_by === P.pauline.p)
await ok('an admin publishes it', () => setStatus('pauline', commsNews, 'live'), r => r.rows[0]?.status === 'live' && r.rows[0].published_by === P.pauline.p)

console.log('-- who adds what')
await denied('a lead cannot add a newsletter', () => add('ifechi', 'newsletter', 'Lead newsletter'))
await denied('the Impact Office cannot add a newsletter', () => add('nelson', 'newsletter', 'Impact newsletter'))
await denied('Communications cannot add an annual report', () => add('maxwell', 'annual_report', 'Comms annual'))
await denied('a plain Shaper cannot add anything', () => add('emmanuel', 'other', 'Shaper other'))
await denied('alumni cannot add anything', () => add('alum', 'other', 'Alum other'))
await denied('a new resource cannot go live without a file', () => add('maxwell', 'newsletter', 'No file', 'live', false))
await ok('a draft can wait for its file', () => add('maxwell', 'newsletter', 'No file yet', 'draft', false), one)

console.log('-- Submit for approval (no publish rights)')
let annual
await ok('the Impact Office adds an annual report and submits it', async () => { const r = await add('nelson', 'annual_report', 'Annual impact report 2026', 'awaiting_approval'); annual = r.rows[0].id; return r }, r => r.rows[0].status === 'awaiting_approval')
await denied('...but cannot publish it', () => setStatus('nelson', annual, 'live'))
await denied('Communications cannot publish an annual report', () => setStatus('maxwell', annual, 'live'), none)
await ok('an admin publishes (approves) it', () => setStatus('pauline', annual, 'live'), r => r.rows[0]?.status === 'live')
await ok('the Impact Office edits the live report: it goes back for approval', async () => { await as('nelson', `update public.website_resources set description = 'Updated' where id = $1`, [annual]); return { rows: [{ s: await statusOf(annual) }] } }, r => r.rows[0].s === 'awaiting_approval')
await ok('...and is off the public list', () => publicList(), r => !r.rows.some(x => x.id === annual))
let leadReport
await ok('a lead adds a project report as a draft', async () => { const r = await add('ifechi', 'project_report', 'Climate project report'); leadReport = r.rows[0].id; return r }, one)
await ok('...and submits it for approval', () => setStatus('ifechi', leadReport, 'awaiting_approval'), r => r.rows[0]?.status === 'awaiting_approval')
await denied('...but cannot publish it', () => setStatus('ifechi', leadReport, 'live'))
await ok('Communications publishes the project report', () => setStatus('maxwell', leadReport, 'live'), r => r.rows[0]?.status === 'live')
await denied('the lead can no longer edit it once live', () => as('ifechi', `update public.website_resources set title = 'x' where id = $1 returning id`, [leadReport]), none)

console.log('-- Unpublish')
await denied('the Impact Office cannot unpublish a newsletter', () => setStatus('nelson', commsNews, 'draft'), none)
await ok('Communications unpublishes it', () => setStatus('maxwell', commsNews, 'draft'), r => r.rows[0]?.status === 'draft' && r.rows[0].published_by === null)
await ok('...and publishes it again', () => setStatus('maxwell', commsNews, 'live'), r => r.rows[0]?.status === 'live')

console.log('-- Trash and Restore')
const trash = (key, id) => as(key, `update public.website_resources set deleted_at = now() where id = $1 returning id`, [id])
const restore = (key, id) => as(key, `update public.website_resources set deleted_at = null where id = $1 returning id`, [id])
await denied('a lead cannot delete a live project report', () => trash('ifechi', leadReport), none)
const leadDraft = (await add('ifechi', 'project_report', 'Lead draft')).rows[0].id
await ok('a lead deletes their own draft', () => trash('ifechi', leadDraft), one)
await ok('...sees it in their trash', () => as('ifechi', `select id from public.website_resources where deleted_at is not null`), r => r.rows.some(x => x.id === leadDraft))
await ok('...and restores it', () => restore('ifechi', leadDraft), one)
await ok('Communications deletes a live newsletter', () => trash('maxwell', commsNews), one)
await ok('...it is off the public list at once', () => publicList(), r => !r.rows.some(x => x.id === commsNews))
await ok('...an admin sees it in the trash, with who deleted it', () => as('pauline', `select deleted_by from public.website_resources where id = $1 and deleted_at is not null`, [commsNews]), r => r.rows[0]?.deleted_by === P.maxwell.p)
await ok('...Communications restores it as a draft (the page does this for live items)', () => as('maxwell', `update public.website_resources set deleted_at = null, status = 'draft' where id = $1 returning status`, [commsNews]), r => r.rows[0]?.status === 'draft')
await denied('a plain Shaper cannot see the trash', () => as('emmanuel', `select id from public.website_resources where deleted_at is not null`), none)

console.log('-- Delete for good')
const gone = (await add('maxwell', 'newsletter', 'Duplicate')).rows[0].id
await trash('maxwell', gone)
await denied('Communications cannot delete for good', () => as('maxwell', `delete from public.website_resources where id = $1 returning id`, [gone]), none)
await denied('an admin cannot delete for good', () => as('pauline', `delete from public.website_resources where id = $1 returning id`, [gone]), none)
await ok('a super admin deletes for good', () => as('uthman', `delete from public.website_resources where id = $1 returning id`, [gone]), one)

console.log('-- Drafts from the knowledge base switch appear on the page')
const folder = (await db.query(`select id from public.knowledge_folders where slug = 'project-reports'`)).rows[0].id
const kf = (await as('uthman', `insert into public.knowledge_files (folder_id, title, file_path, file_type) values ($1, 'From knowledge', 'k/x.pdf', 'pdf') returning id`, [folder])).rows[0].id
const copy = `${P.maxwell.p}/${crypto.randomUUID()}-copy.pdf`
await as('maxwell', `insert into storage.objects (bucket_id, name) values ('resources', $1)`, [copy])
const kdraft = (await as('maxwell', `select public.knowledge_to_website($1, 'project_report', null, null, $2) as id`, [kf, copy])).rows[0].id
await ok('the creator sees the draft', () => as('maxwell', `select status, knowledge_file_id from public.website_resources where id = $1`, [kdraft]), r => r.rows[0]?.status === 'draft' && r.rows[0].knowledge_file_id === kf)
await ok('the Impact Office sees it (project reports)', () => as('nelson', `select id from public.website_resources where id = $1`, [kdraft]), one)
await ok('an admin sees it', () => as('pauline', `select id from public.website_resources where id = $1`, [kdraft]), one)
await ok('the Impact Office publishes it', () => setStatus('nelson', kdraft, 'live'), r => r.rows[0]?.status === 'live')

console.log('-- public_resources()')
await ok('anon gets only live resources', () => publicList(), r => r.rows.length > 0 && r.rows.every(x => x.published_at))
const live = (await db.query(`select id from public.website_resources where status = 'live' and deleted_at is null order by id`)).rows.map(x => x.id).join()
await ok('...exactly the live ones, no drafts, no waiting, no trash', () => publicList(), r => r.rows.map(x => x.id).sort().join() === live.split(',').sort().join())
await ok('...newest first', () => publicList(), r => r.rows.every((x, i) => i === 0 || new Date(r.rows[i - 1].published_at) >= new Date(x.published_at)))
await ok('...with only the public columns', () => publicList(), r => Object.keys(r.rows[0]).sort().join() === 'cover_path,description,file_path,file_type,id,published_at,title,type')
await ok('...filtered by type', () => publicList('anon', 'project_report'), r => r.rows.length === 2 && r.rows.every(x => x.type === 'project_report'))
await ok('signed-in people can call it too', () => publicList('emmanuel'), r => r.rows.length > 0)
await denied('anon still cannot read the table with select *', () => as('anon', `select * from public.website_resources`))
await denied('anon cannot change anything', () => as('anon', `update public.website_resources set title = 'x' returning id`))

console.log('-- running 010 again changes nothing')
await runFile(db, migration('010_website_resources.sql'), '010_website_resources.sql (second run)')
await ok('admins still add every type', () => as('pauline', `select public.resource_can('annual_report', 'add') as a`), r => r.rows[0].a === true)
await ok('Communications still cannot add annual reports', () => as('maxwell', `select public.resource_can('annual_report', 'add') as a`), r => r.rows[0].a === false)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
