import { setup } from './run.mjs'
const db = await setup(['001_core.sql', '002_access.sql', '003_modules.sql', '004_elections.sql'])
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
const one = r => r.rows.length === 1
const n = k => r => r.rows.length === k
await person('luke', 'Luke Alade', 'shaper', [['elections', 'chair', 'Elections Chair']])
await person('uthman', 'Uthman Dantata', 'super_admin', [['technology-website', 'lead'], ['elections', 'co-lead']])
await person('solape', 'Solape Sonuga', 'super_admin', [['curatorship', 'lead', 'Curator']])
await person('obs', 'Observer Alum', 'alumni')
await person('a', 'Cand A', 'shaper'); await person('b', 'Cand B', 'shaper'); await person('c', 'Cand C', 'shaper')
await person('v', 'Voter V', 'shaper'); await person('alum', 'Alum', 'alumni')
const q = (s, p) => db.query(s, p)

console.log('-- setup')
await denied('super admin on the Elections committee cannot set up an election', () => as('uthman', `insert into public.elections (title, year, chair_id) values ('X', 2027, $1)`, [P.uthman.p]))
await denied('plain shaper cannot set up an election', () => as('v', `insert into public.elections (title, year, chair_id) values ('X', 2027, $1)`, [P.v.p]))
let E
await ok('Elections Chair sets up the election', async () => { E = (await as('luke', `insert into public.elections (title, year, chair_id, nominations_open_at, nominations_close_at, campaign_open_at, voting_open_at, voting_close_at) values ('2027 election', 2027, $1, now() - interval '1 hour', now() + interval '1 hour', now() + interval '2 hours', now() + interval '3 hours', now() + interval '4 hours') returning id, status`, [P.luke.p])).rows[0]; return { rows: [E] } }, r => r.rows[0].status === 'draft')
E = E.id
let cur, vice
await ok('Chair adds positions', async () => { cur = (await as('luke', `insert into public.election_positions (election_id, title, sort_order) values ($1, 'Curator', 1) returning id`, [E])).rows[0].id; vice = (await as('luke', `insert into public.election_positions (election_id, title, sort_order) values ($1, 'Vice Curator', 2) returning id`, [E])).rows[0].id; return { rows: [1] } })
await denied('cannot open nominations without an observer', () => as('luke', `select public.advance_election($1)`, [E]))
await denied('a super admin cannot be the observer', () => as('luke', `update public.elections set observer_id = $2 where id = $1`, [E, P.solape.p]))
await ok('Chair names an alum as observer', () => as('luke', `update public.elections set observer_id = $2 where id = $1 returning id`, [E, P.obs.p]), one)
await denied('Chair cannot change the status directly', () => as('luke', `update public.elections set status = 'voting' where id = $1`, [E]))
await ok('Chair opens nominations', () => as('luke', `select public.advance_election($1) as s`, [E]), r => r.rows[0].s === 'nominations')
await denied('observer is fixed once nominations open', () => as('luke', `update public.elections set observer_id = $2 where id = $1`, [E, P.alum.p]))

console.log('-- nominations and campaign pages')
const cands = {}
for (const [k, pos] of [['a', 'cur'], ['b', 'cur'], ['c', 'vice']])
  await ok(`${k} stands`, async () => { cands[k] = (await as(k, `insert into public.election_candidates (election_id, position_id, profile_id, status) values ($1, $2, $3, 'approved') returning id, status, full_name`, [E, pos === 'cur' ? cur : vice, P[k].p])).rows[0]; return { rows: [cands[k]] } }, r => r.rows[0].status === 'draft' && r.rows[0].full_name)
await denied('the Chair cannot stand', () => as('luke', `insert into public.election_candidates (election_id, position_id, profile_id) values ($1, $2, $3)`, [E, cur, P.luke.p]))
await denied('alumni cannot stand', () => as('alum', `insert into public.election_candidates (election_id, position_id, profile_id) values ($1, $2, $3)`, [E, cur, P.alum.p]))
await denied('cannot nominate someone else', () => as('v', `insert into public.election_candidates (election_id, position_id, profile_id) values ($1, $2, $3)`, [E, cur, P.solape.p]))
await denied('pitch over 20 words is refused', () => as('a', `update public.election_candidates set pitch = repeat('word ', 21) where id = $1`, [cands.a.id]))
await denied('cannot submit an incomplete page', () => as('a', `update public.election_candidates set status = 'submitted' where id = $1`, [cands.a.id]))
const page = `photo_path = 'p.jpg', pitch = 'Short pitch', why_running = 'Because', track_record = '[{},{},{}]', priorities = '[{},{},{}]'`
for (const k of ['a', 'b', 'c'])
  await ok(`${k} completes and submits their page`, () => as(k, `update public.election_candidates set ${page}, status = 'submitted' where id = $1 returning status`, [cands[k].id]), r => r.rows[0].status === 'submitted')
await denied('a candidate cannot approve their own page', () => as('a', `update public.election_candidates set status = 'approved' where id = $1`, [cands.a.id]))
await denied('the Chair cannot rewrite a page', () => as('luke', `update public.election_candidates set pitch = 'Vote for me' where id = $1`, [cands.a.id]))
await ok('the Chair approves A and C', () => as('luke', `update public.election_candidates set status = 'approved' where id = any($1::uuid[]) returning id`, [[cands.a.id, cands.c.id]]), n(2))
await denied('super admin sees no candidates before pages are published', () => as('solape', `select * from public.election_candidates`), none)
await denied('super admin cannot see the eligibility list or the log', () => as('solape', `select 1 from public.election_log union all select 1 from public.election_eligible_voters`), none)
await ok('observer sees every candidate', () => as('obs', `select * from public.election_candidates`), n(3))
await denied('cannot close nominations early', () => as('luke', `select public.advance_election($1)`, [E]))
await q(`update public.elections set nominations_close_at = now() - interval '1 minute' where id = $1`, [E])
await ok('Chair moves to campaign; eligibility list freezes', () => as('luke', `select public.advance_election($1) as s`, [E]).then(() => as('luke', `select count(*)::int as n from public.election_eligible_voters where election_id = $1`, [E])), r => r.rows[0].n === 7)
await denied('candidates cannot be added after nominations close', () => as('v', `insert into public.election_candidates (election_id, position_id, profile_id) values ($1, $2, $3)`, [E, cur, P.v.p]))
await person('late', 'Joined Late', 'shaper')
await denied('pages cannot go live while one is still awaiting approval', () => as('luke', `select public.publish_campaign_pages($1)`, [E]))
await ok('Chair approves B and publishes all pages together', () => as('luke', `update public.election_candidates set status = 'approved' where id = $1`, [cands.b.id]).then(() => as('luke', `select public.publish_campaign_pages($1) as n`, [E])), r => r.rows[0].n === 3)
await ok('super admin, as a Shaper, now sees the published pages', () => as('solape', `select * from public.election_candidates`), n(3))
await denied('pages cannot change after publishing', () => as('a', `update public.election_candidates set pitch = 'New' where id = $1`, [cands.a.id]))
let qid
await ok('a Shaper asks a question', async () => { qid = (await as('v', `insert into public.election_questions (candidate_id, question) values ($1, 'How would you keep members active?') returning id, asked_by`, [cands.a.id])).rows[0]; return { rows: [qid] } }, r => r.rows[0].asked_by === P.v.p)
await denied('someone else cannot answer for the candidate', () => as('b', `update public.election_questions set answer = 'x' where id = $1 returning id`, [qid.id]), none)
await ok('the candidate answers', () => as('a', `update public.election_questions set answer = 'Monthly socials' where id = $1 returning answered_at`, [qid.id]), r => r.rows[0].answered_at)

console.log('-- voting')
await denied('cannot vote before voting opens', () => as('a', `select public.cast_vote($1, '{}'::jsonb)`, [E]))
await q(`update public.elections set voting_open_at = now() - interval '1 minute' where id = $1`, [E])
let receiptA
await ok('A votes for themselves and leaves Vice Curator blank', async () => { receiptA = (await as('a', `select public.cast_vote($1, jsonb_build_object($2::text, $3::text)) as r`, [E, cur, cands.a.id])).rows[0].r; return { rows: [receiptA] } }, r => /^[2-9A-HJ-NP-Z]{2}-[2-9A-HJ-NP-Z]{3}-[2-9A-HJ-NP-Z]{2}$/.test(r.rows[0]))
await denied('A cannot vote again', () => as('a', `select public.cast_vote($1, '{}'::jsonb)`, [E]))
await denied('a Shaper who joined after the list froze cannot vote', () => as('late', `select public.cast_vote($1, '{}'::jsonb)`, [E]))
await denied('alumni cannot vote', () => as('alum', `select public.cast_vote($1, '{}'::jsonb)`, [E]))
await denied('cannot vote for a candidate in another position', () => as('b', `select public.cast_vote($1, jsonb_build_object($2::text, $3::text))`, [E, cur, cands.c.id]))
await ok('have_i_voted', () => as('a', `select public.have_i_voted($1) as v`, [E]), r => r.rows[0].v === true)
await ok('turnout is visible: 1 of 7', () => as('v', `select * from public.election_turnout($1)`, [E]), r => r.rows[0].voted == 1 && r.rows[0].eligible == 7)
for (const k of ['luke', 'solape', 'obs', 'v'])
  await denied(`results are sealed during voting for ${k}`, () => as(k, `select * from public.election_results($1)`, [E]))
for (const t of ['election_ballots', 'election_voters', 'election_ballot_choices'])
  await denied(`super admin cannot read ${t}`, () => as('solape', `select * from public.${t}`))
await denied('the Chair cannot read ballots either', () => as('luke', `select * from public.election_ballots`))
await ok('the Chair sees who has not voted (names only)', () => as('luke', `select * from public.election_non_voters($1)`, [E]), n(6))
await denied('a super admin cannot see who has not voted', () => as('solape', `select * from public.election_non_voters($1)`, [E]))
await denied('the timeline cannot change during voting', () => as('luke', `update public.elections set voting_close_at = now() + interval '9 hours' where id = $1`, [E]))
await denied('voting cannot close early until everyone has voted', () => as('luke', `select public.close_voting_early($1)`, [E]))
await denied('the Chair cannot become a super admin mid-election', () => q(`update public.profiles set workspace_role = 'super_admin' where id = $1`, [P.luke.p]))
for (const [k, choice] of [['b', 'a'], ['c', 'b'], ['solape', 'a'], ['v', null]])
  await ok(`${k} votes`, () => as(k, `select public.cast_vote($1, $2::jsonb) as r`, [E, JSON.stringify(choice ? { [cur]: cands[choice].id, [vice]: cands.c.id } : {})]), one)
const before = await q(`select id::text, xmin::text as x from public.election_ballots`)
const vx = await q(`select xmin::text as x from public.election_voters`)
console.log('   before close: ballot xmins', new Set(before.rows.map(r => r.x)).size, 'distinct; voter xmins match ballot xmins?', vx.rows.some(v => before.rows.some(b => Math.abs(+b.x - +v.x) <= 2)))

console.log('-- results')
await q(`update public.elections set voting_close_at = now() - interval '1 second' where id = $1`, [E])
let res
await ok('results open for everyone at close (alumni too)', async () => { res = await as('alum', `select position_title, candidate_name, votes::int from public.election_results($1)`, [E]); return res }, r => r.rows.length === 5)
console.log('   ' + res.rows.map(r => `${r.position_title}: ${r.candidate_name ?? '(blank)'} ${r.votes}`).join(' | '))
await ok('counts are right', async () => res, r => { const g = (p, c) => r.rows.find(x => x.position_title === p && x.candidate_name === c)?.votes; return g('Curator', 'Cand A') === 3 && g('Curator', 'Cand B') === 1 && g('Curator', null) === 1 && g('Vice Curator', 'Cand C') === 3 && g('Vice Curator', null) === 2 })
const after = await q(`select id::text, xmin::text as x from public.election_ballots`)
await ok('ballots were re-issued under new ids', async () => ({ rows: after.rows }), r => r.rows.length === 5 && !r.rows.some(a => before.rows.some(b => b.id === a.id)))
await ok('every ballot now shares one transaction id, unrelated to the voters', async () => ({ rows: after.rows }), r => new Set(r.rows.map(x => x.x)).size === 1 && !vx.rows.some(v => v.x === r.rows[0].x))
await ok('receipt code checks out', () => as('a', `select public.check_receipt($1, $2) as ok`, [E, receiptA.toLowerCase().replace(/-/g, ' ')]), r => r.rows[0].ok === true)
await ok('a made-up code does not', () => as('a', `select public.check_receipt($1, 'AA-AAA-AA') as ok`, [E]), r => r.rows[0].ok === false)
await denied('a super admin cannot certify', () => as('solape', `select public.certify_election($1)`, [E]))
await ok('Chair confirms the count', () => as('luke', `select public.certify_election($1) as s`, [E]), r => r.rows[0].s.startsWith('waiting'))
await ok('observer confirms; election certified', () => as('obs', `select public.certify_election($1) as s`, [E]), r => r.rows[0].s === 'certified')
await ok('observer reads the election log', () => as('obs', `select action from public.election_log where election_id = $1 order by id`, [E]), r => r.rows.length >= 8)
await ok('003 grants survived 004: nobody writes the access log', () => as('solape', `insert into public.access_log (action, details) values ('x', 'y')`).then(() => { throw new Error('allowed') }).catch(e => { if (e.message === 'allowed') throw e; return { rows: [1] } }))
await ok('003 grants survived 004: anon still reads live resources', () => as('anon', `select id, title from public.website_resources`))
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
