// 014_apply.sql: the public application form (application_window(), the new submit_application() with consent,
// the spam guard, checked CV uploads and every question answered) and purge_unsuccessful_applications()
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
async function says(label, fn, pattern) {
  try { await fn(); fail++; console.log('**FAIL  ' + label + ' -> was allowed') }
  catch (e) { if (pattern.test(e.message)) { pass++; console.log('  pass  ' + label + ' (' + e.message.slice(0, 80) + ')') } else { fail++; console.log('**FAIL  ' + label + ' -> wrong message: ' + e.message) } }
}
const one = r => r.rows.length === 1
const none = r => r.rows.length === 0

await person('onyinye', 'Recruitment Member', 'shaper', [['recruitment', 'member']])
await person('pauline', 'Admin', 'admin')
await person('ada', 'Plain Shaper', 'shaper')

const win = key => as(key, `select * from public.application_window()`)

console.log('-- application_window()')
await ok('with no intake, anon gets nothing (the form shows "closed")', () => win('anon'), none)
const intake = (await db.query(`insert into public.recruitment_intakes (name, opens_on, closes_on) values ('2027 intake', current_date + 10, current_date + 40) returning id`)).rows[0].id
await ok('before it opens: the name and opening day, no id or questions', () => win('anon'), r => one(r) && r.rows[0].is_open === false && r.rows[0].id === null && r.rows[0].form_questions === null && r.rows[0].name === '2027 intake')
await db.query(`insert into public.recruitment_intakes (name, opens_on, closes_on) values ('2026 intake', current_date - 400, current_date - 340)`)
await ok('a past intake is not offered', () => win('anon'), r => r.rows[0].name === '2027 intake')
await db.query(`update public.recruitment_intakes set opens_on = current_date - 1 where id = $1`, [intake])
await ok('while open: the id, closing day and the questions', () => win('anon'), r => r.rows[0].is_open === true && r.rows[0].id === intake && r.rows[0].form_questions.length === 2 && r.rows[0].max_age === 30)
await ok('signed-in people can read it too', () => win('ada'), r => r.rows[0]?.is_open === true)

console.log('-- uploading a CV (anon)')
const upload = async (path) => { await as('anon', `insert into storage.objects (bucket_id, name) values ('applications', $1)`, [path]); return db.query(`select name from storage.objects where name = $1`, [path]) }
const cv1 = `${intake}/11111111-1111-4111-8111-111111111111/CV.pdf`
const cv2 = `${intake}/22222222-2222-4222-8222-222222222222/My CV.docx`
await ok('anon uploads a CV into the open intake\'s folder', () => upload(cv1), one)
await ok('...and another', () => upload(cv2), one)

const answers = { why_join: 'To serve Abuja', project_led: 'A clean-up drive' }
const submit = (o = {}) => {
  const a = { name: 'Amina Bello', email: 'amina@x.ng', dob: '2000-03-01', abuja: true, answers, files: [{ name: 'CV.pdf', path: cv1 }], consent: true, website: null, intake, ...o }
  return as('anon', `select public.submit_application($1, $2, $3, '0803 000 0000', $4, 'Abuja', $5, 'Climate, waste', $6::jsonb, $7::jsonb, $8, $9) as code`,
    [a.intake, a.name, a.email, a.dob, a.abuja, JSON.stringify(a.answers), JSON.stringify(a.files), a.consent, a.website])
}
const count = async () => (await db.query(`select count(*)::int as n from public.applicants where intake_id = $1`, [intake])).rows[0].n

console.log('-- submit_application()')
await ok('the spam guard: a filled-in hidden field looks like success', () => submit({ website: 'http://spam.example' }), r => /^AGS-\d{3}$/.test(r.rows[0].code))
await ok('...but saves nothing', async () => ({ rows: [{ n: await count() }] }), r => r.rows[0].n === 0)
await says('without consent it is refused', () => submit({ consent: false }), /agree to how we use your details/)
await says('the old ten-value call (no consent) is refused', () => as('anon', `select public.submit_application($1, 'X Y', 'x@x.ng', null, '2000-01-01', 'Abuja', true, 'Civic', $2::jsonb, $3::jsonb)`, [intake, JSON.stringify(answers), JSON.stringify([{ name: 'CV.pdf', path: cv1 }])]), /agree to how we use your details/)
await says('a question left blank is refused', () => submit({ answers: { why_join: 'To serve', project_led: '  ' } }), /answer every question/)
await says('no CV is refused', () => submit({ files: [] }), /attach your CV/)
await says('a CV that was never uploaded is refused', () => submit({ files: [{ name: 'CV.pdf', path: `${intake}/33333333-3333-4333-8333-333333333333/CV.pdf` }] }), /didn't upload properly/)
await says('a file from another folder is refused', async () => {
  await db.query(`insert into storage.objects (bucket_id, name) values ('applications', 'elsewhere/x/CV.pdf')`)
  return submit({ files: [{ name: 'CV.pdf', path: 'elsewhere/x/CV.pdf' }] })
}, /didn't upload properly/)
await says('a bad email is refused', () => submit({ email: 'not-an-email' }), /valid email/)
await says('a date of birth under 15 years ago is refused', () => submit({ dob: new Date().toISOString().slice(0, 10) }), /valid date of birth/)
let code
await ok('a complete application goes in', async () => { const r = await submit({ answers: { ...answers, extra: 'not on the form' } }); code = r.rows[0].code; return r }, r => r.rows[0].code === 'AGS-001')
await ok('...with the consent time', () => db.query(`select consented_at is not null as c, attachments from public.applicant_identities ai join public.applicants a on a.id = ai.applicant_id where a.code = $1 and a.intake_id = $2`, [code, intake]), r => r.rows[0].c === true && r.rows[0].attachments[0].path === cv1)
await ok('...only the form\'s answers are kept', () => db.query(`select answers from public.applicants where code = $1 and intake_id = $2`, [code, intake]), r => Object.keys(r.rows[0].answers).sort().join() === 'project_led,why_join')
await ok('...and it is eligible', () => db.query(`select stage from public.applicants where code = $1 and intake_id = $2`, [code, intake]), r => r.rows[0].stage === 'applied')
await says('the same email again (any capitals) is refused', () => submit({ email: ' AMINA@x.ng ', files: [{ name: 'My CV.docx', path: cv2 }] }), /already been received for this intake/)
await says('someone else cannot attach the first applicant\'s CV', () => submit({ email: 'tunde@x.ng', files: [{ name: 'CV.pdf', path: cv1 }] }), /didn't upload properly/)
await ok('a second applicant with their own CV goes in', () => submit({ name: 'Tunde Ola', email: 'tunde@x.ng', files: [{ name: 'My CV.docx', path: cv2 }] }), r => r.rows[0].code === 'AGS-002')
const cv3 = `${intake}/44444444-4444-4444-8444-444444444444/CV.pdf`
await upload(cv3)
await ok('an over-age applicant goes in as not eligible', async () => { await submit({ name: 'Old Applicant', email: 'old@x.ng', dob: '1980-01-01', files: [{ name: 'CV.pdf', path: cv3 }] }); return db.query(`select stage from public.applicants where code = 'AGS-003' and intake_id = $1`, [intake]) }, r => r.rows[0].stage === 'not_eligible')
await ok('only one submit_application() exists', () => db.query(`select count(*)::int as n from pg_proc where proname = 'submit_application'`), r => r.rows[0].n === 1)

console.log('-- deleting unsuccessful applications')
const ids = {}
for (const r of (await db.query(`select id, code from public.applicants where intake_id = $1`, [intake])).rows) ids[r.code] = r.id
await db.query(`update public.applicants set stage = 'declined' where id = $1`, [ids['AGS-002']])
await says('not before applications close', () => as('onyinye', `select public.purge_unsuccessful_applications($1)`, [intake]), /once applications close/)
await db.query(`update public.recruitment_intakes set opens_on = current_date - 60, closes_on = current_date - 1 where id = $1`, [intake])
await ok('the form says closed once the closing day has passed', () => win('anon'), none)
await says('anon cannot delete', () => as('anon', `select public.purge_unsuccessful_applications($1)`, [intake]), /permission denied/)
await says('an admin cannot delete', () => as('pauline', `select public.purge_unsuccessful_applications($1)`, [intake]), /Only Recruitment and the Curator/)
await says('a plain Shaper cannot delete', () => as('ada', `select public.purge_unsuccessful_applications($1)`, [intake]), /Only Recruitment and the Curator/)
await ok('Recruitment deletes the declined and not-eligible ones', () => as('onyinye', `select public.purge_unsuccessful_applications($1) as n`, [intake]), r => r.rows[0].n === 2)
await ok('...the applicant still in the pipeline stays', () => db.query(`select code from public.applicants where intake_id = $1`, [intake]), r => r.rows.map(x => x.code).join() === 'AGS-001')
await ok('...the names and contact details went with them', () => db.query(`select count(*)::int as n from public.applicant_identities where applicant_id = any($1::uuid[])`, [[ids['AGS-002'], ids['AGS-003']]]), r => r.rows[0].n === 0)
await ok('...and it is in the access log', () => db.query(`select details from public.access_log where action = 'applications_deleted'`), r => /2 unsuccessful application\(s\) from the 2027 intake/.test(r.rows[0]?.details ?? ''))
await says('submitting after the closing day is refused', () => submit({ email: 'late@x.ng' }), /not open/)

console.log('-- running 014 again changes nothing')
await runFile(db, migration('014_apply.sql'), '014_apply.sql (second run)')
await ok('still one submit_application()', () => db.query(`select count(*)::int as n from pg_proc where proname = 'submit_application'`), r => r.rows[0].n === 1)
await ok('anon can still call the form\'s two functions', () => db.query(`select has_function_privilege('anon', 'public.application_window()', 'execute') as a, has_function_privilege('anon', 'public.submit_application(uuid, text, text, text, date, text, boolean, text, jsonb, jsonb, boolean, text)', 'execute') as b, has_function_privilege('anon', 'public.purge_unsuccessful_applications(uuid)', 'execute') as c`), r => r.rows[0].a && r.rows[0].b && !r.rows[0].c)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
