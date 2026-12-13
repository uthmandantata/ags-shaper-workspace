// 016_approval_inbox.sql: super_admin_approvals_for_me() for the Home card, and the approval rule the hub confirmed
// on 13 Dec 2026: the proposer may also approve if they are the Curator or the Technology lead, as long as two
// different people sign off and neither is the person being promoted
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
async function refused(label, fn, pattern) {
  try { await fn(); fail++; console.log('**FAIL  ' + label + ' -> was allowed') }
  catch (e) { if (pattern.test(e.message)) { pass++; console.log('  pass  ' + label + ' (' + e.message.slice(0, 80) + ')') } else { fail++; console.log('**FAIL  ' + label + ' -> wrong error: ' + e.message) } }
}
const none = r => r.rows.length === 0
const val = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0] ?? {})[0]
const roleOf = key => val(`select workspace_role from public.profiles where id = $1`, [P[key].p])
const inbox = key => as(key, `select * from public.super_admin_approvals_for_me()`)
const propose = (by, target) => as(by, `select public.request_super_admin($1) as id`, [P[target].p]).then(r => r.rows[0].id)
const approve = (key, id) => as(key, `select public.approve_super_admin($1) as r`, [id])

// The Curator is a super admin; the Technology lead is a plain Shaper (the case the Home card is for)
await person('solape', 'Solape Sonuga', 'super_admin', [['curatorship', 'lead']])
await person('kemi', 'Kemi Bello', 'shaper', [['technology-website', 'lead']])
await person('ndidi', 'Ndidiamaka Ukeje', 'super_admin', [['technology-website', 'co-lead']])
await person('pauline', 'Pauline Okoeguale', 'admin', [['curatorship', 'co-lead']])
await person('ada', 'Ada Obi', 'shaper')
await person('bola', 'Bola Ade', 'admin')
await person('tunde', 'Tunde Musa', 'shaper')

console.log('-- the approval inbox')
const r1 = await propose('ndidi', 'ada')
await ok('the Technology lead (not a super admin) sees the request waiting for them', () => inbox('kemi'), r => r.rows.length === 1 && r.rows[0].request_id === r1 && r.rows[0].target_name === 'Ada Obi' && r.rows[0].requested_by === 'Ndidiamaka Ukeje' && r.rows[0].approve_as === 'Technology lead' && r.rows[0].other_approver === null)
await ok('...and the Curator sees it, to approve as the Curator', () => inbox('solape'), r => r.rows.length === 1 && r.rows[0].approve_as === 'Curator')
await ok('the Technology co-lead sees nothing', () => inbox('ndidi'), none)
await ok('the Vice Curator sees nothing', () => inbox('pauline'), none)
await ok('a plain Shaper sees nothing', () => inbox('tunde'), none)
await ok('Ada, the person being promoted, sees nothing', () => inbox('ada'), none)
await refused('anon cannot call it', () => as('anon', `select * from public.super_admin_approvals_for_me()`), /permission denied/)
await ok('the Technology lead approves from Home', () => approve('kemi', r1), r => r.rows[0].r === 'waiting for second approval')
await ok('...it leaves their inbox', () => inbox('kemi'), none)
await ok('...the Curator still sees it, with who approved first', () => inbox('solape'), r => r.rows.length === 1 && r.rows[0].other_approver === 'Kemi Bello')
await ok('...the Curator completes it', () => approve('solape', r1), r => r.rows[0].r === 'approved')
await ok('...nobody has anything waiting', async () => ({ rows: [...(await inbox('solape')).rows, ...(await inbox('kemi')).rows] }), none)
await ok('...Ada is a super admin', () => roleOf('ada'), r => r === 'super_admin')

console.log('-- the proposer may also approve, as the Curator or the Technology lead')
const r2 = await propose('solape', 'bola')
await ok('the Curator proposed Bola and still sees the request to approve', () => inbox('solape'), r => r.rows.length === 1 && r.rows[0].request_id === r2)
await ok('...the Curator approves her own proposal', () => approve('solape', r2), r => r.rows[0].r === 'waiting for second approval')
await ok('...the Technology lead approves second', () => approve('kemi', r2), r => r.rows[0].r === 'approved')
await ok('...Bola is a super admin: two different people signed off', () => roleOf('bola'), r => r === 'super_admin')

console.log('-- two different people must sign off')
// Solape is also made a Technology lead: she holds both approving roles
await db.query(`insert into public.committee_memberships (profile_id, committee_id, role) select $1, id, 'lead' from public.committees where slug = 'technology-website'`, [P.solape.p])
const r3 = await propose('solape', 'tunde')
await ok('Solape (Curator and Technology lead) approves once', () => approve('solape', r3), r => r.rows[0].r === 'waiting for second approval')
await refused('...she cannot give the second approval too', () => approve('solape', r3), /two different people/)
await ok('...so it no longer waits for her', () => inbox('solape'), none)
await ok('...Tunde is still a Shaper', () => roleOf('tunde'), r => r === 'shaper')
await ok('...it waits for Kemi, as the Technology lead', () => inbox('kemi'), r => r.rows.length === 1 && r.rows[0].approve_as === 'Technology lead' && r.rows[0].other_approver === 'Solape Sonuga')
await ok('...Kemi completes it', () => approve('kemi', r3), r => r.rows[0].r === 'approved')

console.log('-- nobody approves their own promotion')
const r4 = await propose('ndidi', 'kemi')
await ok('Kemi does not see the request to promote herself', () => inbox('kemi'), none)
await refused('...and cannot approve it', () => approve('kemi', r4), /Nobody approves their own request/)
await ok('the Curator still can', () => inbox('solape'), r => r.rows.length === 1 && r.rows[0].request_id === r4)

console.log('-- access ends with the role')
await db.query(`update public.committee_memberships set hub_year = '2025-2026' where profile_id = $1`, [P.solape.p])
await ok('after handover, last year\'s Curator has nothing waiting', () => inbox('solape'), none)

console.log('-- running 016 again changes nothing')
await runFile(db, migration('016_approval_inbox.sql'), '016_approval_inbox.sql (second run)')
await ok('the inbox still works', () => inbox('ndidi'), none)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
