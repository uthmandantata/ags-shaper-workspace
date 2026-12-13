// 015_roles_access.sql: the Roles & access page. The permissions table's labels, assign_roles(), the super admin
// requests (no self-approval, no duplicates, approvers who aren't super admins, who rejected), at least one super
// admin, and access_log_search()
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
async function refused(label, fn, pattern) {
  try { await fn(); fail++; console.log('**FAIL  ' + label + ' -> was allowed') }
  catch (e) { if (pattern.test(e.message)) { pass++; console.log('  pass  ' + label + ' (' + e.message.slice(0, 80) + ')') } else { fail++; console.log('**FAIL  ' + label + ' -> wrong error: ' + e.message) } }
}
const none = r => r.rows.length === 0 || r.affectedRows === 0
const val = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0] ?? {})[0]
const comm = async slug => val(`select id from public.committees where slug = $1`, [slug])
const roleOf = key => val(`select workspace_role from public.profiles where id = $1`, [P[key].p])
const mships = key => db.query(`select c.slug, m.role, m.title from public.committee_memberships m join public.committees c on c.id = m.committee_id where m.profile_id = $1 and m.hub_year = public.current_hub_year() order by c.slug`, [P[key].p])
const logCount = async () => Number(await val(`select count(*) from public.access_log`))
const assign = (key, target, role, list) => as(key, `select public.assign_roles($1, $2, $3::jsonb) as r`, [P[target].p, role, JSON.stringify(list)])

await person('solape', 'Solape Sonuga', 'super_admin', [['curatorship', 'lead']])
await person('uthman', 'Uthman Dantata', 'super_admin', [['technology-website', 'lead']])
await person('ndidi', 'Ndidiamaka Ukeje', 'super_admin', [['technology-website', 'co-lead']])
await person('pauline', 'Pauline Okoeguale', 'admin', [['curatorship', 'co-lead']])
await person('ali', 'Ali Lawan', 'admin')
await person('ada', 'Ada Obi', 'shaper', [['communications', 'member']])
await person('bola', 'Bola Ade', 'shaper')
await person('tola', 'Tola Ige', 'shaper')
await person('luke', 'Luke Alade', 'shaper', [['elections', 'chair']])
await person('alum', 'Old Shaper', 'alumni')
await person('newbie', 'New Login', null)
const ELEC = await comm('elections'), TECH = await comm('technology-website'), CUR = await comm('curatorship')
const COMMS = await comm('communications'), LEGAL = await comm('legal'), FIN = await comm('finance'), EVENTS = await comm('public-engagements-events')

console.log('-- the permissions table and its labels, from the database')
await ok('a super admin reads the 10 levels of the legend', () => as('solape', `select level, label, description from public.access_levels order by sort_order`), r => r.rows.length === 10 && r.rows[0].label === 'Full' && r.rows[9].label === 'View')
await ok('...the 11 areas in the design order', () => as('solape', `select area from public.access_areas order by sort_order`), r => r.rows.map(x => x.area).join() === 'resources,members,projects,recruitment,events,meetings,impact,knowledge,partners,money,settings')
await ok('...the 13 rows, Super admin first and Alumni last', () => as('solape', `select role_key, label from public.access_roles order by sort_order`), r => r.rows.length === 13 && r.rows[0].role_key === 'super_admin' && r.rows[12].role_key === 'alumni')
await ok('...and the permissions themselves', () => as('solape', `select count(*)::int as n from public.access_matrix`), r => r.rows[0].n > 80)
await ok('every level in the permissions table has a legend entry', () => db.query(`select distinct level from public.access_matrix where level not in (select level from public.access_levels)`), none)
await ok('every area has a column name', () => db.query(`select distinct area from public.access_matrix where area not in (select area from public.access_areas)`), none)
await ok('every role in the permissions table has a row name', () => db.query(`select distinct role_key from public.access_matrix where role_key not in (select role_key from public.access_roles)`), none)
await denied('an admin cannot read the labels', () => as('ali', `select * from public.access_levels`), none)
await denied('a Shaper cannot read the roles', () => as('ada', `select * from public.access_roles`), none)
await denied('anon cannot read the areas', () => as('anon', `select * from public.access_areas`), none)
await denied('a super admin cannot change the legend from the app', () => as('solape', `update public.access_levels set label = 'X' where level = 'full' returning level`), none)
await denied('...or add a level', () => as('solape', `insert into public.access_levels values ('x', 'X', 'x', 99)`))

console.log('-- assign roles')
let before = await logCount()
await ok('a super admin makes Ada an admin, Communications lead and Legal co-lead', () => assign('solape', 'ada', 'admin', [
  { committee_id: COMMS, role: 'lead' }, { committee_id: LEGAL, role: 'co-lead', title: 'Co-Lead, Legal' }]), r => r.rows[0].r === 'saved')
await ok('...her workspace role changed', () => roleOf('ada'), r => r === 'admin')
await ok('...and her committee roles for this hub year', () => mships('ada'), r => JSON.stringify(r.rows) === JSON.stringify([{ slug: 'communications', role: 'lead', title: null }, { slug: 'legal', role: 'co-lead', title: 'Co-Lead, Legal' }]))
await ok('...three entries in the access log, by Solape', async () => ({ rows: (await db.query(`select action, actor_id from public.access_log order by id desc limit 3`)).rows }), r => r.rows.length === 3 && r.rows.every(x => x.actor_id === P.solape.p) && r.rows.map(x => x.action).sort().join() === 'committee_added,committee_changed,role_changed')
before = await logCount()
await ok('saving the same roles again', () => assign('solape', 'ada', 'admin', [{ committee_id: COMMS, role: 'lead' }, { committee_id: LEGAL, role: 'co-lead', title: 'Co-Lead, Legal' }]), r => r.rows[0].r === 'saved')
await ok('...writes nothing to the access log', () => logCount(), n => n === before)
await db.query(`insert into public.committee_memberships (profile_id, committee_id, role, hub_year) values ($1, $2, 'lead', '2025-2026')`, [P.ada.p, FIN])
await ok('dropping Legal and adding Finance as a member', () => assign('solape', 'ada', 'admin', [{ committee_id: COMMS, role: 'lead' }, { committee_id: FIN, role: 'member' }]), r => r.rows[0].r === 'saved')
await ok('...Legal is gone, Finance is there', () => mships('ada'), r => r.rows.map(x => x.slug + ':' + x.role).join() === 'communications:lead,finance:member')
await ok('...last hub year\'s roles are left alone', () => db.query(`select role from public.committee_memberships where profile_id = $1 and hub_year = '2025-2026'`, [P.ada.p]), r => r.rows.length === 1 && r.rows[0].role === 'lead')
await ok('...and the removal is in the access log', () => db.query(`select details from public.access_log where action = 'committee_removed' and subject_id = $1`, [P.ada.p]), r => r.rows.length === 1 && /Legal/.test(r.rows[0].details))
await ok('a title is trimmed, and a blank title is stored as none', () => assign('solape', 'ada', 'admin', [{ committee_id: COMMS, role: 'lead', title: '  ' }, { committee_id: FIN, role: 'member', title: ' Treasurer ' }]), r => r.rows[0].r === 'saved')
await ok('...', () => mships('ada'), r => r.rows[0].title === null && r.rows[1].title === 'Treasurer')
await ok('giving a new login access as a Shaper', () => assign('uthman', 'newbie', 'shaper', [{ committee_id: EVENTS, role: 'member' }]), r => r.rows[0].r === 'saved')
await ok('...', () => roleOf('newbie'), r => r === 'shaper')
await ok('taking access away again (no access)', () => assign('uthman', 'newbie', null, []), r => r.rows[0].r === 'saved')
await ok('...role is empty and the committee role is gone', async () => ({ rows: [await roleOf('newbie'), (await mships('newbie')).rows.length] }), r => r.rows[0] === null && r.rows[1] === 0)

console.log('-- assign roles: who and what is refused')
await denied('an admin cannot assign roles', () => assign('ali', 'bola', 'admin', []))
await denied('...nor can the Vice Curator (an admin)', () => assign('pauline', 'bola', 'shaper', [{ committee_id: COMMS, role: 'lead' }]))
await denied('a Shaper cannot give themselves a role', () => assign('bola', 'bola', 'admin', []))
await denied('anon cannot call assign_roles', () => as('anon', `select public.assign_roles($1, 'admin', '[]')`, [P.bola.p]))
await refused('an alumna cannot hold committee roles', () => assign('solape', 'alum', 'alumni', [{ committee_id: COMMS, role: 'member' }]), /Alumni and people without access/)
await refused('a committee listed twice is refused', () => assign('solape', 'bola', 'admin', [{ committee_id: COMMS, role: 'member' }, { committee_id: COMMS, role: 'lead' }]), /listed twice/)
await ok('...and nothing was saved (the role stays Shaper)', () => roleOf('bola'), r => r === 'shaper')
await refused('an unknown committee is refused', () => assign('solape', 'bola', 'shaper', [{ committee_id: '00000000-0000-0000-0000-000000000001', role: 'member' }]), /doesn't exist/)
await refused('an unknown committee role is refused', () => assign('solape', 'bola', 'shaper', [{ committee_id: COMMS, role: 'boss' }]), /one of: member, lead, co-lead, chair/)
await refused('a list that is not a list is refused', () => as('solape', `select public.assign_roles($1, 'shaper', '{"a":1}'::jsonb)`, [P.bola.p]), /must be a list/)
await refused('a member in the trash is refused', async () => { await db.query(`update public.profiles set deleted_at = now() where id = $1`, [P.tola.p]); try { return await assign('solape', 'tola', 'admin', []) } finally { await db.query(`update public.profiles set deleted_at = null where id = $1`, [P.tola.p]) } }, /in the trash/)
await ok('becoming alumni clears this year\'s committees', async () => { await assign('solape', 'bola', 'shaper', [{ committee_id: COMMS, role: 'member' }]); return assign('solape', 'bola', 'alumni', []) }, r => r.rows[0].r === 'saved')
await ok('...', async () => ({ rows: [await roleOf('bola'), (await mships('bola')).rows.length] }), r => r.rows[0] === 'alumni' && r.rows[1] === 0)
await assign('solape', 'bola', 'shaper', [])
await denied('direct changes to the role still go through the 002 guard (a Shaper cannot)', () => as('bola', `update public.profiles set workspace_role = 'admin' where id = $1 returning id`, [P.bola.p]))
await denied('a super admin still cannot write super_admin straight to the table', () => as('solape', `update public.profiles set workspace_role = 'super_admin' where id = $1 returning id`, [P.bola.p]))

console.log('-- picking super admin files a request instead')
await ok('Uthman picks super admin for Bola, plus a committee', () => assign('uthman', 'bola', 'super_admin', [{ committee_id: EVENTS, role: 'co-lead' }]), r => r.rows[0].r === 'requested')
await ok('...Bola is still a Shaper', () => roleOf('bola'), r => r === 'shaper')
await ok('...the committee role was saved', () => mships('bola'), r => r.rows.length === 1 && r.rows[0].role === 'co-lead')
await ok('...one pending request, by Uthman', () => db.query(`select requested_by, status from public.super_admin_requests where target_profile_id = $1`, [P.bola.p]), r => r.rows.length === 1 && r.rows[0].requested_by === P.uthman.p && r.rows[0].status === 'pending')
await ok('...the log says who proposed whom and who must approve', () => db.query(`select details from public.access_log where action = 'super_admin_proposed' and subject_id = $1`, [P.bola.p]), r => r.rows[0]?.details === 'Uthman Dantata proposed Bola Ade as a super admin. Waiting for the Curator and the Technology lead.')
await refused('a second request for Bola is refused', () => assign('solape', 'bola', 'super_admin', []), /already a request waiting/)
await refused('...also through request_super_admin()', () => as('ndidi', `select public.request_super_admin($1)`, [P.bola.p]), /already a request waiting/)
await refused('an alumna cannot be proposed', () => assign('solape', 'alum', 'super_admin', []), /current Shaper or admin/)
await db.query(`insert into public.elections (title, year, chair_id) values ('2027 election', 2027, $1)`, [P.luke.p])
await refused('the Elections Chair of a running election cannot be proposed', () => assign('solape', 'luke', 'super_admin', [{ committee_id: ELEC, role: 'chair' }]), /Elections Chair/)
await ok('...and no request was filed', () => db.query(`select 1 from public.super_admin_requests where target_profile_id = $1`, [P.luke.p]), none)
await denied('an admin cannot propose a super admin', () => as('ali', `select public.request_super_admin($1)`, [P.tola.p]))

console.log('-- approvals')
const reqFor = key => val(`select id from public.super_admin_requests where target_profile_id = $1 and status = 'pending'`, [P[key].p])
const bolaReq = await reqFor('bola')
await denied('a Shaper cannot approve', () => as('ada', `select public.approve_super_admin($1)`, [bolaReq]))
await denied('the Vice Curator cannot approve', () => as('pauline', `select public.approve_super_admin($1)`, [bolaReq]))
await denied('the Technology co-lead cannot approve', () => as('ndidi', `select public.approve_super_admin($1)`, [bolaReq]))
await ok('the Curator approves first', () => as('solape', `select public.approve_super_admin($1) as r`, [bolaReq]), r => r.rows[0].r === 'waiting for second approval')
await ok('...the approval is in the access log', () => db.query(`select details from public.access_log where action = 'super_admin_approval' and subject_id = $1`, [P.bola.p]), r => r.rows[0]?.details === 'Solape Sonuga approved Bola Ade as a super admin, as the Curator.')
await denied('...and cannot approve twice', () => as('solape', `select public.approve_super_admin($1)`, [bolaReq]))
await ok('...Bola is still a Shaper', () => roleOf('bola'), r => r === 'shaper')
await ok('the Technology lead approves second', () => as('uthman', `select public.approve_super_admin($1) as r`, [bolaReq]), r => r.rows[0].r === 'approved')
await ok('...Bola is a super admin', () => roleOf('bola'), r => r === 'super_admin')
await ok('...the log names who proposed and who approved', () => db.query(`select details from public.access_log where action = 'super_admin_approved' and subject_id = $1`, [P.bola.p]), r => r.rows[0]?.details === 'Bola Ade is now a super admin. Proposed by Uthman Dantata, approved by Solape Sonuga (Curator) and Uthman Dantata (Technology lead).')
await denied('an approved request cannot be approved again', () => as('solape', `select public.approve_super_admin($1)`, [bolaReq]))

console.log('-- an approver who is not a super admin')
// Tola becomes a second Technology lead, as a plain Shaper (in real life, a new Technology lead after handover)
await assign('solape', 'tola', 'shaper', [{ committee_id: TECH, role: 'lead' }])
await ok('a request for Ada (an admin)', () => as('ndidi', `select public.request_super_admin($1) as id`, [P.ada.p]), r => !!r.rows[0].id)
const adaReq = await reqFor('ada')
await ok('Tola, a Technology lead but not a super admin, sees the requests', () => as('tola', `select id from public.super_admin_requests where status = 'pending'`), r => r.rows.length === 1)
await ok('a plain admin does not', () => as('ali', `select id from public.super_admin_requests`), none)
await ok('Tola approves as the Technology lead', () => as('tola', `select public.approve_super_admin($1) as r`, [adaReq]), r => r.rows[0].r === 'waiting for second approval')
await ok('...the Curator completes it', () => as('solape', `select public.approve_super_admin($1) as r`, [adaReq]), r => r.rows[0].r === 'approved')
await ok('...Ada is a super admin', () => roleOf('ada'), r => r === 'super_admin')

console.log('-- nobody approves their own request')
await ok('a request for Tola herself', () => as('uthman', `select public.request_super_admin($1) as id`, [P.tola.p]), r => !!r.rows[0].id)
const tolaReq = await reqFor('tola')
await refused('Tola cannot approve her own request', () => as('tola', `select public.approve_super_admin($1)`, [tolaReq]), /Nobody approves their own request/)
await ok('...the request has no approvals', () => db.query(`select curator_approved_by, tech_lead_approved_by from public.super_admin_requests where id = $1`, [tolaReq]), r => r.rows[0].curator_approved_by === null && r.rows[0].tech_lead_approved_by === null)

console.log('-- rejecting')
await denied('a Shaper cannot reject', () => as('luke', `select public.reject_super_admin($1)`, [tolaReq]))
await denied('an admin cannot reject', () => as('ali', `select public.reject_super_admin($1)`, [tolaReq]))
await ok('the Curator rejects', () => as('solape', `select public.reject_super_admin($1)`, [tolaReq]))
await ok('...rejected, by Solape, with a date', () => db.query(`select status, rejected_by, decided_at from public.super_admin_requests where id = $1`, [tolaReq]), r => r.rows[0].status === 'rejected' && r.rows[0].rejected_by === P.solape.p && !!r.rows[0].decided_at)
await ok('...the log says who rejected', () => db.query(`select details from public.access_log where action = 'super_admin_rejected' and subject_id = $1`, [P.tola.p]), r => r.rows[0]?.details === 'Solape Sonuga rejected the request to make Tola Ige a super admin.')
await refused('rejecting again says it is not pending', () => as('uthman', `select public.reject_super_admin($1)`, [tolaReq]), /not pending/)
await ok('a new request for Tola can be filed after a rejection', () => as('uthman', `select public.request_super_admin($1) as id`, [P.tola.p]), r => !!r.rows[0].id)
const tolaReq2 = await reqFor('tola')
await ok('Tola (an approver, not a super admin) can reject a request', async () => { await as('tola', `select public.reject_super_admin($1)`, [tolaReq2]); return db.query(`select rejected_by from public.super_admin_requests where id = $1`, [tolaReq2]) }, r => r.rows[0].rejected_by === P.tola.p)
await ok('a request for Ali', () => as('uthman', `select public.request_super_admin($1) as id`, [P.ali.p]), r => !!r.rows[0].id)
const aliReq = await reqFor('ali')
await assign('solape', 'ali', 'alumni', [])
await refused('if Ali becomes alumni meanwhile, approving is refused', () => as('solape', `select public.approve_super_admin($1)`, [aliReq]), /no longer a current Shaper or admin/)
await ok('...and any super admin can reject it', () => as('ndidi', `select public.reject_super_admin($1)`, [aliReq]))

console.log('-- the access log with a search')
const search = (key, q, before = null, limit = 50) => as(key, `select * from public.access_log_search($1, $2, $3)`, [q, before, limit])
await ok('a super admin reads the log, newest first', () => search('solape', null), r => r.rows.length > 10 && r.rows.every((x, i, a) => i === 0 || Number(a[i - 1].id) > Number(x.id)))
await ok('...with who did it and who it was about', () => search('solape', 'now a super admin'), r => r.rows.some(x => x.actor_name === 'Uthman Dantata' && x.subject_name === 'Bola Ade'))
await ok('searching words in the entry, any case', () => search('solape', 'REJECTED the request'), r => r.rows.length === 3 && r.rows.every(x => x.action === 'super_admin_rejected'))
await ok('searching the name of who made the change', () => search('solape', 'ndidiamaka'), r => r.rows.length >= 1 && r.rows.every(x => x.actor_name === 'Ndidiamaka Ukeje' || /Ndidiamaka/.test(x.details) || x.subject_name === 'Ndidiamaka Ukeje'))
await ok('searching the kind of change ("committee removed")', () => search('solape', 'committee removed'), r => r.rows.length >= 1 && r.rows.every(x => x.action === 'committee_removed'))
await ok('% and _ are plain characters, not wildcards', () => search('solape', '%'), none)
await ok('a blank search shows everything', async () => ({ rows: [(await search('solape', '   ', null, 200)).rows.length, await logCount()] }), r => r.rows[0] === Math.min(200, r.rows[1]))
const first = (await search('solape', null, null, 5)).rows
await ok('pages of 5: the next page starts after the last one shown', () => search('solape', null, first[4].id, 5), r => r.rows.length === 5 && Number(r.rows[0].id) < Number(first[4].id))
await denied('an admin cannot read the log', () => search('ali', null))
await denied('a Shaper cannot read the log', () => search('luke', 'super'))
await denied('anon cannot call it', () => as('anon', `select * from public.access_log_search(null, null, 5)`))

console.log('-- the hub keeps at least one super admin')
// Super admins now: Solape, Uthman, Ndidi, Bola, Ada
for (const k of ['ada', 'bola', 'ndidi']) await assign('solape', k, 'shaper', [])
await ok('down to two super admins', () => val(`select public.super_admin_count()`), n => n === 2)
await ok('Uthman steps down himself', () => assign('uthman', 'uthman', 'shaper', [{ committee_id: TECH, role: 'lead' }]), r => r.rows[0].r === 'saved')
await refused('the last super admin cannot step down', () => assign('solape', 'solape', 'admin', [{ committee_id: CUR, role: 'lead' }]), /at least one super admin/)
await refused('...or be demoted straight in the table', () => as('solape', `update public.profiles set workspace_role = 'admin' where id = $1`, [P.solape.p]), /at least one super admin/)
await refused('...or moved to the trash', () => as('solape', `update public.profiles set deleted_at = now() where id = $1`, [P.solape.p]), /at least one super admin/)
await ok('...she is still a super admin', () => roleOf('solape'), r => r === 'super_admin')
await ok('the SQL editor can still change it (and change it back)', async () => { await db.query(`update public.profiles set workspace_role = 'admin' where id = $1`, [P.solape.p]); await db.query(`update public.profiles set workspace_role = 'super_admin' where id = $1`, [P.solape.p]); return roleOf('solape') }, r => r === 'super_admin')

console.log('-- running 015 again changes nothing')
const counts = `select (select count(*) from public.access_levels) || '/' || (select count(*) from public.access_areas) || '/' || (select count(*) from public.access_roles) || '/' || (select count(*) from public.super_admin_requests) as c`
const c1 = await val(counts)
await runFile(db, migration('015_roles_access.sql'), '015_roles_access.sql (second run)')
await ok('same labels and requests', () => val(counts), c => c === c1)
await ok('one last-super-admin guard on profiles', () => db.query(`select count(*)::int as n from pg_trigger where tgrelid = 'public.profiles'::regclass and tgname = 'profiles_last_super_admin'`), r => r.rows[0].n === 1)
await ok('assign_roles still works', () => assign('solape', 'bola', 'admin', []), r => r.rows[0].r === 'saved')
await refused('...and the last super admin is still protected', () => assign('solape', 'solape', 'shaper', []), /at least one super admin/)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
