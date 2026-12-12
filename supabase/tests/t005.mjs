import { setup } from './run.mjs'
const db = await setup(['001_core.sql', '002_access.sql', '003_modules.sql', '004_elections.sql', '005_storage.sql'])
let pass = 0, fail = 0
const P = {}
async function person(key, name, role, comms = []) {
  const u = (await db.query(`insert into auth.users (email, email_confirmed_at) values ($1, null) returning id`, [key + '@x.ng'])).rows[0].id
  const p = (await db.query(`insert into public.profiles (full_name, workspace_role) values ($1, $2) returning id`, [name, role])).rows[0].id
  await db.query(`insert into public.profile_contacts (profile_id, email) values ($1, $2)`, [p, key + '@x.ng'])
  await db.query(`update auth.users set email_confirmed_at = now() where id = $1`, [u])
  for (const [slug, r, title] of comms)
    await db.query(`insert into public.committee_memberships (profile_id, committee_id, role, title) select $1, id, $3, $4 from public.committees where slug = $2`, [p, slug, r, title ?? null])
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
const n = k => r => r.rows.length === k
await person('olamide', 'Olamide', 'shaper')
await person('ifechi', 'Ifechi', 'shaper', [['climate-environment', 'lead']])
await person('maxwell', 'Maxwell', 'shaper', [['communications', 'lead']])
await person('onyinye', 'Onyinye', 'shaper', [['recruitment', 'chair']])
await person('alum', 'Alum', 'alumni')
const put = (k, b, name) => as(k, `insert into storage.objects (bucket_id, name) values ($1, $2) returning id`, [b, name])
await ok('6 buckets exist', () => db.query(`select * from storage.buckets`), n(6))
await ok('upload own photo', () => put('olamide', 'photos', `${P.olamide.p}/me.jpg`))
await denied('cannot upload into someone else\'s photo folder', () => put('olamide', 'photos', `${P.ifechi.p}/x.jpg`))
await denied('bad folder name does not crash, just refuses', () => put('olamide', 'photos', `not-a-uuid/x.jpg`))
await ok('alumni see photos', () => as('alum', `select name from storage.objects where bucket_id='photos'`), n(1))
const folder = (await db.query(`select id from public.knowledge_folders limit 1`)).rows[0].id
const path = `${P.olamide.p}/abc-plan.pdf`
await ok('shaper uploads a knowledge file into own folder', () => put('olamide', 'knowledge', path))
await ok('and registers it (pending)', () => as('olamide', `insert into public.knowledge_files (folder_id, title, file_path) values ($1, 'Plan', $2) returning status`, [folder, path]), r => r.rows[0].status === 'pending')
await denied('a lead cannot read the pending file', () => as('ifechi', `select 1 from storage.objects where name = $1`, [path]), r => r.rows.length === 0)
await ok('an approver can', () => as('maxwell', `select 1 from storage.objects where name = $1`, [path]), n(1))
await ok('after approval the lead can', async () => { await as('maxwell', `update public.knowledge_files set status='approved' where file_path=$1`, [path]); return as('ifechi', `select 1 from storage.objects where name = $1`, [path]) }, n(1))
await denied('alumni cannot upload to the knowledge base', () => put('alum', 'knowledge', `${P.alum.p}/x.pdf`))
await denied('plain shaper cannot upload website resources', () => put('olamide', 'resources', `${P.olamide.p}/x.pdf`))
await ok('Communications can', () => put('maxwell', 'resources', `${P.maxwell.p}/nl.pdf`))
const intake = (await db.query(`insert into public.recruitment_intakes (name, opens_on, closes_on) values ('2027', current_date - 1, current_date + 5) returning id`)).rows[0].id
const closed = (await db.query(`insert into public.recruitment_intakes (name, opens_on, closes_on) values ('2026', '2025-12-01', '2026-01-31') returning id`)).rows[0].id
await ok('anon uploads a CV while the intake is open (no RETURNING: anon has no read access)', () => as('anon', `insert into storage.objects (bucket_id, name) values ('applications', $1)`, [`${intake}/u1/CV.pdf`]))
await denied('not for a closed intake', () => put('anon', 'applications', `${closed}/u2/CV.pdf`))
await denied('anon cannot list uploads', () => as('anon', `select * from storage.objects where bucket_id='applications'`), r => r.rows.length === 0)
await denied('a shaper cannot read CVs', () => as('olamide', `select * from storage.objects where bucket_id='applications'`), r => r.rows.length === 0)
await ok('Recruitment can', () => as('onyinye', `select * from storage.objects where bucket_id='applications'`), n(1))
await person('rev', 'Reviewer', 'shaper')
const cv = `${intake}/u1/CV.pdf`
await ok('applicant submits with the CV attached', () => as('anon', `select public.submit_application($1, 'Ada Obi', 'ada@x.ng', null, '2000-01-01', 'Abuja', true, 'Health', '{}'::jsonb, $2::jsonb) as c`, [intake, JSON.stringify([{ name: 'CV.pdf', path: cv }])]))
const app = (await db.query(`select id from public.applicants`)).rows[0].id
await ok('Recruitment assigns a reviewer', () => as('onyinye', `insert into public.applicant_assignments (applicant_id, reviewer_id) values ($1, $2)`, [app, P.rev.p]))
await denied('reviewer cannot see the CV during blind review', () => as('rev', `select * from storage.objects where bucket_id='applications'`), r => r.rows.length === 0)
await denied('reviewer cannot see the attachment list either', () => as('rev', `select attachments from public.applicant_identities`), r => r.rows.length === 0)
await denied('the applicant row no longer carries attachments', () => as('rev', `select attachments from public.applicants`))
await ok('at the interview stage the reviewer gets the CV', async () => { await as('onyinye', `update public.applicants set stage = 'interview' where id = $1`, [app]); return as('rev', `select name from storage.objects where bucket_id='applications'`) }, n(1))
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
