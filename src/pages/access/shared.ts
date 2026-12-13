import type { CommitteeRole, WorkspaceRole } from '../../lib/access'
import { supabase } from '../../lib/supabase'
import { must } from '../../lib/useAsync'

// Data for the Roles & access page (design/Access.dc.html). Everything here is readable by super admins only:
// access_matrix (002), its labels access_levels / access_areas / access_roles (015), and super_admin_requests
// (002, plus the Curator and the Technology lead since 015).

export type LevelRow = { level: string; label: string; description: string; sort_order: number }
export type AreaRow = { area: string; label: string; sort_order: number }
export type RoleRow = { role_key: string; label: string; sort_order: number }
export type MatrixRow = { role_key: string; area: string; level: string }
export type CommitteeRow = { id: string; slug: string; name: string; sort_order: number }
export type PersonRow = { id: string; full_name: string; photo_path: string | null; workspace_role: WorkspaceRole | null }
export type MembershipRow = {
  profile_id: string
  committee_id: string
  role: CommitteeRole
  title: string | null
  committee: CommitteeRow
}
export type RequestRow = {
  id: string
  target_profile_id: string
  requested_by: string
  curator_approved_by: string | null
  tech_lead_approved_by: string | null
  created_at: string
}

export type AccessData = {
  levels: LevelRow[]
  areas: AreaRow[]
  roles: RoleRow[]
  matrix: MatrixRow[]
  committees: CommitteeRow[]
  people: PersonRow[]
  memberships: MembershipRow[]
  requests: RequestRow[]
}

export async function loadAccess(hubYear: string | null): Promise<AccessData> {
  const [levels, areas, roles, matrix, committees, people, memberships, requests] = await Promise.all([
    supabase.from('access_levels').select('level, label, description, sort_order').order('sort_order'),
    supabase.from('access_areas').select('area, label, sort_order').order('sort_order'),
    supabase.from('access_roles').select('role_key, label, sort_order').order('sort_order'),
    supabase.from('access_matrix').select('role_key, area, level'),
    supabase.from('committees').select('id, slug, name, sort_order').is('deleted_at', null).order('sort_order'),
    supabase.from('profiles').select('id, full_name, photo_path, workspace_role').is('deleted_at', null).order('full_name'),
    supabase
      .from('committee_memberships')
      .select('profile_id, committee_id, role, title, committee:committees(id, slug, name, sort_order)')
      .eq('hub_year', hubYear ?? ''),
    supabase
      .from('super_admin_requests')
      .select('id, target_profile_id, requested_by, curator_approved_by, tech_lead_approved_by, created_at')
      .eq('status', 'pending')
      .order('created_at'),
  ])
  return {
    levels: must(levels) as LevelRow[],
    areas: must(areas) as AreaRow[],
    roles: must(roles) as RoleRow[],
    matrix: must(matrix) as MatrixRow[],
    committees: must(committees) as CommitteeRow[],
    people: must(people) as PersonRow[],
    memberships: ((must(memberships) ?? []) as unknown as (MembershipRow & { committee: CommitteeRow | null })[]).filter(
      (m): m is MembershipRow => !!m.committee,
    ),
    requests: must(requests) as RequestRow[],
  }
}

// ---------------------------------------------------------------------
// Labels and colours
// ---------------------------------------------------------------------

export const WORKSPACE_ROLES: { value: WorkspaceRole | null; label: string; hint: string }[] = [
  { value: 'super_admin', label: 'Super admin', hint: 'Everything, including roles and settings. Needs the Curator and the Technology lead.' },
  { value: 'admin', label: 'Admin', hint: 'Add, update and delete across the workspace. No roles or settings.' },
  { value: 'shaper', label: 'Shaper', hint: 'A current member: views, and edits their own items.' },
  { value: 'alumni', label: 'Alumni', hint: 'Read only. Never sees contact details.' },
  { value: null, label: 'No access', hint: 'Can sign in but sees nothing.' },
]

export function workspaceRoleLabel(role: WorkspaceRole | null): string {
  return WORKSPACE_ROLES.find((r) => r.value === role)?.label ?? 'No access'
}

export const COMMITTEE_ROLES: { value: CommitteeRole; label: string }[] = [
  { value: 'member', label: 'Member' },
  { value: 'lead', label: 'Lead' },
  { value: 'co-lead', label: 'Co-lead' },
  { value: 'chair', label: 'Chair' },
]

/** The level badges' colours, from the legend in design/Access.dc.html ("update" comes from 007 and has no design colour) */
export const LEVEL_STYLE: Record<string, string> = {
  full: 'bg-navy text-white',
  manage: 'bg-nav text-white',
  edit: 'bg-blue text-white',
  update: 'bg-white text-blue border border-blue',
  team: 'bg-[#DCE8F7] text-[#124A85]',
  own: 'bg-[#DDF3E6] text-[#0E6B3A]',
  add: 'bg-[#EDE4FB] text-[#5B2B9E]',
  publish: 'bg-[#FCE4EE] text-[#A30D4C]',
  rsvp: 'bg-[#FDF0D5] text-[#7A4E00]',
  view: 'bg-page text-[#3C4C75]',
}

// ---------------------------------------------------------------------
// "Access adds up": the combined rights of a workspace role plus committee roles, in plain words.
// The per-area rights come from access_matrix; my_role_keys() in 002 decides which rows count.
// The hub's rules that the database applies on top (supabase/README.md, "Decisions from the hub") are added as notes.
// ---------------------------------------------------------------------

export type Held = { slug: string; role: CommitteeRole }

const LEAD_ROLES: CommitteeRole[] = ['lead', 'co-lead', 'chair']

/** my_role_keys() from 002, for a role someone might be given */
export function roleKeysFor(role: WorkspaceRole | null, held: Held[]): string[] {
  if (!role) return []
  if (role === 'alumni') return ['alumni']
  const keys = ['shaper']
  if (role === 'admin') keys.push('admin')
  if (held.some((h) => LEAD_ROLES.includes(h.role))) keys.push('lead')
  for (const h of held) keys.push(`committee:${h.slug}`)
  return keys
}

const RANK: Record<string, number> = { full: 6, manage: 5, edit: 4, update: 3, add: 2, view: 1, publish: 1, rsvp: 1, team: 1, own: 1 }

type Group = { key: string; label: string; areas: string[] }

export type AccessResult = { groups: Group[]; notes: string[]; summary: string }

const join = (list: string[]) =>
  list.length <= 1 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`

export function describeAccess(
  role: WorkspaceRole | null,
  held: Held[],
  matrix: MatrixRow[],
  areas: AreaRow[],
): AccessResult {
  const has = (slug: string, roles?: CommitteeRole[]) => held.some((h) => h.slug === slug && (!roles || roles.includes(h.role)))
  const current = role === 'super_admin' || role === 'admin' || role === 'shaper'
  const curator = current && has('curatorship', ['lead'])
  const techLead = current && has('technology-website', ['lead'])
  const recruiter = current && (has('recruitment') || curator)
  const seesAllMoney = role === 'super_admin' || (current && (has('finance') || curator))
  const notes: string[] = []

  if (!role) {
    return { groups: [], notes: [], summary: 'No access yet: they can sign in, but see nothing until they get a role.' }
  }

  if (role === 'super_admin') {
    if (recruiter) notes.push(curator ? 'As the Curator, sees applicant details and scores.' : 'On Recruitment, so sees applicant details and scores.')
    else notes.push('Sees recruitment numbers only: applicant details stay with Recruitment and the Curator.')
    if (curator || techLead) notes.push(`As ${curator ? 'the Curator' : 'the Technology lead'}, approves new super admins.`)
    notes.push('No access to election data from nominations to results, and can never be the Elections Chair or observer.')
    return {
      groups: [],
      notes,
      summary: 'Everything in every area: roles, settings, deleting for good, exporting data and the access log.',
    }
  }

  const keys = roleKeysFor(role, held)
  const groups: Record<string, Group> = {}
  const order = ['full', 'manage', 'edit', 'update', 'team', 'publish', 'add', 'own', 'rsvp', 'view', 'numbers']
  const labels: Record<string, string> = {
    full: 'Full control',
    manage: 'Add, update and delete',
    edit: 'Add and update',
    update: 'Update what exists',
    team: 'Add, update and delete their committees’ items',
    publish: 'Publish to the website',
    add: 'Upload drafts for approval',
    own: 'Their own items only',
    rsvp: 'Reply to events',
    view: 'Read only',
    numbers: 'Numbers only',
  }
  const put = (key: string, area: string) => {
    groups[key] ??= { key, label: labels[key], areas: [] }
    groups[key].areas.push(area)
  }

  for (const a of areas) {
    const levels = matrix.filter((m) => m.area === a.area && keys.includes(m.role_key)).map((m) => m.level)
    if (!levels.length) continue
    const name = a.label.toLowerCase()

    // Money: only Finance, the Curator and super admins see every request (can_see_all_money() in 003)
    if (a.area === 'money' && !seesAllMoney) {
      put('own', name)
      continue
    }
    // Recruitment: only Recruitment and the Curator see applicants; admins see the numbers (is_recruiter() in 003)
    if (a.area === 'recruitment' && !recruiter) {
      put('numbers', name)
      continue
    }

    const best = levels.reduce((top, l) => (RANK[l] > RANK[top] ? l : top), levels[0])
    const bestRank = RANK[best]
    if (bestRank >= 2) put(best, name)
    if (levels.includes('team') && bestRank < RANK.manage) put('team', name)
    if (levels.includes('publish') && best !== 'full') put('publish', name)
    if (levels.includes('own') && bestRank < RANK.update && !levels.includes('team')) put('own', name)
    if (levels.includes('rsvp') && levels.every((l) => l === 'rsvp' || l === 'view')) put('rsvp', name)
    if (bestRank === 1 && levels.every((l) => l === 'view')) put('view', name)
  }

  if (role === 'alumni') notes.push('Never sees contact details.')
  if (role === 'admin') notes.push('Approves uploads and website changes, and verifies impact results.')
  if (recruiter) notes.push(curator ? 'As the Curator, sees applicant details and scores.' : 'Sees applicant details and scores.')
  if (seesAllMoney) notes.push('Sees every money request.')
  if (curator || techLead) notes.push(`As ${curator ? 'the Curator' : 'the Technology lead'}, approves new super admins.`)
  // can_approve_knowledge() in 009 (admins already have the note above)
  if (role !== 'admin' && current && (has('secretariat') || has('communications', ['lead', 'co-lead'])))
    notes.push('Approves knowledge base uploads.')
  if (role === 'shaper' && !held.length) notes.push('Holds no committee role, so has the Shaper row only.')

  const list = order.filter((k) => groups[k]).map((k) => groups[k])
  const summary = list.length ? list.map((g) => `${g.label.toLowerCase()}: ${join(g.areas)}`).join('; ') + '.' : 'Read only.'
  return { groups: list, notes, summary }
}

/** "Solape Sonuga (Curator)" or just the name */
export function nameWithTitle(person: PersonRow, memberships: MembershipRow[]): string {
  const titled = memberships.find((m) => m.profile_id === person.id && m.title)
  return titled ? `${person.full_name} (${titled.title})` : person.full_name
}

/** The people in a row of the permissions table, as in the design ("Maxwell Osarenkhoe + 6") */
export function rowPeople(roleKey: string, data: AccessData): string {
  const current = data.people.filter((p) => p.workspace_role === 'super_admin' || p.workspace_role === 'admin' || p.workspace_role === 'shaper')
  const names = (list: PersonRow[], titles = false) => {
    if (!list.length) return 'Nobody yet'
    const shown = list.map((p) => (titles ? nameWithTitle(p, data.memberships) : p.full_name))
    return shown.length <= 3 ? shown.join(', ') : `${shown[0]} + ${shown.length - 1}`
  }
  if (roleKey === 'super_admin') return names(data.people.filter((p) => p.workspace_role === 'super_admin'), true)
  if (roleKey === 'admin') return names(data.people.filter((p) => p.workspace_role === 'admin'), true)
  if (roleKey === 'lead') return `Leads of all ${data.committees.length} committees`
  if (roleKey === 'shaper') return `All ${current.length} members`
  if (roleKey === 'alumni') {
    const n = data.people.filter((p) => p.workspace_role === 'alumni').length
    return n ? `${n} past Shaper${n === 1 ? '' : 's'}` : 'Past Shapers'
  }
  if (roleKey.startsWith('committee:')) {
    const slug = roleKey.slice('committee:'.length)
    const rank = (r: CommitteeRole) => (LEAD_ROLES.includes(r) ? 0 : 1)
    const inIt = data.memberships
      .filter((m) => m.committee.slug === slug)
      .sort((a, b) => rank(a.role) - rank(b.role))
      .map((m) => current.find((p) => p.id === m.profile_id))
      .filter((p): p is PersonRow => !!p)
    return names(inIt)
  }
  return ''
}

/** Error text from the database. Its own refusals are written for people; only bare RLS errors need rewording. */
export function accessError(e: unknown): string {
  const err = e as { message?: string } | null
  if (/row-level security/i.test(err?.message ?? '')) return "You don't have permission to do that."
  return err?.message || 'Something went wrong. Please try again.'
}

export function approverNames(data: AccessData): { curator: string; tech: string } {
  const lead = (slug: string) =>
    data.memberships
      .filter((m) => m.committee.slug === slug && m.role === 'lead')
      .map((m) => data.people.find((p) => p.id === m.profile_id)?.full_name)
      .filter(Boolean)
      .join(' or ')
  return { curator: lead('curatorship') || 'the Curator', tech: lead('technology-website') || 'the Technology lead' }
}
