// 017_elections.sql: the first half of the Elections screens. Drafts seen only by the Chair and observer, the
// campaign end date and rules box, self-nomination inside the nominations window, the Chair's decision on each
// nomination, campaign pages (complete before submitting, video link up to 60 seconds), nominations closing by the
// clock (election_sync), publishing all pages together, questions to every candidate for a position, the
// eligibility list for the Chair and observer, and super admins getting exactly the Shaper view.
import { setup, SCHEMA, runFile, migration } from './run.mjs'
const db = await setup(SCHEMA)
let pass = 0, fail = 0
const P = {}
async function person(key, name, role, comms = []) {
  const u = (await db.query(`insert into auth.users (email, email_confirmed_at) values ($1, null) returning id`, [key + '@x.ng'])).rows[0].id
  const p = (await db.query(`insert into public.profiles (full_name, workspace_role, headline, joined_year) values ($1, $2, $3, 2024) returning id`, [name, role, name + ' role'])).rows[0].id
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
  try { const r = await fn(); if (check && !check(r)) throw new Error('check failed: ' + JSON.stringify(r?.rows ?? r)); pass++; console.log('  pass  ' + label) }
  catch (e) { fail++; console.log('**FAIL  ' + label + ' -> ' + e.message) }
}
async function refused(label, fn, pattern) {
  try { await fn(); fail++; console.log('**FAIL  ' + label + ' -> was allowed') }
  catch (e) { if (pattern.test(e.message)) { pass++; console.log('  pass  ' + label + ' (' + e.message.slice(0, 80) + ')') } else { fail++; console.log('**FAIL  ' + label + ' -> wrong error: ' + e.message) } }
}
const none = r => r.rows.length === 0
const n = k => r => r.rows.length === k
const val = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0] ?? {})[0]
const q = (s, p) => db.query(s, p)

await person('luke', 'Luke Alade', 'shaper', [['elections', 'chair']])
await person('uthman', 'Uthman Dantata', 'super_admin', [['elections', 'co-lead']])
await person('solape', 'Solape Sonuga', 'super_admin', [['curatorship', 'lead']])
await person('obs', 'Observer Alum', 'alumni')
await person('a', 'Cand A', 'shaper'); await person('b', 'Cand B', 'shaper'); await person('d', 'Cand D', 'shaper')
await person('sa', 'Super Cand', 'super_admin')
await person('v', 'Voter V', 'shaper'); await person('alum', 'Alum', 'alumni')

// The whole timeline as SQL, with any date replaced
const dates = (over = {}) => Object.entries({
  nominations_open_at: `now() - interval '1 hour'`, nominations_close_at: `now() + interval '1 day'`,
  campaign_open_at: `now() + interval '2 days'`, campaign_close_at: `now() + interval '5 days'`,
  voting_open_at: `now() + interval '6 days'`, voting_close_at: `now() + interval '6 days 9 hours'`, ...over,
}).map(([k, v]) => `${k} = ${v}`).join(', ')

console.log('-- setting up: the draft is the Chair\'s and the observer\'s alone')
let E
await ok('the Elections Chair creates a draft election', async () => { E = (await as('luke', `insert into public.elections (title, year, chair_id) values ('2027 leadership election', 2027, $1) returning id, status, rules`, [P.luke.p])).rows[0]; return { rows: [E] } }, r => r.rows[0].status === 'draft' && r.rows[0].rules.length === 5 && r.rows[0].rules[4] === 'Ties go to a run-off within 3 days')
E = E.id
await ok('...adds positions', () => as('luke', `insert into public.election_positions (election_id, title, sort_order) values ($1, 'Curator', 1), ($1, 'Vice Curator', 2), ($1, 'Lead, Finance', 3) returning id`, [E]), n(3))
const pos = Object.fromEntries((await q(`select title, id from public.election_positions where election_id = $1`, [E])).rows.map(r => [r.title, r.id]))
await ok('...names an alum as observer', () => as('luke', `update public.elections set observer_id = $2, observer_label = 'Alum' where id = $1 returning id`, [E, P.obs.p]), n(1))
await ok('...edits the rules box', () => as('luke', `update public.elections set rules = rules || array['Results are certified by the observer'] where id = $1 returning cardinality(rules) as c`, [E]), r => r.rows[0].c === 6)
await ok('a Shaper does not see the draft', () => as('v', `select id from public.elections`), none)
await ok('...nor its positions', () => as('v', `select id from public.election_positions`), none)
await ok('a super admin does not see the draft', () => as('solape', `select id from public.elections`), none)
await ok('the observer sees the draft', () => as('obs', `select id from public.elections`), n(1))
await refused('the observer cannot change it', () => as('obs', `update public.elections set title = 'X' where id = $1 returning id`, [E]).then(r => { if (!r.rows.length) throw new Error('no rows changed') }), /no rows changed/)
await refused('nominations cannot open without every date, including the campaign end', () => as('luke', `update public.elections set ${dates({ campaign_close_at: 'null' })} where id = $1`, [E]).then(() => as('luke', `select public.advance_election($1)`, [E])), /every date/)
await refused('the campaign cannot end before it starts', () => as('luke', `update public.elections set ${dates({ campaign_close_at: `now() + interval '1 day 12 hours'` })} where id = $1`, [E]), /elections_timeline_order/)
await refused('voting cannot open before the campaign ends', () => as('luke', `update public.elections set ${dates({ voting_open_at: `now() + interval '4 days'` })} where id = $1`, [E]), /elections_timeline_order/)
await refused('the campaign cannot start before nominations close', () => as('luke', `update public.elections set ${dates({ campaign_open_at: `now() + interval '1 hour'` })} where id = $1`, [E]), /elections_timeline_order/)
await ok('the Chair sets the whole timeline', () => as('luke', `update public.elections set ${dates()} where id = $1 returning id`, [E]), n(1))
await ok('before the list freezes, the Chair sees who would be eligible', () => as('luke', `select * from public.election_eligibility($1)`, [E]), r => r.rows.length === 8 && r.rows.every(x => x.frozen === false) && !r.rows.some(x => x.full_name === 'Alum' || x.full_name === 'Observer Alum'))
await ok('...and so does the observer', () => as('obs', `select * from public.election_eligibility($1)`, [E]), n(8))
await refused('a super admin cannot see the eligibility list', () => as('solape', `select * from public.election_eligibility($1)`, [E]), /Only the Elections Chair and the observer/)
await refused('a Shaper cannot see it', () => as('v', `select * from public.election_eligibility($1)`, [E]), /Only the Elections Chair and the observer/)
await q(`update public.elections set nominations_close_at = now() - interval '1 minute' where id = $1`, [E])
await refused('nominations cannot open once their closing date has passed', () => as('luke', `select public.advance_election($1)`, [E]), /already passed/)
await q(`update public.elections set nominations_close_at = now() + interval '1 day' where id = $1`, [E])
await ok('the Chair opens nominations', () => as('luke', `select public.advance_election($1) as s`, [E]), r => r.rows[0].s === 'nominations')
await ok('Shapers now see the election and its positions', () => as('v', `select (select count(*) from public.elections)::int as e, (select count(*) from public.election_positions)::int as p`), r => r.rows[0].e === 1 && r.rows[0].p === 3)
await ok('a super admin sees it too, like a Shaper', () => as('solape', `select id from public.elections`), n(1))
await refused('the rules are fixed once nominations open', () => as('luke', `update public.elections set rules = array['New rule'] where id = $1`, [E]), /rules are fixed/)
await ok('the Chair can extend nominations', () => as('luke', `update public.elections set nominations_close_at = now() + interval '1 day 1 hour' where id = $1 returning id`, [E]), n(1))
await refused('...but not close them in the past', () => as('luke', `update public.elections set nominations_close_at = now() - interval '1 minute' where id = $1`, [E]), /only the closing date can move/)
await refused('...nor move the opening date', () => as('luke', `update public.elections set nominations_open_at = now() - interval '2 hours' where id = $1`, [E]), /only the closing date can move/)

console.log('-- nominations: Shapers nominate themselves, inside the window')
await q(`update public.elections set nominations_open_at = now() + interval '1 hour' where id = $1`, [E])
await refused('not before nominations open', () => as('a', `insert into public.election_candidates (election_id, position_id, profile_id) values ($1, $2, $3)`, [E, pos.Curator, P.a.p]), /Nominations are not open/)
await q(`update public.elections set nominations_open_at = now() - interval '1 hour' where id = $1`, [E])
const C = {}
const nominate = (k, position) => as(k, `insert into public.election_candidates (election_id, position_id, profile_id, status, nomination_status) values ($1, $2, $3, 'approved', 'approved') returning id, status, nomination_status, hub_role, shaper_since`, [E, position, P[k].p])
await ok('A nominates themself for Curator, and starts pending whatever they send', async () => { const r = await nominate('a', pos.Curator); C.a = r.rows[0].id; return r }, r => r.rows[0].status === 'draft' && r.rows[0].nomination_status === 'pending' && r.rows[0].hub_role === 'Cand A role' && r.rows[0].shaper_since === 2024)
await ok('B nominates themself for Curator', async () => { const r = await nominate('b', pos.Curator); C.b = r.rows[0].id; return r }, n(1))
await ok('D nominates themself for Lead, Finance', async () => { const r = await nominate('d', pos['Lead, Finance']); C.d = r.rows[0].id; return r }, n(1))
await ok('a super admin who is a Shaper can stand, like any Shaper', async () => { const r = await nominate('sa', pos['Vice Curator']); C.sa = r.rows[0].id; return r }, n(1))
await ok('...each nomination goes in the log', () => val(`select count(*)::int from public.election_log where election_id = $1 and action = 'nominated'`, [E]), c => c === 4)
await refused('nobody nominates someone else', () => as('v', `insert into public.election_candidates (election_id, position_id, profile_id) values ($1, $2, $3)`, [E, pos.Curator, P.solape.p]), /nominate themselves/)
await refused('...not even the Chair', () => as('luke', `insert into public.election_candidates (election_id, position_id, profile_id) values ($1, $2, $3)`, [E, pos.Curator, P.v.p]), /nominate themselves/)
await refused('the Chair cannot stand', () => as('luke', `insert into public.election_candidates (election_id, position_id, profile_id) values ($1, $2, $3)`, [E, pos.Curator, P.luke.p]), /cannot stand/)
await refused('alumni cannot stand', () => as('alum', `insert into public.election_candidates (election_id, position_id, profile_id) values ($1, $2, $3)`, [E, pos.Curator, P.alum.p]), /row-level security|current Shapers/)
await refused('one position per election', () => nominate('a', pos['Vice Curator']), /one position in each election/)
await refused('a candidate cannot accept their own nomination', () => as('a', `update public.election_candidates set nomination_status = 'approved' where id = $1`, [C.a]), /Only the Elections Chair accepts/)
await ok('a Shaper does not see the nominations', () => as('v', `select id from public.election_candidates`), none)
await ok('a super admin sees only their own nomination', () => as('sa', `select id from public.election_candidates`), r => r.rows.length === 1 && r.rows[0].id === C.sa)
await ok('the Chair sees every nomination', () => as('luke', `select id from public.election_candidates`), n(4))

console.log('-- campaign pages while the nomination waits')
const page = `photo_path = 'p.jpg', pitch = 'Keep every Shaper active all year', why_running = 'Because the hub matters',
  track_record = '[{"title":"Clean water drive","change":"12 schools"},{"title":"Mentoring","change":"40 students"},{"title":"Finance lead","change":"2 audits"}]',
  priorities = '[{"title":"Retention","how":"By March"},{"title":"Partners","how":"By June"},{"title":"Impact","how":"Quarterly"}]'`
await ok('A writes their page while the nomination is pending', () => as('a', `update public.election_candidates set ${page} where id = $1 returning status`, [C.a]), r => r.rows[0].status === 'draft')
await refused('...but cannot submit it until the nomination is accepted', () => as('a', `update public.election_candidates set status = 'submitted' where id = $1`, [C.a]), /accept your nomination/)

console.log('-- the Chair decides nominations')
await refused('a candidate cannot decide nominations', () => as('a', `select public.decide_nomination($1, true)`, [C.b]), /Only the Elections Chair/)
await refused('a super admin cannot', () => as('solape', `select public.decide_nomination($1, true)`, [C.a]), /Only the Elections Chair/)
await refused('the observer cannot', () => as('obs', `select public.decide_nomination($1, true)`, [C.a]), /Only the Elections Chair/)
await refused('rejecting needs a reason', () => as('luke', `select public.decide_nomination($1, false, '  ')`, [C.d]), /reason/)
await ok('the Chair accepts A and B', async () => { await as('luke', `select public.decide_nomination($1, true)`, [C.a]); return as('luke', `select public.decide_nomination($1, true) as r`, [C.b]) }, r => r.rows[0].r === 'approved')
await ok('the Chair rejects D, with a reason', () => as('luke', `select public.decide_nomination($1, false, 'Finance leads need a year on the committee') as r`, [C.d]), r => r.rows[0].r === 'rejected')
await ok('...D sees the decision and the reason', () => as('d', `select nomination_status, nomination_note from public.election_candidates where id = $1`, [C.d]), r => r.rows[0].nomination_status === 'rejected' && /a year on the committee/.test(r.rows[0].nomination_note))
await refused('...D cannot keep editing the page', () => as('d', `update public.election_candidates set pitch = 'Still here' where id = $1`, [C.d]), /not accepted/)
await ok('...but can stand for another position while nominations are open', async () => { const r = await nominate('d', pos['Vice Curator']); C.d2 = r.rows[0].id; return r }, n(1))
await refused('...so their rejected nomination cannot be accepted now', () => as('luke', `select public.decide_nomination($1, true)`, [C.d]), /another position/)
await ok('decisions are logged', () => val(`select count(*)::int from public.election_log where election_id = $1 and action in ('nomination_approved', 'nomination_rejected')`, [E]), c => c === 3)

console.log('-- submitting and approving pages')
await refused('a track record item needs a title', () => as('b', `update public.election_candidates set photo_path = 'p.jpg', pitch = 'Short', why_running = 'Because', priorities = '[{"title":"a"},{"title":"b"},{"title":"c"}]', track_record = '[{"title":"One"},{"title":""},{"title":"Three"}]', status = 'submitted' where id = $1`, [C.b]), /three track record items/)
await refused('a pitch over 20 words is refused', () => as('b', `update public.election_candidates set pitch = repeat('word ', 21) where id = $1`, [C.b]), /check constraint/)
await refused('a statement over 250 words is refused', () => as('b', `update public.election_candidates set why_running = repeat('word ', 251) where id = $1`, [C.b]), /check constraint/)
await refused('a video link must be https', () => as('b', `update public.election_candidates set video_url = 'http://youtu.be/x', video_seconds = 40 where id = $1`, [C.b]), /video_url_check/)
await refused('a video link needs its length', () => as('b', `update public.election_candidates set video_url = 'https://youtu.be/x' where id = $1`, [C.b]), /video_url_check/)
await refused('a video over 60 seconds is refused', () => as('b', `update public.election_candidates set video_url = 'https://youtu.be/x', video_seconds = 61 where id = $1`, [C.b]), /check constraint/)
await ok('B adds a 45-second video link and submits', () => as('b', `update public.election_candidates set ${page}, video_url = 'https://youtu.be/x', video_seconds = 45, status = 'submitted' where id = $1 returning status`, [C.b]), r => r.rows[0].status === 'submitted')
await ok('A submits', () => as('a', `update public.election_candidates set status = 'submitted' where id = $1 returning status`, [C.a]), r => r.rows[0].status === 'submitted')
await refused('a candidate whose nomination is pending cannot submit (so the Chair never sees it to approve)', () => as('sa', `update public.election_candidates set ${page}, status = 'submitted' where id = $1`, [C.sa]), /accept your nomination/)
await refused('the Chair must say what to change', () => as('luke', `update public.election_candidates set status = 'changes_requested' where id = $1`, [C.b]), /Say what needs to change/)
await ok('the Chair sends B\'s page back with a note', () => as('luke', `update public.election_candidates set status = 'changes_requested', chair_note = 'Add a number to each track record item' where id = $1 returning status`, [C.b]), r => r.rows[0].status === 'changes_requested')
await refused('the Chair cannot rewrite a page', () => as('luke', `update public.election_candidates set pitch = 'Vote for me' where id = $1`, [C.a]), /does not edit/)
await ok('the Chair approves A', () => as('luke', `update public.election_candidates set status = 'approved' where id = $1 returning status, approved_at`, [C.a]), r => r.rows[0].status === 'approved' && r.rows[0].approved_at)
await ok('A edits after approval: the page goes back to draft', () => as('a', `update public.election_candidates set pitch = 'Keep every Shaper active' where id = $1 returning status, approved_at`, [C.a]), r => r.rows[0].status === 'draft' && r.rows[0].approved_at === null)
await ok('...A submits again and the Chair approves again', async () => { await as('a', `update public.election_candidates set status = 'submitted' where id = $1`, [C.a]); return as('luke', `update public.election_candidates set status = 'approved' where id = $1 returning status`, [C.a]) }, r => r.rows[0].status === 'approved')
await ok('B fixes the page and resubmits', () => as('b', `update public.election_candidates set status = 'submitted' where id = $1 returning status`, [C.b]), r => r.rows[0].status === 'submitted')

console.log('-- nominations close by the clock')
await q(`update public.elections set nominations_close_at = now() - interval '1 minute', campaign_open_at = now() where id = $1`, [E])
await refused('no nominations after the closing time', () => nominate('v', pos.Curator), /Nominations are not open/)
await ok('election_sync() before anyone presses anything: a Shaper\'s visit freezes the list', () => as('v', `select public.election_sync($1)`, [E]).then(() => q(`select status, eligibility_frozen_at from public.elections where id = $1`, [E])), r => r.rows[0].status === 'campaign' && r.rows[0].eligibility_frozen_at)
await ok('...the log says the clock did it (no actor)', () => q(`select actor_id, details from public.election_log where election_id = $1 and action = 'eligibility_frozen'`, [E]), r => r.rows.length === 1 && r.rows[0].actor_id === null && r.rows[0].details === '8 eligible voters')
await ok('...the frozen list: current Shapers only', () => as('luke', `select * from public.election_eligibility($1)`, [E]), r => r.rows.length === 8 && r.rows.every(x => x.frozen === true))
await person('late', 'Joined Late', 'shaper')
await ok('...someone joining later is not on it', () => as('luke', `select * from public.election_eligibility($1)`, [E]), r => r.rows.length === 8 && !r.rows.some(x => x.full_name === 'Joined Late'))
await ok('...a second sync changes nothing', () => as('late', `select public.election_sync($1)`, [E]).then(() => q(`select count(*)::int as c from public.election_eligible_voters where election_id = $1`, [E])), r => r.rows[0].c === 8)
await ok('a Shaper sees only their own place on the list', () => as('v', `select profile_id from public.election_eligible_voters`), r => r.rows.length === 1 && r.rows[0].profile_id === P.v.p)
await refused('freeze_election_eligibility() is internal', () => as('luke', `select public.freeze_election_eligibility($1)`, [E]), /permission denied/)
await refused('anon cannot call election_sync()', () => as('anon', `select public.election_sync($1)`, [E]), /permission denied/)
await refused('positions are fixed once nominations close', () => as('luke', `insert into public.election_positions (election_id, title) values ($1, 'Late position')`, [E]), /Positions are fixed/)

console.log('-- publishing every page together')
await refused('not while a nomination is undecided', () => as('luke', `select public.publish_campaign_pages($1)`, [E]), /every nomination/)
await ok('the Chair can still decide nominations after the close', async () => { await as('luke', `select public.decide_nomination($1, false, 'Missed the deadline for the statement')`, [C.d2]); return as('luke', `select public.decide_nomination($1, true) as r`, [C.sa]) }, r => r.rows[0].r === 'approved')
await refused('not while an accepted candidate\'s page waits for approval', () => as('luke', `select public.publish_campaign_pages($1)`, [E]), /must be approved/)
await refused('a super admin cannot publish', () => as('solape', `select public.publish_campaign_pages($1)`, [E]), /Only the Elections Chair/)
await ok('the super admin candidate withdraws', () => as('sa', `update public.election_candidates set status = 'withdrawn' where id = $1 returning status`, [C.sa]), r => r.rows[0].status === 'withdrawn')
await refused('...a withdrawn candidacy cannot change', () => as('sa', `update public.election_candidates set pitch = 'Back' where id = $1`, [C.sa]), /withdrawn/)
await ok('the Chair approves B', () => as('luke', `update public.election_candidates set status = 'approved' where id = $1 returning status`, [C.b]), r => r.rows[0].status === 'approved')
await ok('the Chair publishes: two pages go live together', () => as('luke', `select public.publish_campaign_pages($1) as c`, [E]), r => r.rows[0].c === 2)
await refused('...only once', () => as('luke', `select public.publish_campaign_pages($1)`, [E]), /published once/)
await ok('a Shaper now sees the two published candidates, not the rejected or withdrawn ones', () => as('v', `select full_name from public.election_candidates order by full_name`), r => r.rows.map(x => x.full_name).join() === 'Cand A,Cand B')
await ok('a super admin sees exactly the same', () => as('solape', `select full_name from public.election_candidates order by full_name`), r => r.rows.map(x => x.full_name).join() === 'Cand A,Cand B')
await ok('...and none of the log', () => as('solape', `select id from public.election_log`), none)
await refused('nominations cannot be decided once pages are published', () => as('luke', `select public.decide_nomination($1, true)`, [C.d2]), /until campaign pages are published/)
await refused('published pages cannot change', () => as('a', `update public.election_candidates set pitch = 'New' where id = $1`, [C.a]), /published/)

console.log('-- questions from Shapers')
let asked
await ok('a Shaper asks on A\'s page: it goes to every candidate for Curator', async () => { asked = await as('v', `select public.ask_election_question($1, 'How would you keep members active all year?') as c`, [C.a]); return asked }, r => r.rows[0].c === 2)
await ok('...both candidates have it', () => q(`select candidate_id from public.election_questions where question like 'How would you keep%' order by candidate_id`), r => r.rows.length === 2 && r.rows.every(x => [C.a, C.b].includes(x.candidate_id)))
await ok('...stored as asked by the Shaper', () => val(`select count(*)::int from public.election_questions where asked_by = $1`, [P.v.p]), c => c === 2)
await ok('a candidate asks on their own race: it goes to the other candidate only', () => as('a', `select public.ask_election_question($1, 'What would you change about recruitment?') as c`, [C.b]), r => r.rows[0].c === 1)
await refused('alumni cannot ask', () => as('alum', `select public.ask_election_question($1, 'A question from an alum')`, [C.a]), /current Shapers/)
await refused('a question needs at least 3 characters', () => as('v', `select public.ask_election_question($1, 'Hi')`, [C.a]), /3 to 500/)
await refused('no questions to an unpublished candidacy', () => as('v', `select public.ask_election_question($1, 'Are you still running?')`, [C.d]), /Questions open/)
const qa = await val(`select id from public.election_questions where candidate_id = $1 and question like 'How would you keep%'`, [C.a])
await ok('A answers on their page', () => as('a', `update public.election_questions set answer = 'Monthly socials and a project for everyone' where id = $1 returning answered_at`, [qa]), r => r.rows[0].answered_at)
await refused('B cannot answer A\'s question', () => as('b', `update public.election_questions set answer = 'Me' where id = $1 returning id`, [qa]).then(r => { if (!r.rows.length) throw new Error('no rows changed') }), /no rows changed|Only the candidate/)
await ok('Shapers read the questions and answers', () => as('v', `select question, answer from public.election_questions where candidate_id = $1`, [C.a]), r => r.rows.length === 1 && r.rows[0].answer)
await ok('the Chair hides a question', () => as('luke', `update public.election_questions set is_hidden = true where id = $1 returning id`, [qa]), n(1))
await ok('...Shapers no longer see it', () => as('b', `select id from public.election_questions where id = $1`, [qa]), none)

console.log('-- 004\'s voting still works on top of 017 (no ballot screens yet)')
await q(`update public.elections set campaign_open_at = nominations_close_at, campaign_close_at = nominations_close_at + interval '1 second', voting_open_at = nominations_close_at + interval '2 seconds' where id = $1`, [E])
await ok('voting is open by the clock', () => val(`select public.election_phase($1)`, [E]), s => s === 'voting')
await ok('a Shaper on the list votes for A', () => as('v', `select public.cast_vote($1, $2::jsonb) as code`, [E, JSON.stringify({ [pos.Curator]: C.a })]), r => /^[2-9A-Z]{2}-[2-9A-Z]{3}-[2-9A-Z]{2}$/.test(r.rows[0].code))
await refused('the late joiner is not on the frozen list', () => as('late', `select public.cast_vote($1, '{}'::jsonb)`, [E]), /not on the eligibility list/)
await refused('a rejected candidate cannot be voted for', () => as('a', `select public.cast_vote($1, $2::jsonb)`, [E, JSON.stringify({ [pos['Lead, Finance']]: C.d })]), /Unknown candidate/)

console.log('-- the elections committee\'s super admin is still kept out')
await refused('a super admin on the Elections committee cannot set up an election', () => as('uthman', `insert into public.elections (title, year, chair_id) values ('X', 2028, $1)`, [P.uthman.p]), /cannot be super admins|Only the Elections Chair/)

console.log('-- running 017 again changes nothing')
await runFile(db, migration('017_elections.sql'), '017_elections.sql (second run)')
await ok('the election, its candidates and questions are still there', () => q(`select (select count(*) from public.election_candidates)::int as c, (select count(*) from public.election_questions)::int as q, (select status from public.elections where id = $1) as s`, [E]), r => r.rows[0].c === 5 && r.rows[0].q === 3 && r.rows[0].s === 'campaign')

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
