// 008_knowledge.sql: approving and declining uploads, deleting to the trash, and the "On website" switch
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
await person('olamide', 'Communications Member', 'shaper', [['communications', 'member']])
await person('maxwell', 'Communications Lead', 'shaper', [['communications', 'lead']])
await person('funmi', 'Impact Office Member', 'shaper', [['impact-office', 'member']])
await person('ifechi', 'Climate Lead', 'shaper', [['climate-environment', 'lead']])
await person('emmanuel', 'Plain Shaper', 'shaper')
await person('alum', 'Alum', 'alumni')

const folder = async slug => (await db.query(`select id from public.knowledge_folders where slug = $1`, [slug])).rows[0].id
const reports = await folder('project-reports')
const templates = await folder('templates')
const upload = (key, title, ext = 'pdf', type = 'pdf', f = reports) =>
  as(key, `insert into public.knowledge_files (folder_id, title, file_path, file_type) values ($1, $2, $3, $4) returning id, status`,
     [f, title, `${P[key].p}/${crypto.randomUUID()}-${title.replace(/\W+/g, '-')}.${ext}`, type])
const put = (key, name) => as(key, `insert into storage.objects (bucket_id, name) values ('resources', $1) returning id`, [name])
const copyPath = (key, ext = 'pdf') => `${P[key].p}/${crypto.randomUUID()}-copy.${ext}`
const toWebsite = (key, file, type, path) =>
  as(key, `select public.knowledge_to_website($1, $2, null, 'For the website', $3) as id`, [file, type, path])

console.log('-- approving uploads')
const olamideFile = (await upload('olamide', 'Comms upload')).rows[0]
await ok("a Communications member's own upload waits for approval", async () => ({ rows: [olamideFile] }), r => r.rows[0].status === 'pending')
await ok('...and they still see their own pending upload', () => as('olamide', `select id from public.knowledge_files where status = 'pending'`), one)
await denied('...but cannot approve their own upload', () => as('olamide', `update public.knowledge_files set status = 'approved' where id = $1`, [olamideFile.id]))
await ok('the Communications lead approves it', () => as('maxwell', `update public.knowledge_files set status = 'approved' where id = $1 returning approved_by`, [olamideFile.id]), r => r.rows[0]?.approved_by === P.maxwell.p)
await ok('a super admin uploads straight in', () => upload('uthman', 'Admin upload'), r => r.rows[0].status === 'approved')
await ok('a lead (edit) uploads straight in', () => upload('ifechi', 'Lead upload'), r => r.rows[0].status === 'approved')

console.log('-- declining uploads')
const pending1 = (await upload('emmanuel', 'Shaper upload one')).rows[0].id
const pending2 = (await upload('emmanuel', 'Shaper upload two')).rows[0].id
await denied('a Shaper cannot decline uploads', () => as('emmanuel', `select public.decline_knowledge_file($1)`, [pending1]))
await denied('a lead without approve rights cannot decline', () => as('ifechi', `select public.decline_knowledge_file($1)`, [pending1]))
await denied('alumni cannot decline', () => as('alum', `select public.decline_knowledge_file($1)`, [pending1]))
await ok('the Communications lead (no delete rights) declines an upload', () => as('maxwell', `select public.decline_knowledge_file($1)`, [pending1]))
await ok('...it is in the trash, marked as theirs', () => db.query(`select deleted_by from public.knowledge_files where id = $1 and deleted_at is not null`, [pending1]), r => r.rows[0]?.deleted_by === P.maxwell.p)
await ok('...the uploader can still see it in their trash', () => as('emmanuel', `select id from public.knowledge_files where id = $1 and deleted_at is not null`, [pending1]), one)
await ok('...and it is out of the approval queue', () => as('maxwell', `select id from public.knowledge_files where status = 'pending' and deleted_at is null`), r => r.rows.length === 1 && r.rows[0].id === pending2)
await denied('declining it again is refused', () => as('maxwell', `select public.decline_knowledge_file($1)`, [pending1]))
await denied('an approved file cannot be declined', () => as('maxwell', `select public.decline_knowledge_file($1)`, [olamideFile.id]))
await denied('anon cannot run it', () => as('anon', `select public.decline_knowledge_file($1)`, [pending2]))

console.log('-- delete moves files to the trash')
await ok('a Shaper deletes their own pending upload', () => as('emmanuel', `update public.knowledge_files set deleted_at = now() where id = $1`, [pending2]))
await ok('...it is in the trash', () => db.query(`select 1 from public.knowledge_files where id = $1 and deleted_at is not null`, [pending2]), one)
await denied("a Shaper cannot delete someone else's file", () => as('emmanuel', `update public.knowledge_files set deleted_at = now() where id = $1 returning id`, [olamideFile.id]), none)
await denied('Communications (no delete rights) cannot delete an approved file', () => as('olamide', `update public.knowledge_files set deleted_at = now() where id = $1 returning id`, [olamideFile.id]), none)
await denied('a lead (edit, no delete) cannot delete an approved file', () => as('ifechi', `update public.knowledge_files set deleted_at = now() where id = $1`, [olamideFile.id]))
const trashMe = (await upload('ifechi', 'Old plan')).rows[0].id
await ok('the Impact Office (manage) deletes an approved file', () => as('funmi', `update public.knowledge_files set deleted_at = now() where id = $1`, [trashMe]))
await denied('nobody but super admins deletes for good', () => as('funmi', `delete from public.knowledge_files where id = $1 returning id`, [trashMe]), none)

console.log('-- the website copy in the resources bucket')
await ok('Communications member uploads the copy into their own folder', () => put('olamide', copyPath('olamide')), one)
await ok('an admin can now upload a copy too (008)', () => put('pauline', copyPath('pauline')), one)
await denied('a plain Shaper cannot upload to the resources bucket', () => put('emmanuel', copyPath('emmanuel')))
await denied("nobody uploads into someone else's folder", () => put('olamide', copyPath('pauline')))

console.log('-- "On website" turned on')
const report = (await upload('uthman', 'Annual project report')).rows[0].id
const sheet = (await upload('uthman', 'Budget sheet', 'xls', 'xls', templates)).rows[0].id
const stillPending = (await upload('emmanuel', 'Waiting report')).rows[0].id
const oPath = copyPath('olamide')
await put('olamide', oPath)
await denied('a plain Shaper cannot turn it on', () => toWebsite('emmanuel', report, 'project_report', copyPath('emmanuel')))
await denied('a lead cannot turn it on', () => toWebsite('ifechi', report, 'project_report', copyPath('ifechi')))
await denied('the Impact Office (manage, not publish) cannot turn it on', () => toWebsite('funmi', report, 'project_report', copyPath('funmi')))
await denied('alumni cannot turn it on', () => toWebsite('alum', report, 'other', copyPath('alum')))
await denied('Communications cannot make it an annual report (admins publish those)', () => toWebsite('olamide', report, 'annual_report', oPath))
await denied('a spreadsheet cannot go on the website', () => toWebsite('olamide', sheet, 'other', oPath))
await denied('a file waiting for approval cannot go on the website', () => toWebsite('olamide', stillPending, 'other', oPath))
await denied("the copy must be in the caller's own folder", () => toWebsite('olamide', report, 'project_report', copyPath('pauline')))
await denied('the copy must be a PDF or Word file', () => toWebsite('olamide', report, 'project_report', copyPath('olamide', 'exe')))
let draft
await ok('Communications turns it on as a project report', async () => { const r = await toWebsite('olamide', report, 'project_report', oPath); draft = r.rows[0].id; return r }, r => !!r.rows[0]?.id)
await ok('...which is a draft, linked to the file, made by them', () => db.query(`select status, knowledge_file_id, created_by, file_path, file_type, title, description from public.website_resources where id = $1`, [draft]),
  r => { const x = r.rows[0]; return x.status === 'draft' && x.knowledge_file_id === report && x.created_by === P.olamide.p && x.file_path === oPath && x.file_type === 'pdf' && x.title === 'Annual project report' && x.description === 'For the website' })
await ok('...not published', () => db.query(`select published_at from public.website_resources where id = $1`, [draft]), r => r.rows[0].published_at === null)
await ok('...the public site does not see it', () => as('anon', `select id from public.website_resources where id = $1`, [draft]), none)
await ok('...a plain Shaper does not see the draft either', () => as('emmanuel', `select id from public.website_resources where id = $1`, [draft]), none)
await ok('...Communications sees it', () => as('maxwell', `select id from public.website_resources where id = $1`, [draft]), one)
await denied('turning it on twice is refused', () => toWebsite('maxwell', report, 'project_report', oPath))

console.log('-- "On website" turned off')
await denied('a plain Shaper cannot turn it off', () => as('emmanuel', `select public.knowledge_off_website($1)`, [report]))
await denied('the Impact Office cannot turn it off from the knowledge base', () => as('funmi', `select public.knowledge_off_website($1)`, [report]))
await ok('Communications turns it off', () => as('maxwell', `select public.knowledge_off_website($1) as n`, [report]), r => r.rows[0].n === 1)
await ok('...the draft is in the trash', () => db.query(`select deleted_by from public.website_resources where id = $1 and deleted_at is not null`, [draft]), r => r.rows[0]?.deleted_by === P.maxwell.p)
await ok('...and it can be turned on again', () => toWebsite('olamide', report, 'project_report', oPath), r => !!r.rows[0]?.id)

console.log('-- admins and live resources')
const aPath = copyPath('pauline')
await put('pauline', aPath)
const annual = (await upload('uthman', 'Annual impact report')).rows[0].id
let annualRes
await ok('an admin turns one on as an annual report', async () => { const r = await toWebsite('pauline', annual, 'annual_report', aPath); annualRes = r.rows[0].id; return r }, r => !!r.rows[0]?.id)
await db.query(`update public.website_resources set status = 'live' where id = $1`, [annualRes])
await denied('Communications cannot take a live annual report down', () => as('olamide', `select public.knowledge_off_website($1)`, [annual]))
await ok('...it is still live', () => as('anon', `select id from public.website_resources where id = $1`, [annualRes]), one)
await ok('an admin takes it down (moves it to the trash)', () => as('pauline', `select public.knowledge_off_website($1) as n`, [annual]), r => r.rows[0].n === 1)
await ok('...the public site no longer sees it', () => as('anon', `select id from public.website_resources where id = $1`, [annualRes]), none)
await denied("a super admin cannot use someone else's copy", () => toWebsite('uthman', annual, 'other', aPath))
await ok('a super admin can turn it on as any type', () => toWebsite('uthman', annual, 'other', copyPath('uthman')), r => !!r.rows[0]?.id)
await denied('anon cannot run the switch', () => as('anon', `select public.knowledge_to_website($1, 'other', null, null, 'x/y.pdf')`, [annual]))

console.log('-- running 008 again changes nothing')
await runFile(db, migration('008_knowledge.sql'), '008_knowledge.sql (second run)')
await ok('one resources_insert policy', () => db.query(`select 1 from pg_policies where schemaname = 'storage' and policyname = 'resources_insert'`), one)
await denied('self-approval is still refused', async () => {
  const f = (await upload('olamide', 'Second comms upload')).rows[0].id
  return as('olamide', `update public.knowledge_files set status = 'approved' where id = $1`, [f])
})

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
