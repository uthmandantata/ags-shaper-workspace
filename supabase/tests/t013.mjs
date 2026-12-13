// 013_partner_owner_stage.sql: a partner's relationship owner with only "view" (or no) partner rights changes the
// stage, as well as logging contacts and setting the follow-up, and still nothing else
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
    await db.exec(`set local role authenticated`); await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [P[key].u])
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

await person('funmi', 'Grants Member', 'shaper', [['grants-partnerships', 'member']])
await person('maxwell', 'Communications Member', 'shaper', [['communications', 'member']])
await person('ifechi', 'Climate Lead', 'shaper', [['climate-environment', 'lead']])
await person('emmanuel', 'Plain Shaper owner', 'shaper')
await person('ada', 'Plain Shaper', 'shaper')

const add = async (name, owner) => (await as('funmi', `insert into public.partners (name, stage, owner_id, main_contact_email) values ($1, 'prospect', $2, 'a@b.ng') returning id`, [name, P[owner].p])).rows[0].id
const school = await add('Primary School', 'emmanuel')
const wipo = await add('WIPO', 'ifechi')
const setStage = (key, id, stage) => as(key, `update public.partners set stage = $2 where id = $1 returning stage`, [id, stage])

console.log('-- the owner changes the stage (013)')
await ok('an owner with no partner rights moves their partner to "in talks"', () => setStage('emmanuel', school, 'in_talks'), r => r.rows[0]?.stage === 'in_talks')
await ok('...and on to "active"', () => setStage('emmanuel', school, 'active'), r => r.rows[0]?.stage === 'active')
await ok('...together with the follow-up', () => as('emmanuel', `update public.partners set stage = 'committed', next_step = 'Sign the letter', next_step_due = current_date + 7 where id = $1 returning stage, next_step`, [school]), r => r.rows[0]?.stage === 'committed' && r.rows[0].next_step === 'Sign the letter')
await ok('...and to "past"', () => setStage('emmanuel', school, 'past'), r => r.rows[0]?.stage === 'past')
await ok('a lead (view) who owns a partner changes its stage', () => setStage('ifechi', wipo, 'active'), r => r.rows[0]?.stage === 'active')
await denied('...but still cannot rename it', () => as('emmanuel', `update public.partners set name = 'Renamed' where id = $1 returning id`, [school]))
await denied('...or hand it to someone else', () => as('emmanuel', `update public.partners set owner_id = $2 where id = $1 returning id`, [school, P.ada.p]))
await denied('...or change the main contact', () => as('emmanuel', `update public.partners set main_contact_email = 'me@x.ng' where id = $1 returning id`, [school]))
await denied('...or change the stage and the name together', () => as('emmanuel', `update public.partners set stage = 'active', name = 'x' where id = $1 returning id`, [school]))
await denied('...or delete it', () => as('emmanuel', `update public.partners set deleted_at = now() where id = $1 returning id`, [school]))
await ok('...and the refusal mentions the stage', async () => { try { await as('emmanuel', `update public.partners set name = 'x' where id = $1`, [school]); return { rows: [] } } catch (e) { return { rows: [{ m: e.message }] } } }, r => /change the stage, log contacts and set the follow-up/.test(r.rows[0]?.m ?? ''))
await ok('...the stage stays where the owner left it', () => db.query(`select stage, name from public.partners where id = $1`, [school]), r => r.rows[0].stage === 'past' && r.rows[0].name === 'Primary School')

console.log('-- people who are not the owner')
await denied('a plain Shaper cannot change the stage of a partner they do not own', () => setStage('ada', school, 'active'), none)
await denied('Communications (view) cannot change the stage', () => setStage('maxwell', school, 'active'), none)
await denied('a lead cannot change the stage of a partner they do not own', () => setStage('ifechi', school, 'active'), none)
await ok('Grants & Partnerships still changes everything', () => as('funmi', `update public.partners set stage = 'active', name = 'Primary School Abuja' where id = $1 returning stage`, [school]), r => r.rows[0]?.stage === 'active')

console.log('-- access ends with the role')
await db.query(`update public.profiles set workspace_role = 'alumni' where id = $1`, [P.emmanuel.p])
await denied('an owner who becomes alumni cannot change the stage', () => setStage('emmanuel', school, 'past'), none)
await db.query(`update public.profiles set workspace_role = 'shaper' where id = $1`, [P.emmanuel.p])

console.log('-- running 013 again changes nothing')
await runFile(db, migration('013_partner_owner_stage.sql'), '013_partner_owner_stage.sql (second run)')
await ok('one owner guard on partners', () => db.query(`select count(*)::int as n from pg_trigger where tgrelid = 'public.partners'::regclass and tgname = 'partners_owner_guard'`), r => r.rows[0].n === 1)
await ok('the owner still changes the stage', () => setStage('emmanuel', school, 'committed'), one)
await denied('...and still cannot rename it', () => as('emmanuel', `update public.partners set name = 'x' where id = $1 returning id`, [school]))

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
