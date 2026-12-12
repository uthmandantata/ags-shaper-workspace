// 018_elections_voting.sql: the second half of the Elections screens. A whole election from setup to certified
// results: turnout during voting with counts sealed for everyone (the Chair and super admins included), the Chair's
// non-voter list and in-app reminders, closing early, results and outcomes (elected, tied, unopposed, no candidates)
// opening for everyone at once, receipt checks, certification by the Chair and the observer, and a run-off between
// tied candidates with the same frozen eligibility list.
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
await person('obs', 'Observer Alum', 'alumni')
await person('a', 'Cand A', 'shaper'); await person('b', 'Cand B', 'shaper')
await person('c', 'Cand C', 'shaper'); await person('d', 'Cand D', 'shaper')
await person('f', 'Cand F', 'shaper')
await person('v', 'Voter V', 'shaper'); await person('w', 'Voter W', 'shaper')
await person('solape', 'Solape Sonuga', 'super_admin', [['curatorship', 'lead']])
await person('alum', 'Alum', 'alumni')

console.log('-- setting up: through nominations and the campaign (017), to voting')
const E = (await as('luke', `insert into public.elections (title, year, chair_id, observer_id, observer_label,
    nominations_open_at, nominations_close_at, campaign_open_at, campaign_close_at, voting_open_at, voting_close_at)
  values ('2027 leadership election', 2027, $1, $2, 'Alum', now() - interval '1 hour', now() + interval '1 day',
    now() + interval '2 days', now() + interval '3 days', now() + interval '4 days', now() + interval '4 days 9 hours') returning id`, [P.luke.p, P.obs.p])).rows[0].id
await as('luke', `insert into public.election_positions (election_id, title, sort_order) values ($1, 'Curator', 1), ($1, 'Vice Curator', 2), ($1, 'Lead, Finance', 3), ($1, 'Hub Secretary', 4)`, [E])
const pos = Object.fromEntries((await q(`select title, id from public.election_positions where election_id = $1`, [E])).rows.map(r => [r.title, r.id]))
await as('luke', `select public.advance_election($1)`, [E])
const C = {}
const page = `photo_path = 'p.jpg', pitch = 'Keep every Shaper active', why_running = 'Because the hub matters',
  track_record = '[{"title":"One","change":"1"},{"title":"Two","change":"2"},{"title":"Three","change":"3"}]',
  priorities = '[{"title":"One","how":"1"},{"title":"Two","how":"2"},{"title":"Three","how":"3"}]'`
for (const [k, title, order] of [['a', 'Curator', 1], ['b', 'Curator', 2], ['c', 'Vice Curator', 1], ['d', 'Vice Curator', 2], ['f', 'Lead, Finance', 1]]) {
  C[k] = (await as(k, `insert into public.election_candidates (election_id, position_id, profile_id) values ($1, $2, $3) returning id`, [E, pos[title], P[k].p])).rows[0].id
  await as('luke', `select public.decide_nomination($1, true)`, [C[k]])
  await as(k, `update public.election_candidates set ${page}, status = 'submitted' where id = $1`, [C[k]])
  await as('luke', `update public.election_candidates set status = 'approved', sort_order = $2 where id = $1`, [C[k], order])
}
await q(`update public.elections set nominations_open_at = now() - interval '3 hours', nominations_close_at = now() - interval '2 hours', campaign_open_at = now() - interval '2 hours' where id = $1`, [E])
await as('v', `select public.election_sync($1)`, [E])
await ok('nominations closed by the clock: the list is frozen with 9 current Shapers (alumni left out)', () => val(`select count(*)::int from public.election_eligible_voters where election_id = $1`, [E]), c => c === 9)
await ok('the Chair publishes the five pages together', () => as('luke', `select public.publish_campaign_pages($1) as c`, [E]), r => r.rows[0].c === 5)

console.log('-- before voting opens')
await refused('nobody can vote yet', () => as('v', `select public.cast_vote($1, '{}'::jsonb)`, [E]), /Voting is not open/)
await refused('the Chair cannot send reminders yet', () => as('luke', `select public.send_voting_reminder($1)`, [E]), /while voting is open/)
await refused('outcomes are sealed', () => as('luke', `select * from public.election_outcomes($1)`, [E]), /sealed/)

await q(`update public.elections set campaign_close_at = now() - interval '1 hour', voting_open_at = now() - interval '1 minute', voting_close_at = now() + interval '9 hours' where id = $1`, [E])

console.log('-- voting: turnout for everyone, counts sealed for everyone')
await ok('voting is open by the clock', () => val(`select public.election_phase($1)`, [E]), s => s === 'voting')
await ok('a Shaper sees live turnout: 0 of 9', () => as('v', `select voted::int, eligible::int from public.election_turnout($1)`, [E]), r => r.rows[0].voted === 0 && r.rows[0].eligible === 9)
await ok('a super admin sees the same turnout', () => as('solape', `select voted::int, eligible::int from public.election_turnout($1)`, [E]), r => r.rows[0].eligible === 9)
for (const k of ['luke', 'obs', 'solape', 'v'])
  await refused(`${k === 'luke' ? 'the Chair' : k === 'obs' ? 'the observer' : k === 'solape' ? 'a super admin' : 'a Shaper'} cannot see vote counts during voting`, () => as(k, `select * from public.election_outcomes($1)`, [E]), /sealed/)
await refused('...nor the raw results', () => as('luke', `select * from public.election_results($1)`, [E]), /sealed/)
await refused('a run-off cannot start during voting', () => as('luke', `select public.start_runoff($1, $2, now() + interval '1 day', now() + interval '1 day 9 hours')`, [E, pos['Vice Curator']]), /once voting has closed/)
await ok('the Chair sees who hasn\'t voted: names only', () => as('luke', `select * from public.election_non_voters($1)`, [E]), r => r.rows.length === 9 && Object.keys(r.rows[0]).join() === 'profile_id,full_name')
await refused('the observer does not', () => as('obs', `select * from public.election_non_voters($1)`, [E]), /Only the Elections Chair/)
await refused('a super admin does not', () => as('solape', `select * from public.election_non_voters($1)`, [E]), /Only the Elections Chair/)

console.log('-- reminders: an in-app notice to each Shaper who hasn\'t voted')
await refused('a Shaper cannot send reminders', () => as('v', `select public.send_voting_reminder($1)`, [E]), /Only the Elections Chair/)
await refused('a super admin cannot', () => as('solape', `select public.send_voting_reminder($1)`, [E]), /Only the Elections Chair/)
await refused('the observer cannot', () => as('obs', `select public.send_voting_reminder($1)`, [E]), /Only the Elections Chair/)
await ok('the Chair sends a reminder to all 9', () => as('luke', `select public.send_voting_reminder($1) as c`, [E]), r => r.rows[0].c === 9)
await ok('...it goes in the log with the count only', () => q(`select details from public.election_log where election_id = $1 and action = 'reminder_sent'`, [E]), r => r.rows.length === 1 && r.rows[0].details === '9 Shapers')
await ok('V gets the notice, with a link to the ballot', () => as('v', `select * from public.my_notices()`), r => r.rows.length === 1 && r.rows[0].kind === 'election_reminder' && r.rows[0].link === '/elections/ballot/' + E && /voting closes/.test(r.rows[0].body))
await ok('V sees only their own notices', () => as('v', `select profile_id from public.notices`), r => r.rows.length === 1 && r.rows[0].profile_id === P.v.p)
await ok('an alum on no list gets nothing', () => as('alum', `select * from public.my_notices()`), none)
await refused('nobody writes notices directly', () => as('v', `insert into public.notices (profile_id, kind, title) values ($1, 'election_reminder', 'Fake')`, [P.w.p]), /permission denied/)
await refused('...or changes them', () => as('v', `update public.notices set title = 'X'`), /permission denied/)
await refused('anon cannot read notices', () => as('anon', `select * from public.my_notices()`), /permission denied/)
await ok('W dismisses theirs', async () => { const id = (await as('w', `select id from public.my_notices()`)).rows[0].id; await as('w', `select public.dismiss_notice($1)`, [id]); return as('w', `select * from public.my_notices()`) }, none)
await ok('V cannot dismiss someone else\'s', async () => { const id = await val(`select id from public.notices where profile_id = $1`, [P.a.p]); await as('v', `select public.dismiss_notice($1)`, [id]); return q(`select read_at from public.notices where id = $1`, [id]) }, r => r.rows[0].read_at === null)

console.log('-- voting')
const R = {}
const votes = {
  luke: { Curator: 'a', 'Vice Curator': 'c' }, a: { Curator: 'a', 'Vice Curator': 'c' }, b: { Curator: 'b', 'Vice Curator': 'd' },
  c: { Curator: 'a', 'Vice Curator': 'c' }, d: { Curator: 'b', 'Vice Curator': 'd' }, f: { Curator: 'a', 'Vice Curator': 'd' },
  v: { Curator: 'a', 'Vice Curator': 'c' }, w: { Curator: 'b', 'Vice Curator': 'd' },
}
for (const [k, choice] of Object.entries(votes)) {
  const map = Object.fromEntries(Object.entries(choice).map(([t, c]) => [pos[t], C[c]]))
  R[k] = (await as(k, `select public.cast_vote($1, $2::jsonb) as code`, [E, JSON.stringify(map)])).rows[0].code
}
await ok('eight Shapers vote, each gets a receipt code', () => Promise.resolve(Object.values(R)), r => r.length === 8 && r.every(c => /^[2-9A-Z]{2}-[2-9A-Z]{3}-[2-9A-Z]{2}$/.test(c)))
await ok('V\'s reminder is gone once they have voted', () => as('v', `select * from public.my_notices()`).then(() => q(`select count(*)::int as c from public.notices where profile_id = $1`, [P.v.p])), r => r.rows[0].c === 0)
await ok('turnout: 8 of 9', () => as('solape', `select voted::int, eligible::int from public.election_turnout($1)`, [E]), r => r.rows[0].voted === 8 && r.rows[0].eligible === 9)
await ok('V has voted, and nothing tells them how', () => as('v', `select public.have_i_voted($1) as v`, [E]), r => r.rows[0].v === true)
await refused('...the ballots stay unreadable', () => as('v', `select * from public.election_ballot_choices`), /permission denied/)
await refused('a vote cannot be changed', () => as('v', `select public.cast_vote($1, '{}'::jsonb)`, [E]), /already voted/)
await ok('the non-voter list now has only the super admin', () => as('luke', `select full_name from public.election_non_voters($1)`, [E]), r => r.rows.length === 1 && r.rows[0].full_name === 'Solape Sonuga')
await ok('a second reminder goes to that one Shaper, and replaces the first', () => as('luke', `select public.send_voting_reminder($1) as c`, [E]).then(async r => ({ rows: [{ c: r.rows[0].c, total: await val(`select count(*)::int from public.notices where ref_id = $1`, [E]) }] })), r => r.rows[0].c === 1 && r.rows[0].total === 1)
await refused('the Chair cannot close voting early before everyone has voted', () => as('luke', `select public.close_voting_early($1)`, [E]), /every eligible Shaper has voted/)
await ok('the super admin votes, leaving both contested positions blank', async () => { R.solape = (await as('solape', `select public.cast_vote($1, '{}'::jsonb) as code`, [E])).rows[0].code; return { rows: [R.solape] } }, r => !!r.rows[0])
await refused('the observer cannot close voting', () => as('obs', `select public.close_voting_early($1)`, [E]), /Only the Elections Chair/)
await ok('with all 9 voted, the Chair closes voting early', () => as('luke', `select public.close_voting_early($1)`, [E]).then(() => val(`select public.election_phase($1)`, [E])), s => s === 'closed')
await refused('no reminders after close', () => as('luke', `select public.send_voting_reminder($1)`, [E]), /while voting is open/)
await ok('the super admin\'s old reminder is no longer shown to them', () => as('solape', `select * from public.my_notices()`), none)
await q(`insert into public.notices (profile_id, kind, ref_id, title) values ($1, 'election_reminder', $2, 'Left over')`, [P.w.p, E])
await ok('...and the first look at the results clears any reminder left over', () => as('v', `select * from public.election_outcomes($1)`, [E]).then(() => q(`select count(*)::int as c from public.notices where ref_id = $1`, [E])), r => r.rows[0].c === 0)

console.log('-- results open for everyone at the same moment')
const outcome = rows => Object.fromEntries(rows.map(r => [Object.keys(pos).find(t => pos[t] === r.position_id), r]))
let O
await ok('a super admin sees the outcomes, like any Shaper', async () => { const r = await as('solape', `select * from public.election_outcomes($1)`, [E]); O = outcome(r.rows); return r }, n(4))
await ok('Curator: A elected with 5 of 8 votes, 1 blank', () => Promise.resolve(O.Curator), o => o.outcome === 'elected' && o.candidate_ids.join() === C.a && Number(o.votes) === 8 && Number(o.blanks) === 1)
await ok('Vice Curator: C and D tied on 4, 1 blank', () => Promise.resolve(O['Vice Curator']), o => o.outcome === 'tied' && o.candidate_ids.length === 2 && o.candidate_ids.includes(C.c) && o.candidate_ids.includes(C.d) && Number(o.blanks) === 1)
await ok('Lead, Finance: F unopposed', () => Promise.resolve(O['Lead, Finance']), o => o.outcome === 'unopposed' && o.candidate_ids.join() === C.f)
await ok('Hub Secretary: no candidates', () => Promise.resolve(O['Hub Secretary']), o => o.outcome === 'no_candidates' && o.candidate_ids.length === 0)
await ok('the per-candidate counts match', () => as('v', `select candidate_name, votes::int from public.election_results($1) where position_title = 'Curator' and candidate_id is not null order by votes desc`, [E]), r => r.rows.map(x => x.candidate_name + ':' + x.votes).join() === 'Cand A:5,Cand B:3')
await ok('alumni see the results too (everyone who can see the election)', () => as('alum', `select * from public.election_outcomes($1)`, [E]), n(4))
await ok('V\'s receipt code shows their ballot was counted', () => as('v', `select public.check_receipt($1, $2) as ok`, [E, R.v]), r => r.rows[0].ok === true)
await ok('...typed in lower case without dashes', () => as('v', `select public.check_receipt($1, $2) as ok`, [E, R.v.replace(/-/g, '').toLowerCase()]), r => r.rows[0].ok === true)
await ok('a made-up code is not found', () => as('v', `select public.check_receipt($1, 'AA-AAA-AA') as ok`, [E]), r => r.rows[0].ok === false)
await ok('the ballots were shuffled at close', () => val(`select ballots_sealed_at is not null from public.elections where id = $1`, [E]), v => v === true)

console.log('-- certification: the Chair and the observer')
await refused('a Shaper cannot certify', () => as('v', `select public.certify_election($1)`, [E]), /Only the Elections Chair and the independent observer/)
await refused('a super admin cannot certify', () => as('solape', `select public.certify_election($1)`, [E]), /Only the Elections Chair and the independent observer/)
await ok('the Chair certifies first', () => as('luke', `select public.certify_election($1) as s`, [E]), r => r.rows[0].s === 'waiting for the observer')
await ok('the observer certifies: the election is certified', () => as('obs', `select public.certify_election($1) as s`, [E]), r => r.rows[0].s === 'certified')
await ok('every member sees both certifications and their times', () => as('v', `select role, profile_id, confirmed_at from public.election_certifications where election_id = $1 order by role`, [E]), r => r.rows.length === 2 && r.rows[0].profile_id === P.luke.p && r.rows[1].profile_id === P.obs.p && r.rows.every(x => x.confirmed_at))

console.log('-- the run-off for the tied position')
const runoff = (k, position, open = `now() + interval '1 day'`, close = `now() + interval '1 day 9 hours'`) =>
  as(k, `select public.start_runoff($1, $2, ${open}, ${close}) as id`, [E, position])
await refused('a Shaper cannot start a run-off', () => runoff('v', pos['Vice Curator']), /Only the Elections Chair/)
await refused('a super admin cannot', () => runoff('solape', pos['Vice Curator']), /Only the Elections Chair/)
await refused('the observer cannot', () => runoff('obs', pos['Vice Curator']), /Only the Elections Chair/)
await refused('not for a position that was won', () => runoff('luke', pos.Curator), /no tie/)
await refused('not for an unopposed position', () => runoff('luke', pos['Lead, Finance']), /no tie/)
await refused('voting must open in the future', () => runoff('luke', pos['Vice Curator'], `now() - interval '1 minute'`), /open in the future/)
await refused('voting must close after it opens', () => runoff('luke', pos['Vice Curator'], `now() + interval '1 day'`, `now() + interval '1 hour'`), /close after it opens/)
let RO
await ok('the Chair starts the run-off between C and D', async () => { const r = await runoff('luke', pos['Vice Curator']); RO = r.rows[0].id; return r }, r => !!r.rows[0].id)
await refused('...only once per position', () => runoff('luke', pos['Vice Curator']), /already been started/)
await ok('the run-off is ready: campaign step, pages published, list frozen, linked to the original', () => q(`select title, status, runoff_of, runoff_position_id, pages_published_at is not null as pub, eligibility_frozen_at is not null as frozen, chair_id, observer_id from public.elections where id = $1`, [RO]), r => { const x = r.rows[0]; return x.title === '2027 leadership election: Vice Curator run-off' && x.status === 'campaign' && x.runoff_of === E && x.runoff_position_id === pos['Vice Curator'] && x.pub && x.frozen && x.chair_id === P.luke.p && x.observer_id === P.obs.p })
await ok('...the same 9 eligible voters', () => val(`select count(*)::int from public.election_eligible_voters where election_id = $1`, [RO]), c => c === 9)
await ok('...one position, with C and D\'s pages, approved', () => as('v', `select c.full_name, c.status, c.nomination_status, c.pitch, p.title from public.election_candidates c join public.election_positions p on p.id = c.position_id where c.election_id = $1 order by c.sort_order`, [RO]), r => r.rows.length === 2 && r.rows.map(x => x.full_name).join() === 'Cand C,Cand D' && r.rows.every(x => x.status === 'approved' && x.nomination_status === 'approved' && x.pitch === 'Keep every Shaper active' && x.title === 'Vice Curator'))
await ok('...both logs record it', () => q(`select (select count(*) from public.election_log where election_id = $1 and action = 'runoff_started')::int as a, (select count(*) from public.election_log where election_id = $2 and action = 'runoff_created')::int as b`, [E, RO]), r => r.rows[0].a === 1 && r.rows[0].b === 1)
await refused('the Chair cannot unlink the run-off', () => as('luke', `update public.elections set runoff_of = null where id = $1`, [RO]), /election functions/)
await refused('...nor point it at another position', () => as('luke', `update public.elections set runoff_position_id = $2 where id = $1`, [RO, pos.Curator]), /election functions/)
await ok('a new election cannot claim to be a run-off', () => as('luke', `insert into public.elections (title, year, chair_id, runoff_of, runoff_position_id) values ('Fake run-off', 2027, $1, $2, $3) returning runoff_of, runoff_position_id`, [P.luke.p, E, pos.Curator]), r => r.rows[0].runoff_of === null && r.rows[0].runoff_position_id === null)

console.log('-- run-off voting')
await q(`update public.elections set nominations_open_at = now() - interval '10 minutes', nominations_close_at = now() - interval '9 minutes', campaign_open_at = now() - interval '9 minutes', campaign_close_at = now() - interval '8 minutes', voting_open_at = now() - interval '7 minutes', voting_close_at = now() + interval '1 hour' where id = $1`, [RO])
const roPos = await val(`select id from public.election_positions where election_id = $1`, [RO])
const roC = Object.fromEntries((await q(`select full_name, id from public.election_candidates where election_id = $1`, [RO])).rows.map(r => [r.full_name, r.id]))
await refused('a candidate from the original election cannot be voted for in the run-off', () => as('v', `select public.cast_vote($1, $2::jsonb)`, [RO, JSON.stringify({ [roPos]: C.c })]), /Unknown candidate/)
for (const [k, who] of [['v', 'Cand C'], ['w', 'Cand C'], ['b', 'Cand D']])
  await as(k, `select public.cast_vote($1, $2::jsonb)`, [RO, JSON.stringify({ [roPos]: roC[who] })])
await ok('run-off turnout: 3 of 9', () => as('v', `select voted::int, eligible::int from public.election_turnout($1)`, [RO]), r => r.rows[0].voted === 3 && r.rows[0].eligible === 9)
await refused('run-off counts are sealed while it runs', () => as('luke', `select * from public.election_outcomes($1)`, [RO]), /sealed/)
await q(`update public.elections set voting_close_at = now() - interval '1 second' where id = $1`, [RO])
await ok('when run-off voting closes by the clock, C is elected', () => as('solape', `select outcome, candidate_ids from public.election_outcomes($1)`, [RO]), r => r.rows[0].outcome === 'elected' && r.rows[0].candidate_ids.join() === roC['Cand C'])

console.log('-- running 018 again changes nothing')
await as('luke', `select 1`)
await runFile(db, migration('018_elections_voting.sql'), '018_elections_voting.sql (second run)')
await ok('the run-off link and the certification are still there', () => q(`select (select runoff_of from public.elections where id = $1) as r, (select status from public.elections where id = $2) as s`, [RO, E]), r => r.rows[0].r === E && r.rows[0].s === 'certified')

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
