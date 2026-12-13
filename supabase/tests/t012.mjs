// 012_recruitment.sql and the Recruitment page: the reviewer pool and assignments, save_review() and complete
// reviews, the stage moves along the pipeline, and applications staying as the applicant sent them
import { setup, SCHEMA, runFile, migration } from './run.mjs'
// 001-012 only: 014 replaces submit_application() (t014.mjs)
const db = await setup(SCHEMA.slice(0, SCHEMA.indexOf('012_recruitment.sql') + 1))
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
async function says(label, fn, pattern) {
  try { await fn(); fail++; console.log('**FAIL  ' + label + ' -> was allowed') }
  catch (e) { if (pattern.test(e.message)) { pass++; console.log('  pass  ' + label + ' (' + e.message.slice(0, 80) + ')') } else { fail++; console.log('**FAIL  ' + label + ' -> wrong message: ' + e.message) } }
}
const none = r => r.rows.length === 0 || r.affectedRows === 0
const one = r => r.rows.length === 1

await person('uthman', 'Super Admin', 'super_admin')
await person('pauline', 'Admin', 'admin')
await person('onyinye', 'Recruitment Member', 'shaper', [['recruitment', 'member']])
await person('solape', 'The Curator', 'shaper', [['curatorship', 'lead']])
await person('vice', 'Vice Curator', 'shaper', [['curatorship', 'co-lead']])
await person('rev1', 'Reviewer One', 'shaper')
await person('rev2', 'Reviewer Two', 'shaper')
await person('ada', 'Plain Shaper', 'shaper')
await person('alum', 'Alum', 'alumni')

console.log('-- an intake, its criteria and four applications')
let intake, other
const crit = []
await ok('Recruitment opens an intake', async () => {
  const r = await as('onyinye', `insert into public.recruitment_intakes (name, opens_on, closes_on, interviews_label) values ('2027 intake', current_date - 5, current_date + 30, 'Feb 2027') returning id`)
  intake = r.rows[0].id; return r
}, one)
await ok('...with two criteria', async () => {
  const r = await as('onyinye', `insert into public.recruitment_criteria (intake_id, label, sort_order) values ($1, 'Leadership', 1), ($1, 'Community impact', 2) returning id`, [intake])
  crit.push(...r.rows.map(x => x.id)); return r
}, r => r.rows.length === 2)
await ok('a super admin edits the intake settings', () => as('uthman', `update public.recruitment_intakes set interviews_label = 'Feb 2027 (Saturdays)' where id = $1 returning id`, [intake]), one)
other = (await db.query(`insert into public.recruitment_intakes (name, opens_on, closes_on) values ('Old intake', '2020-01-01', '2020-02-01') returning id`)).rows[0].id
const otherCrit = (await db.query(`insert into public.recruitment_criteria (intake_id, label) values ($1, 'Old criterion') returning id`, [other])).rows[0].id
const apply = (name, email, dob, abuja = true) =>
  as('anon', `select public.submit_application($1, $2, $3, '0800', $4, 'Abuja', $5, 'Climate, waste', '{"why_join": "To serve", "project_led": "A clean-up"}'::jsonb, '[{"name": "CV.pdf", "path": "x/y/CV.pdf"}]'::jsonb) as code`, [intake, name, email, dob, abuja])
for (const [n, e, d, a] of [['Amina Bello', 'amina@x.ng', '2000-03-01', true], ['Tunde Ola', 'tunde@x.ng', '1999-05-05', true], ['Chika Obi', 'chika@x.ng', '2001-07-07', true], ['Old Applicant', 'old@x.ng', '1980-01-01', true]])
  await ok(`${n} applies`, () => apply(n, e, d, a), one)
const app = {}
for (const r of (await db.query(`select id, code, stage from public.applicants order by number`)).rows) app[r.code] = r.id
await ok('the over-age applicant is not eligible', () => db.query(`select stage, is_eligible from public.applicants where id = $1`, [app['AGS-004']]), r => r.rows[0].stage === 'not_eligible' && r.rows[0].is_eligible === false)

console.log('-- the reviewer pool')
await ok('Recruitment picks two reviewers for the intake', () => as('onyinye', `insert into public.recruitment_reviewers (intake_id, profile_id) values ($1, $2), ($1, $3) returning profile_id`, [intake, P.rev1.p, P.rev2.p]), r => r.rows.length === 2)
await ok('the Curator picks a reviewer', () => as('solape', `insert into public.recruitment_reviewers (intake_id, profile_id) values ($1, $2) returning profile_id`, [intake, P.onyinye.p]), one)
await says('alumni cannot be picked', () => as('onyinye', `insert into public.recruitment_reviewers (intake_id, profile_id) values ($1, $2)`, [intake, P.alum.p]), /Only current Shapers/)
await denied('an admin cannot pick reviewers', () => as('pauline', `insert into public.recruitment_reviewers (intake_id, profile_id) values ($1, $2)`, [intake, P.ada.p]))
await denied('a super admin cannot pick reviewers', () => as('uthman', `insert into public.recruitment_reviewers (intake_id, profile_id) values ($1, $2)`, [intake, P.ada.p]))
await denied('the Vice Curator cannot pick reviewers', () => as('vice', `insert into public.recruitment_reviewers (intake_id, profile_id) values ($1, $2)`, [intake, P.ada.p]))
await ok('a picked reviewer sees their own pool row (their menu item)', () => as('rev1', `select intake_id from public.recruitment_reviewers`), one)
await ok('someone not picked sees none', () => as('ada', `select intake_id from public.recruitment_reviewers`), none)

console.log('-- assigning applicants')
const assign = (key, code, rev) => as(key, `insert into public.applicant_assignments (applicant_id, reviewer_id) values ($1, $2) returning assigned_by`, [app[code], P[rev].p])
await ok('Recruitment assigns reviewer one to AGS-001', () => assign('onyinye', 'AGS-001', 'rev1'), r => r.rows[0].assigned_by === P.onyinye.p)
await ok('...and reviewer two', () => assign('onyinye', 'AGS-001', 'rev2'), one)
await ok('...and reviewer one to AGS-002', () => assign('onyinye', 'AGS-002', 'rev1'), one)
await says('someone not picked for the intake cannot be assigned', () => assign('onyinye', 'AGS-003', 'ada'), /Pick this person as a reviewer/)
await says('an ineligible applicant gets no reviewers', () => assign('onyinye', 'AGS-004', 'rev1'), /Only eligible applicants/)
await denied('a reviewer cannot assign themselves', () => assign('rev2', 'AGS-002', 'rev2'))
await ok('reviewer one sees two applicants', () => as('rev1', `select code from public.applicants order by code`), r => r.rows.map(x => x.code).join() === 'AGS-001,AGS-002')
await ok('...their answers and eligibility', () => as('rev1', `select answers ->> 'why_join' as a, age, lives_in_abuja from public.applicants where id = $1`, [app['AGS-001']]), r => r.rows[0].a === 'To serve' && r.rows[0].lives_in_abuja === true)
await ok('...but no names or CVs yet', () => as('rev1', `select full_name from public.applicant_identities`), none)
await ok('a picked Shaper with no assignments sees no applicants', () => as('ada', `select id from public.applicants`), none)

console.log('-- save_review()')
const save = (key, code, scores, rec, submit, comment = 'Strong community record.') =>
  as(key, `select public.save_review($1, $2::jsonb, $3, $4, $5) as id`, [app[code], JSON.stringify(scores), comment, rec, submit])
let r1
await ok('reviewer one saves a draft with one score', async () => { const r = await save('rev1', 'AGS-001', { [crit[0]]: 4 }, null, false); r1 = r.rows[0].id; return r }, one)
await ok('...it is still a draft', () => as('rev1', `select submitted_at, comment from public.applicant_reviews where id = $1`, [r1]), r => r.rows[0].submitted_at === null && r.rows[0].comment === 'Strong community record.')
await ok('...saving again replaces the scores, not adds to them', async () => { await save('rev1', 'AGS-001', { [crit[0]]: 3 }, 'hold', false); return as('rev1', `select score from public.applicant_review_scores where review_id = $1`, [r1]) }, r => r.rows.length === 1 && r.rows[0].score === 3)
await says('submitting with a criterion missing is refused', () => save('rev1', 'AGS-001', { [crit[0]]: 4 }, 'interview', true), /Score every criterion/)
await says('submitting without a recommendation is refused', () => save('rev1', 'AGS-001', { [crit[0]]: 4, [crit[1]]: 5 }, null, true), /Choose interview, hold or decline/)
await says('a score outside 1-5 is refused', () => save('rev1', 'AGS-001', { [crit[0]]: 6, [crit[1]]: 5 }, 'interview', false), /check constraint/)
await says('an unknown recommendation is refused', () => save('rev1', 'AGS-001', {}, 'maybe', false), /Choose interview/)
await ok('a criterion from another intake is ignored', async () => { await save('rev1', 'AGS-001', { [crit[0]]: 4, [otherCrit]: 5 }, null, false); return as('rev1', `select criterion_id from public.applicant_review_scores where review_id = $1`, [r1]) }, r => r.rows.length === 1 && r.rows[0].criterion_id === crit[0])
await ok('a complete review is submitted', () => save('rev1', 'AGS-001', { [crit[0]]: 4, [crit[1]]: 5 }, 'interview', true), one)
await ok('...it is stamped as submitted', () => as('rev1', `select submitted_at is not null as s, recommendation from public.applicant_reviews where id = $1`, [r1]), r => r.rows[0].s === true && r.rows[0].recommendation === 'interview')
await says('...and cannot be changed afterwards', () => save('rev1', 'AGS-001', { [crit[0]]: 1, [crit[1]]: 1 }, 'decline', false), /cannot be changed|row-level security/)
await ok('...its scores are unchanged', () => db.query(`select sum(score)::int as s from public.applicant_review_scores where review_id = $1`, [r1]), r => r.rows[0].s === 9)
await says('a Shaper who is not assigned cannot review', () => save('ada', 'AGS-001', { [crit[0]]: 4, [crit[1]]: 5 }, 'interview', false), /row-level security|permission/)
await denied('a reviewer cannot review an applicant assigned to someone else', () => save('rev2', 'AGS-002', { [crit[0]]: 4 }, null, false))
await denied('anon cannot call save_review', () => as('anon', `select public.save_review($1, '{}'::jsonb, null, null, false)`, [app['AGS-001']]))
await says('a review inserted as submitted without scores is refused', () => as('rev2', `insert into public.applicant_reviews (applicant_id, reviewer_id, recommendation, submitted_at) values ($1, $2, 'interview', now())`, [app['AGS-001'], P.rev2.p]), /Score every criterion/)
await says('a draft cannot be submitted by hand without its scores', async () => {
  await as('rev2', `insert into public.applicant_reviews (applicant_id, reviewer_id, recommendation) values ($1, $2, 'hold')`, [app['AGS-001'], P.rev2.p])
  return as('rev2', `update public.applicant_reviews set submitted_at = now() where applicant_id = $1 and reviewer_id = $2`, [app['AGS-001'], P.rev2.p])
}, /Score every criterion/)
await ok('AGS-001 is still "applied" with one review in', () => db.query(`select stage from public.applicants where id = $1`, [app['AGS-001']]), r => r.rows[0].stage === 'applied')
await ok('reviewer two submits (their draft is picked up)', () => save('rev2', 'AGS-001', { [crit[0]]: 3, [crit[1]]: 4 }, 'hold', true), one)
await ok('...one review each, no duplicates', () => db.query(`select count(*)::int as n from public.applicant_reviews where applicant_id = $1`, [app['AGS-001']]), r => r.rows[0].n === 2)
await ok('...and AGS-001 is "reviewed"', () => db.query(`select stage from public.applicants where id = $1`, [app['AGS-001']]), r => r.rows[0].stage === 'reviewed')
await ok('reviewers see only their own review', () => as('rev2', `select reviewer_id from public.applicant_reviews`), r => r.rows.length === 1 && r.rows[0].reviewer_id === P.rev2.p)
await ok('Recruitment sees both reviews and all scores', () => as('onyinye', `select s.score from public.applicant_review_scores s join public.applicant_reviews r on r.id = s.review_id where r.applicant_id = $1`, [app['AGS-001']]), r => r.rows.length === 4)

console.log('-- criteria with scores')
await says('a super admin cannot remove a criterion reviewers have scored', () => as('uthman', `delete from public.recruitment_criteria where id = $1`, [crit[0]]), /Rename it instead/)
await says('...nor can Recruitment', () => as('onyinye', `delete from public.recruitment_criteria where id = $1`, [crit[1]]), /Rename it instead/)
await ok('...but it can be renamed', () => as('onyinye', `update public.recruitment_criteria set label = 'Leadership so far' where id = $1 returning label`, [crit[0]]), one)
await ok('a criterion with no scores can be removed', async () => {
  const id = (await as('onyinye', `insert into public.recruitment_criteria (intake_id, label) values ($1, 'Spare') returning id`, [intake])).rows[0].id
  return as('onyinye', `delete from public.recruitment_criteria where id = $1 returning id`, [id])
}, one)
await ok('the SQL editor can still delete a whole intake with scored criteria', async () => {
  const i = (await db.query(`insert into public.recruitment_intakes (name, opens_on, closes_on) values ('Throwaway', '2021-01-01', '2021-02-01') returning id`)).rows[0].id
  const c = (await db.query(`insert into public.recruitment_criteria (intake_id, label) values ($1, 'C') returning id`, [i])).rows[0].id
  const a = (await db.query(`insert into public.applicants (intake_id, number, code) values ($1, 1, 'AGS-001') returning id`, [i])).rows[0].id
  const rv = (await db.query(`insert into public.applicant_reviews (applicant_id, reviewer_id) values ($1, $2) returning id`, [a, P.rev1.p])).rows[0].id
  await db.query(`insert into public.applicant_review_scores (review_id, criterion_id, score) values ($1, $2, 3)`, [rv, c])
  await db.query(`delete from public.applicants where intake_id = $1`, [i])
  await db.query(`delete from public.recruitment_intakes where id = $1`, [i])
  return db.query(`select count(*)::int as n from public.recruitment_criteria where id = $1`, [c])
}, r => r.rows[0].n === 0)

console.log('-- stage moves')
const move = (key, code, stage) => as(key, `update public.applicants set stage = $2 where id = $1 returning stage, is_eligible`, [app[code], stage])
await denied('a reviewer cannot move the stage', () => move('rev1', 'AGS-001', 'interview'), none)
await denied('an admin cannot move the stage', () => move('pauline', 'AGS-001', 'interview'), none)
await denied('a super admin cannot move the stage', () => move('uthman', 'AGS-001', 'interview'), none)
await denied('the Vice Curator cannot move the stage', () => move('vice', 'AGS-001', 'interview'), none)
await says('reviewed cannot jump to offer', () => move('onyinye', 'AGS-001', 'offer'), /cannot move from reviewed to offer/)
await ok('Recruitment moves AGS-001 to interview', () => move('onyinye', 'AGS-001', 'interview'), r => r.rows[0]?.stage === 'interview')
await ok('...now reviewer one sees the name and CV', () => as('rev1', `select full_name, attachments from public.applicant_identities`), r => r.rows.length === 1 && r.rows[0].full_name === 'Amina Bello')
await says('interview cannot be set to joined by hand', () => move('onyinye', 'AGS-001', 'joined'), /Mark as joined/)
await ok('the Curator makes an offer', () => move('solape', 'AGS-001', 'offer'), r => r.rows[0]?.stage === 'offer')
await says('an offer cannot go back to interview', () => move('onyinye', 'AGS-001', 'interview'), /cannot move from offer to interview/)
let joined
await ok('admit_applicant() still marks them as joined', async () => { const r = await as('onyinye', `select public.admit_applicant($1) as p`, [app['AGS-001']]); joined = r.rows[0].p; return db.query(`select stage, profile_id from public.applicants where id = $1`, [app['AGS-001']]) }, r => r.rows[0].stage === 'joined' && r.rows[0].profile_id === joined)
await ok('...with a Shaper profile', () => db.query(`select workspace_role from public.profiles where id = $1`, [joined]), r => r.rows[0].workspace_role === 'shaper')
await says('a joined applicant does not move again', () => move('onyinye', 'AGS-001', 'declined'), /cannot move from joined/)
await ok('Recruitment puts AGS-002 on hold', () => move('onyinye', 'AGS-002', 'on_hold'), r => r.rows[0]?.stage === 'on_hold')
await ok('...declines it', () => move('onyinye', 'AGS-002', 'declined'), r => r.rows[0]?.stage === 'declined')
await says('...declined cannot go straight to interview', () => move('onyinye', 'AGS-002', 'interview'), /cannot move from declined to interview/)
await ok('...reopens it (on hold)', () => move('onyinye', 'AGS-002', 'on_hold'), r => r.rows[0]?.stage === 'on_hold')
await ok('...and moves it to interview', () => move('onyinye', 'AGS-002', 'interview'), r => r.rows[0]?.stage === 'interview')
await ok('Recruitment marks the over-age applicant eligible by hand', () => move('onyinye', 'AGS-004', 'applied'), r => r.rows[0]?.stage === 'applied' && r.rows[0].is_eligible === true)
await ok('...who can now be assigned', () => assign('onyinye', 'AGS-004', 'rev2'), one)
await ok('...and can be marked not eligible again', () => move('onyinye', 'AGS-004', 'not_eligible'), r => r.rows[0]?.stage === 'not_eligible' && r.rows[0].is_eligible === false)
await says('is_eligible does not change on its own', async () => {
  const r = await as('onyinye', `update public.applicants set is_eligible = true where id = $1 returning is_eligible`, [app['AGS-004']])
  if (r.rows[0]?.is_eligible === false) throw new Error('kept: follows the stage')
  return r
}, /kept: follows the stage/)

console.log('-- an application stays as it was sent')
await says('Recruitment cannot change the answers', () => as('onyinye', `update public.applicants set answers = '{}'::jsonb where id = $1`, [app['AGS-003']]), /stays as the applicant sent it/)
await says('...or the code', () => as('onyinye', `update public.applicants set code = 'AGS-999' where id = $1`, [app['AGS-003']]), /stays as the applicant sent it/)
await says('...or the age', () => as('onyinye', `update public.applicants set age = 20 where id = $1`, [app['AGS-003']]), /stays as the applicant sent it/)
await ok('the SQL editor can still change anything', async () => { await db.query(`update public.applicants set focus_areas = 'Education' where id = $1`, [app['AGS-003']]); return db.query(`select focus_areas from public.applicants where id = $1`, [app['AGS-003']]) }, r => r.rows[0].focus_areas === 'Education')

console.log('-- the trash')
await ok('Recruitment moves an application to the trash', () => as('onyinye', `update public.applicants set deleted_at = now() where id = $1 returning deleted_by`, [app['AGS-003']]), r => r.rows[0]?.deleted_by === P.onyinye.p)
await says('...it can no longer be assigned', () => db.query(`select 1`).then(() => assign('onyinye', 'AGS-003', 'rev1')), /no longer in the pipeline/)
await ok('...and is restored', () => as('onyinye', `update public.applicants set deleted_at = null where id = $1 returning deleted_by`, [app['AGS-003']]), r => r.rows[0] && r.rows[0].deleted_by === null)

console.log('-- the numbers')
await ok('an admin sees the counts by stage', () => as('pauline', `select stage, applicants from public.recruitment_counts($1) order by stage`, [intake]), r => r.rows.length >= 3)
await ok('a reviewer sees no counts', () => as('rev1', `select * from public.recruitment_counts($1)`, [intake]), none)

console.log('-- access ends with the role')
await db.query(`update public.profiles set workspace_role = 'alumni' where id = $1`, [P.rev1.p])
await ok('a reviewer who becomes alumni sees no applicants', () => as('rev1', `select id from public.applicants`), none)
await says('...and cannot be assigned more', () => assign('onyinye', 'AGS-003', 'rev1'), /Only current Shapers/)
await db.query(`update public.profiles set workspace_role = 'shaper' where id = $1`, [P.rev1.p])

console.log('-- running 012 again changes nothing')
await runFile(db, migration('012_recruitment.sql'), '012_recruitment.sql (second run)')
for (const [tbl, tg] of [['applicants', 'applicants_stage_guard'], ['recruitment_reviewers', 'recruitment_reviewers_guard'], ['applicant_assignments', 'applicant_assignments_guard'], ['applicant_reviews', 'applicant_reviews_submit_guard'], ['recruitment_criteria', 'recruitment_criteria_delete_guard']])
  await ok(`one ${tg}`, () => db.query(`select count(*)::int as n from pg_trigger where tgrelid = $1::regclass and tgname = $2`, ['public.' + tbl, tg]), r => r.rows[0].n === 1)
await says('the stage rules still hold', () => move('onyinye', 'AGS-002', 'joined'), /Mark as joined/)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
