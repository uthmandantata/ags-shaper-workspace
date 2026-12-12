import { setup } from './run.mjs'
const db = await setup(['001_core.sql', '002_access.sql', '003_modules.sql'])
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

await person('solape', 'Solape Sonuga', 'super_admin', [['curatorship', 'lead', 'Curator']])
await person('ali', 'Ali Lawan', 'admin', [['secretariat', 'lead', 'Hub Secretary']])
await person('olamide', 'Olamide', 'shaper', [['communications', 'member']])
await person('maxwell', 'Maxwell Osarenkhoe', 'shaper', [['communications', 'lead']])
await person('ifechi', 'Ifechi Anikwe', 'shaper', [['climate-environment', 'lead']])
await person('onyinye', 'Onyinye Okoli', 'shaper', [['recruitment', 'chair', 'Recruitment Chair']])
await person('rev', 'Reviewer Two', 'shaper')
await person('emmanuel', 'Emmanuel Daniel', 'shaper', [['finance', 'lead']])
await person('nelson', 'Nelson Akpofe', 'shaper', [['impact-office', 'lead', 'Lead, Impact Office']])
await person('alum', 'Old Alum', 'alumni')
await person('pauline', 'Pauline Aimi Okoeguale', 'admin', [['curatorship', 'co-lead', 'Vice Curator']])
const climate = (await db.query(`select id from public.committees where slug='climate-environment'`)).rows[0].id

console.log('-- login linking')
await ok('login linked to existing profile', () => db.query(`select 1 from public.profiles p join auth.users u on u.id = p.user_id where u.email = 'olamide@x.ng'`), n(1))

console.log('-- projects')
let idea
await ok('shaper proposes an idea as owner', async () => { idea = (await as('olamide', `insert into public.projects (title, focus_area, owner_id) values ('Water point', 'health', $1) returning id, created_by`, [P.olamide.p])).rows[0]; return { rows: [idea] } }, r => r.rows[0].created_by === P.olamide.p)
await denied('shaper cannot create a project owned by someone else', () => as('olamide', `insert into public.projects (title, focus_area, owner_id) values ('X', 'health', $1)`, [P.ifechi.p]))
let rec
await ok('lead creates a project for their committee', async () => { rec = (await as('ifechi', `insert into public.projects (title, focus_area, committee_id, owner_id, stage) values ('Recycle for Education', 'climate', $1, $2, 'active') returning id`, [climate, P.ifechi.p])).rows[0].id; return { rows: [1] } })
await denied('shaper cannot edit a project they do not own', () => as('olamide', `update public.projects set next_step='x' where id=$1 returning id`, [rec]), none)
await denied('shaper cannot set spent_amount', () => as('olamide', `update public.projects set spent_amount = 999 where id=$1 returning spent_amount`, [idea.id]), r => r.rows[0]?.spent_amount === '0.00')
await denied('alumni cannot see projects', () => as('alum', `select * from public.projects`), none)
await denied('shaper cannot post an update on a project they are not on', () => as('olamide', `insert into public.project_updates (project_id, body) values ($1, 'hi')`, [rec]))
await ok('owner adds a member', () => as('ifechi', `insert into public.project_members (project_id, profile_id, part) values ($1, $2, 'copy')`, [rec, P.olamide.p]))
await ok('member posts an update', () => as('olamide', `insert into public.project_updates (project_id, body) values ($1, 'moved') returning author_id`, [rec]), r => r.rows[0].author_id === P.olamide.p)
await denied('member cannot trash someone else\'s update', async () => { const id = (await as('ifechi', `insert into public.project_updates (project_id, body) values ($1, 'mine') returning id`, [rec])).rows[0].id; return as('olamide', `update public.project_updates set deleted_at = now() where id=$1 returning id`, [id]) }, none)
await ok('shaper trashes own idea', () => as('olamide', `update public.projects set deleted_at = now() where id=$1 returning deleted_by`, [idea.id]), r => r.rows[0].deleted_by === P.olamide.p)

console.log('-- tasks')
await ok('shaper adds own task', () => as('olamide', `insert into public.tasks (title, assignee_id) values ('Draft posts', $1)`, [P.olamide.p]))
await denied('shaper cannot assign a task to someone else', () => as('olamide', `insert into public.tasks (title, assignee_id) values ('x', $1)`, [P.ifechi.p]))
await ok('project lead assigns a project task', () => as('ifechi', `insert into public.tasks (title, assignee_id, project_id) values ('Print sheets', $1, $2)`, [P.olamide.p, rec]))
await ok('assignee marks it done', () => as('olamide', `update public.tasks set status='done' where title='Print sheets' returning completed_at`), r => r.rows[0]?.completed_at)

console.log('-- impact')
let m
await ok('project member logs a measure', async () => { m = (await as('olamide', `insert into public.impact_measures (project_id, measured_on, measure, value_text) values ($1, '2026-11-01', 'Kids', '12') returning id, status`, [rec])).rows[0]; return { rows: [m] } })
await denied('member cannot verify', () => as('olamide', `update public.impact_measures set status='verified' where id=$1`, [m.id]))
await ok('Impact Office verifies', () => as('nelson', `update public.impact_measures set status='verified' where id=$1 returning verified_by`, [m.id]), r => r.rows[0].verified_by === P.nelson.p)
await ok('editing a verified result by the author resets it', () => as('olamide', `update public.impact_measures set value_text='13' where id=$1 returning status`, [m.id]), r => r.rows[0].status === 'submitted')
await ok('alumni see only verified impact (none now)', () => as('alum', `select * from public.impact_measures`), n(0))
await ok('impact_results works for alumni', () => as('alum', `select * from public.impact_results()`), n(0))
await ok('shaper logs own hours', () => as('olamide', `insert into public.volunteer_hours (profile_id, worked_on, hours) values ($1, '2026-12-01', 3)`, [P.olamide.p]))
await denied('plain shaper cannot log hours for someone else', () => as('rev', `insert into public.volunteer_hours (profile_id, worked_on, hours) values ($1, '2026-12-01', 3)`, [P.ifechi.p]))

console.log('-- events')
let ev
await ok('admin (approves website changes) can put an event on the website', () => as('ali', `insert into public.events (title, starts_at, show_on_website) values ('GM', now(), true) returning id`), n(1))
await ok('Secretariat member creates event', async () => { await person('glory', 'Glory Eze', 'shaper', [['secretariat', 'member']]); ev = (await as('glory', `insert into public.events (title, starts_at) values ('December GM', now()) returning id`)).rows[0].id; return { rows: [1] } })
await denied('Secretariat member cannot show it on the website', () => as('glory', `update public.events set show_on_website=true where id=$1`, [ev]))
await ok('Communications shows it on the website', () => as('olamide', `update public.events set show_on_website=true where id=$1 returning id`, [ev]), n(1))
await denied('Communications cannot change the title', () => as('olamide', `update public.events set title='x' where id=$1`, [ev]))
await ok('anon sees the two public events', () => as('anon', `select id, title, starts_at from public.events`), n(2))
await denied('anon cannot read created_by', () => as('anon', `select created_by from public.events`))
await denied('shaper cannot read the check-in code', () => as('olamide', `select * from public.event_check_in_codes`), none)
const code = (await as('glory', `select code from public.event_check_in_codes where event_id=$1`, [ev])).rows[0]?.code
await ok('organiser reads the code; shaper checks in with it', () => as('rev', `select public.check_in($1) as e`, [code]), r => r.rows[0].e === ev)
await ok('alumni RSVP', () => as('alum', `insert into public.event_rsvps (event_id, profile_id, response) values ($1, $2, 'going')`, [ev, P.alum.p]))
await denied('cannot RSVP for someone else', () => as('olamide', `insert into public.event_rsvps (event_id, profile_id, response) values ($1, $2, 'going')`, [ev, P.rev.p]))

console.log('-- knowledge')
const folder = (await db.query(`select id from public.knowledge_folders where slug='templates'`)).rows[0].id
let kf
await ok('shaper upload is pending', async () => { kf = (await as('rev', `insert into public.knowledge_files (folder_id, title, file_path) values ($1, 'Budget', 'k/b.xls') returning id, status`, [folder])).rows[0]; return { rows: [kf] } }, r => r.rows[0].status === 'pending')
await ok('shapers without approve rights do not see the pending file', () => as('ifechi', `select 1 from public.knowledge_files where id=$1`, [kf.id]), n(0))
await denied('uploader cannot approve their own', () => as('rev', `update public.knowledge_files set status='approved' where id=$1`, [kf.id]))
await ok('Communications (publish) approves', () => as('maxwell', `update public.knowledge_files set status='approved' where id=$1 returning approved_by`, [kf.id]), r => r.rows[0].approved_by === P.maxwell.p)
await ok('lead (edit) uploads straight in', () => as('ifechi', `insert into public.knowledge_files (folder_id, title, file_path) values ($1, 'Plan', 'k/p.doc') returning status`, [folder]), r => r.rows[0].status === 'approved')

console.log('-- website resources')
let wr
await ok('lead adds a project report draft', async () => { wr = (await as('ifechi', `insert into public.website_resources (type, title, file_path) values ('project_report', 'Recycle report', 'r/x.pdf') returning id`)).rows[0].id; return { rows: [1] } })
await denied('lead cannot publish it', () => as('ifechi', `update public.website_resources set status='live' where id=$1`, [wr]))
await ok('lead submits it for approval', () => as('ifechi', `update public.website_resources set status='awaiting_approval' where id=$1 returning id`, [wr]), n(1))
await ok('Communications publishes the project report', () => as('maxwell', `update public.website_resources set status='live' where id=$1 returning published_by`, [wr]), r => r.rows[0].published_by === P.maxwell.p)
await denied('lead cannot edit it once live', () => as('ifechi', `update public.website_resources set title='y' where id=$1 returning id`, [wr]), none)
await denied('Communications cannot add an annual report', () => as('maxwell', `insert into public.website_resources (type, title) values ('annual_report', 'AR')`))
await ok('Impact Office adds an annual report and edits its live copy -> back to approval', async () => {
  const id = (await as('nelson', `insert into public.website_resources (type, title, file_path) values ('annual_report', 'AR 2026', 'r/ar.pdf') returning id`)).rows[0].id
  await as('ali', `update public.website_resources set status='live' where id=$1`, [id])
  return as('nelson', `update public.website_resources set title='AR 2026 v2' where id=$1 returning status`, [id]) }, r => r.rows[0].status === 'awaiting_approval')
await ok('anon sees one live resource', () => as('anon', `select id, title, file_path from public.website_resources`), n(1))

console.log('-- partners')
let pa
await denied('lead (view) cannot add a partner', () => as('ifechi', `insert into public.partners (name) values ('X')`))
await ok('admin adds a partner owned by a lead', async () => { pa = (await as('ali', `insert into public.partners (name, owner_id) values ('Recycling co', $1) returning id`, [P.ifechi.p])).rows[0].id; return { rows: [1] } })
await ok('relationship owner logs a contact', () => as('ifechi', `insert into public.partner_interactions (partner_id, happened_on, summary) values ($1, '2026-12-05', 'Intro call')`, [pa]))
await denied('plain shaper cannot see partners', () => as('rev', `select * from public.partners`), none)

console.log('-- money')
let mr
await ok('shaper requests money', async () => { mr = (await as('olamide', `insert into public.money_requests (amount, purpose, project_id, status) values (5000, 'Printing', $1, 'paid') returning id, status`, [rec])).rows[0]; return { rows: [mr] } }, r => r.rows[0].status === 'submitted')
await denied('another shaper cannot see it', () => as('rev', `select * from public.money_requests`), none)
await denied('admin cannot see it', () => as('ali', `select * from public.money_requests`), none)
await denied('Vice Curator (an admin) cannot see it', () => as('pauline', `select * from public.money_requests`), none)
await ok('the Curator sees it', () => as('solape', `select * from public.money_requests`), n(1))
await ok('a super admin who is not the Curator sees it', async () => { await person('uthman', 'Uthman Dantata', 'super_admin', [['technology-website', 'lead']]); return as('uthman', `select * from public.money_requests`) }, n(1))
await denied('requester cannot approve own request', () => as('olamide', `update public.money_requests set status='approved' where id=$1`, [mr.id]))
await ok('Finance pays it; project spent updates', async () => { await as('emmanuel', `update public.money_requests set status='paid' where id=$1`, [mr.id]); return db.query(`select spent_amount from public.projects where id=$1`, [rec]) }, r => r.rows[0].spent_amount === '5000.00')

console.log('-- recruitment')
const intake = (await db.query(`insert into public.recruitment_intakes (name, opens_on, closes_on) values ('2027 intake', current_date - 1, current_date + 30) returning id`)).rows[0].id
await db.query(`insert into public.recruitment_criteria (intake_id, label, sort_order) values ($1, 'Leadership', 1), ($1, 'Impact', 2)`, [intake])
let code1
await ok('anon applies', async () => { code1 = (await as('anon', `select public.submit_application($1, 'Ada Obi', 'ada@x.ng', '080', '2000-01-01', 'Abuja', true, 'Health', '{"why_join":"..."}'::jsonb) as c`, [intake])).rows[0].c; return { rows: [code1] } }, r => r.rows[0] === 'AGS-001')
await ok('over-age applicant is not eligible', () => as('anon', `select public.submit_application($1, 'Old Applicant', 'old@x.ng', null, '1980-01-01', 'Abuja', true, 'Civic', '{}'::jsonb)`, [intake]).then(() => db.query(`select stage from public.applicants where code='AGS-002'`)), r => r.rows[0].stage === 'not_eligible')
await denied('duplicate email refused', () => as('anon', `select public.submit_application($1, 'Ada Obi', 'ADA@x.ng', '080', '2000-01-01', 'Abuja', true, 'Health', '{}'::jsonb)`, [intake]))
await denied('anon cannot read applicants', () => as('anon', `select * from public.applicants`))
await denied('super admin who is not Curator or Recruitment sees no applicants', () => as('uthman', `select * from public.applicants`), none)
await denied('admin sees no applicants', () => as('ali', `select * from public.applicants`), none)
await ok('admin sees the counts', () => as('ali', `select * from public.recruitment_counts($1)`, [intake]), r => r.rows.length === 2)
await ok('Curator sees applicants', () => as('solape', `select * from public.applicants`), n(2))
await denied('Vice Curator does not see applicants', () => as('pauline', `select * from public.applicants`), none)
await denied('Vice Curator does not see applicant names', () => as('pauline', `select * from public.applicant_identities`), none)
await ok('Vice Curator (an admin) sees the numbers', () => as('pauline', `select * from public.recruitment_counts($1)`, [intake]), r => r.rows.length === 2)
const app1 = (await db.query(`select id from public.applicants where code='AGS-001'`)).rows[0].id
await ok('Recruitment assigns two reviewers', () => as('onyinye', `insert into public.applicant_assignments (applicant_id, reviewer_id) values ($1, $2), ($1, $3)`, [app1, P.rev.p, P.olamide.p]))
await ok('reviewer sees assigned applicant only', () => as('rev', `select code from public.applicants`), n(1))
await denied('reviewer cannot see the name before interview', () => as('rev', `select * from public.applicant_identities`), none)
const crit = (await db.query(`select id from public.recruitment_criteria order by sort_order`)).rows.map(r => r.id)
async function review(key) {
  const id = (await as(key, `insert into public.applicant_reviews (applicant_id, reviewer_id, comment, recommendation) values ($1, $2, 'ok', 'interview') returning id`, [app1, P[key].p])).rows[0].id
  await as(key, `insert into public.applicant_review_scores (review_id, criterion_id, score) values ($1, $2, 4), ($1, $3, 5)`, [id, crit[0], crit[1]])
  await as(key, `update public.applicant_reviews set submitted_at = now() where id=$1`, [id]); return id
}
let r1
await ok('reviewer 1 scores and submits', async () => { r1 = await review('rev'); return { rows: [1] } })
await denied('reviewer 2 cannot see reviewer 1\'s scores', () => as('olamide', `select * from public.applicant_review_scores`), none)
await denied('submitted review cannot change', () => as('rev', `update public.applicant_review_scores set score = 1 where review_id=$1 returning score`, [r1]), none)
await ok('after both reviews the applicant is "reviewed"', async () => { await review('olamide'); return db.query(`select stage from public.applicants where id=$1`, [app1]) }, r => r.rows[0].stage === 'reviewed')
await denied('reviewer cannot move the stage', () => as('rev', `update public.applicants set stage='interview' where id=$1 returning id`, [app1]), none)
await ok('Recruitment moves to interview; reviewer now sees the name', async () => { await as('onyinye', `update public.applicants set stage='interview' where id=$1`, [app1]); return as('rev', `select full_name from public.applicant_identities`) }, n(1))
await ok('offer then admit creates a Shaper profile', async () => { await as('onyinye', `update public.applicants set stage='offer' where id=$1`, [app1]); return as('onyinye', `select public.admit_applicant($1) as p`, [app1]).then(r => db.query(`select workspace_role from public.profiles where id=$1`, [r.rows[0].p])) }, r => r.rows[0].workspace_role === 'shaper')

console.log('-- handover')
await db.query(`update public.committee_memberships set title='Lead, Impact Office' where profile_id=$1`, [P.nelson.p])
await ok('admin starts handover season', () => as('ali', `select public.start_handover_season() as n`), r => r.rows[0].n === 9)
await ok('Hub Secretary holder found', () => db.query(`select holder_id from public.handover_notes n join public.leadership_roles r on r.id=n.role_id where r.title='Hub Secretary'`), r => r.rows[0].holder_id === P.ali.p)
await ok('holder writes their note', () => as('uthman', `update public.handover_notes set open_items = array['Renew domain'], status='in_progress' where holder_id=$1 returning id`, [P.uthman.p]), n(1))
await denied('holder cannot hand the role to someone else', () => as('nelson', `update public.handover_notes set holder_id=$2 where holder_id=$1`, [P.nelson.p, P.rev.p]))
await denied('plain shaper cannot see handover notes', () => as('rev', `select * from public.handover_notes`), none)

console.log('-- access log and trash')
await ok('role change is logged', async () => { await as('solape', `update public.profiles set workspace_role='admin' where id=$1`, [P.rev.p]); return as('solape', `select details from public.access_log where action='role_changed'`) }, n(1))
await denied('admin cannot read the access log', () => as('ali', `select * from public.access_log`), none)
await denied('nobody writes the access log directly', () => as('solape', `insert into public.access_log (action, details) values ('x', 'y')`))
await ok('empty_trash removes old trash', async () => { await db.query(`update public.projects set deleted_at = now() - interval '31 days' where id=$1`, [idea.id]); return db.query(`select public.empty_trash() as n`) }, r => r.rows[0].n >= 1)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
