// What the signed-in person holds, and what that lets them see in the menu.
// The database decides what each person can actually read and change (row level security in
// supabase/migrations/002-003). These checks only keep the menu and buttons in step with it,
// following design/Sidebar.dc.html and the permissions table in design/Access.dc.html.

export type WorkspaceRole = 'super_admin' | 'admin' | 'shaper' | 'alumni'
export type CommitteeRole = 'member' | 'lead' | 'co-lead' | 'chair'

export type Committee = { id: string; slug: string; name: string; sort_order: number }

export type Membership = {
  committee_id: string
  role: CommitteeRole
  title: string | null
  committee: Committee
}

export type Me = {
  profileId: string
  fullName: string
  photoPath: string | null
  workspaceRole: WorkspaceRole | null
  memberships: Membership[]
  hubYear: string | null
  /** Holds or takes over a leadership role's handover note this hub year */
  hasHandoverNote: boolean
  /** Picked as a reviewer for a recruitment intake */
  isReviewer: boolean
  /** The relationship owner of at least one partner (they see and follow up their own partners) */
  ownsPartner: boolean
}

const LEAD_ROLES: CommitteeRole[] = ['lead', 'co-lead', 'chair']

export const isSuperAdmin = (me: Me) => me.workspaceRole === 'super_admin'
export const isAdmin = (me: Me) => me.workspaceRole === 'admin' || me.workspaceRole === 'super_admin'
export const isCurrentShaper = (me: Me) =>
  me.workspaceRole === 'super_admin' || me.workspaceRole === 'admin' || me.workspaceRole === 'shaper'
export const isAlumni = (me: Me) => me.workspaceRole === 'alumni'

/** Committee rights only count for current Shapers, for the current hub year (already filtered on load) */
export function inCommittee(me: Me, slug: string, roles?: CommitteeRole[]): boolean {
  return (
    isCurrentShaper(me) &&
    me.memberships.some((m) => m.committee.slug === slug && (!roles || roles.includes(m.role)))
  )
}

export const isLeadOfAny = (me: Me) => isCurrentShaper(me) && me.memberships.some((m) => LEAD_ROLES.includes(m.role))
export const isLeadOf = (me: Me, committeeId: string) =>
  isCurrentShaper(me) && me.memberships.some((m) => m.committee_id === committeeId && LEAD_ROLES.includes(m.role))

/** The Curator alone (lead of Curatorship), as in is_the_curator() */
export const isTheCurator = (me: Me) => inCommittee(me, 'curatorship', ['lead'])

/** is_super_admin_approver() in 015: the Curator and the Technology lead approve new super admins */
export const isSuperAdminApprover = (me: Me) => isTheCurator(me) || inCommittee(me, 'technology-website', ['lead'])

/** is_recruiter(): the Recruitment committee and the Curator see and manage applicants */
export const isRecruiter = (me: Me) => inCommittee(me, 'recruitment') || isTheCurator(me)

/** can_see_handover(): the whole handover table (admins, Secretariat and committee leads) */
export const canSeeAllHandover = (me: Me) => isAdmin(me) || isLeadOfAny(me) || inCommittee(me, 'secretariat')

/** can_manage_handover(): admins and the Curators (lead and co-lead of Curatorship) */
export const canManageHandover = (me: Me) => isAdmin(me) || inCommittee(me, 'curatorship', ['lead', 'co-lead'])

/** Members area: add new members (admins, Secretariat manage; Elections edit) */
export const canAddMembers = (me: Me) =>
  isAdmin(me) || inCommittee(me, 'secretariat') || inCommittee(me, 'elections')

/** Members area: update anyone (same roles as adding) */
export const canUpdateAnyMember = canAddMembers

/**
 * Can set up an election, as its Chair: guard_election() in 004 / 017 (lead, co-lead or chair of the Elections
 * committee this hub year). The Chair can never be a super admin.
 */
export const canSetUpElection = (me: Me) => inCommittee(me, 'elections', ['lead', 'co-lead', 'chair']) && !isSuperAdmin(me)

/** "Export all data" is a super admin right */
export const canExport = isSuperAdmin

/** Which menu items this person sees */
export function canSeeNav(me: Me, id: string): boolean {
  if (!me.workspaceRole) return false
  switch (id) {
    case 'home':
    case 'members':
    case 'events':
    case 'impact':
    case 'knowledge':
      return true
    // Alumni have no access to projects or meetings
    case 'projects':
    case 'meetings':
      return isCurrentShaper(me)
    // can_see_handover(): admins, Secretariat and committee leads, plus anyone holding a handover note
    case 'handover':
      return isAdmin(me) || isLeadOfAny(me) || inCommittee(me, 'secretariat') || (isCurrentShaper(me) && me.hasHandoverNote)
    // Recruitment and the Curator see applicants; admins see the numbers; reviewers see their assignments
    case 'recruitment':
      return isAdmin(me) || isRecruiter(me) || (isCurrentShaper(me) && me.isReviewer)
    // Roles who add or publish website resources. Everyone else reads them on the public site.
    case 'website':
      return isAdmin(me) || inCommittee(me, 'communications') || inCommittee(me, 'impact-office') || isLeadOfAny(me)
    // Every role with "view" or more on partners in the permissions table, plus relationship owners (partners_select in 003)
    case 'partners':
      return (
        isAdmin(me) ||
        isLeadOfAny(me) ||
        ['communications', 'secretariat', 'impact-office', 'finance', 'grants-partnerships', 'legal'].some((s) =>
          inCommittee(me, s),
        ) ||
        (isCurrentShaper(me) && me.ownsPartner)
      )
    // Everyone. What each person sees comes from the election rules in 004 and 017: Shapers (super admins included)
    // see the timeline, positions and published campaign pages; the Chair and observer see the whole setup.
    case 'elections':
      return true
    // "Super admins only" (design/Access.dc.html)
    case 'access':
      return isSuperAdmin(me)
    default:
      return false
  }
}

/** Shown under "Shaper Workspace" in the menu */
export function viewLabel(me: Me): string {
  switch (me.workspaceRole) {
    case 'super_admin':
      return 'Super admin'
    case 'admin':
      return 'Admin'
    case 'shaper':
      return 'Shaper view'
    case 'alumni':
      return 'Alumni view'
    default:
      return 'No access yet'
  }
}

function roleRank(m: { role: CommitteeRole; title: string | null }): number {
  if (m.role === 'lead' || m.role === 'chair') return 1
  if (m.role === 'co-lead') return 2
  if (m.title) return 3
  return 4
}

/** Committee roles in display order: titles and leads first, then by committee order */
export function sortMemberships<T extends { role: CommitteeRole; title: string | null; committee: Committee }>(list: T[]): T[] {
  return [...list].sort((a, b) => roleRank(a) - roleRank(b) || a.committee.sort_order - b.committee.sort_order)
}

/** "Curator", "Lead, Technology & Website", "Elections Chair" or the committee name for a plain member */
export function membershipLabel(m: { role: CommitteeRole; title: string | null; committee: Committee }): string {
  if (m.title) return m.title
  if (m.role === 'lead') return `Lead, ${m.committee.name}`
  if (m.role === 'co-lead') return `Co-Lead, ${m.committee.name}`
  if (m.role === 'chair') return `${m.committee.name} Chair`
  return m.committee.name
}

/**
 * The line under a person's name: their leadership roles ("Lead, Technology & Website"),
 * or "Shaper · Communications" for a member with no leadership role.
 */
export function roleLine(
  workspaceRole: WorkspaceRole | null,
  memberships: { role: CommitteeRole; title: string | null; committee: Committee }[],
): string {
  if (workspaceRole === 'alumni') return 'Alumni'
  if (!workspaceRole) return 'Waiting for access'
  const sorted = sortMemberships(memberships)
  const leading = sorted.filter((m) => roleRank(m) < 4)
  if (leading.length) return leading.map(membershipLabel).join(' · ')
  if (sorted.length) return `Shaper · ${sorted.map((m) => m.committee.name).join(', ')}`
  return 'Shaper'
}

export function initials(name: string): string {
  const words = name.replace(/[^\p{L}\s-]/gu, ' ').split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  return ((words[0][0] ?? '') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase()
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

// ---------------------------------------------------------------------
// The permissions table (design/Access.dc.html), mirrored from access_matrix in
// supabase/migrations/002_access.sql, with the meeting changes from 007_meeting_rights.sql (Shapers
// view meetings; the Impact Office updates but doesn't create them). The table is readable by super admins only,
// so the app keeps this copy to decide which buttons to show. Keep the two in step.
// ---------------------------------------------------------------------

export type Area =
  | 'resources' | 'members' | 'projects' | 'recruitment' | 'events' | 'meetings'
  | 'impact' | 'knowledge' | 'partners' | 'money' | 'settings'
export type Level = 'full' | 'manage' | 'edit' | 'update' | 'team' | 'own' | 'add' | 'publish' | 'rsvp' | 'view'
export type Action = 'view' | 'add' | 'update' | 'delete' | 'publish' | 'rsvp'

const MATRIX: Record<string, Partial<Record<Area, Level>>> = {
  admin: {
    resources: 'manage', members: 'manage', projects: 'manage', recruitment: 'view', events: 'manage', meetings: 'manage',
    impact: 'manage', knowledge: 'manage', partners: 'manage', money: 'view', settings: 'view',
  },
  'committee:communications': {
    resources: 'manage', members: 'view', projects: 'view', events: 'publish', meetings: 'view', impact: 'edit',
    knowledge: 'publish', partners: 'view',
  },
  'committee:secretariat': {
    resources: 'view', members: 'manage', projects: 'view', events: 'manage', meetings: 'full', impact: 'view',
    knowledge: 'manage', partners: 'view',
  },
  'committee:impact-office': {
    resources: 'manage', members: 'view', projects: 'manage', events: 'view', meetings: 'update', impact: 'full',
    knowledge: 'manage', partners: 'view', money: 'view',
  },
  'committee:finance': {
    resources: 'view', members: 'view', projects: 'view', events: 'view', meetings: 'view', impact: 'view',
    knowledge: 'edit', partners: 'view', money: 'full',
  },
  'committee:recruitment': {
    resources: 'view', members: 'view', projects: 'view', recruitment: 'full', events: 'edit', meetings: 'view',
    impact: 'view', knowledge: 'edit',
  },
  'committee:grants-partnerships': {
    resources: 'view', members: 'view', projects: 'edit', events: 'view', meetings: 'view', impact: 'view',
    knowledge: 'edit', partners: 'full', money: 'view',
  },
  'committee:legal': {
    resources: 'view', members: 'view', projects: 'view', events: 'view', meetings: 'view', impact: 'view',
    knowledge: 'manage', partners: 'manage',
  },
  'committee:elections': {
    resources: 'view', members: 'edit', projects: 'view', events: 'edit', meetings: 'view', impact: 'view',
    knowledge: 'edit', settings: 'team',
  },
  lead: {
    resources: 'add', members: 'team', projects: 'team', events: 'team', meetings: 'team', impact: 'team',
    knowledge: 'edit', partners: 'view', money: 'own',
  },
  shaper: {
    resources: 'view', members: 'own', projects: 'own', events: 'rsvp', meetings: 'view', impact: 'own',
    knowledge: 'add', money: 'own',
  },
  alumni: { resources: 'view', members: 'view', events: 'rsvp', impact: 'view', knowledge: 'view' },
}

/** The role keys someone holds right now, as in my_role_keys() */
function roleKeys(me: Me): string[] {
  const keys: string[] = []
  if (me.workspaceRole === 'admin') keys.push('admin')
  if (isCurrentShaper(me)) keys.push('shaper')
  if (isAlumni(me)) keys.push('alumni')
  if (isLeadOfAny(me)) keys.push('lead')
  if (isCurrentShaper(me)) for (const m of me.memberships) keys.push(`committee:${m.committee.slug}`)
  return keys
}

/** level_allows() from 002_access.sql, with the "update" level from 007_meeting_rights.sql */
function levelAllows(me: Me, level: Level, area: Area, action: Action, committeeId?: string | null, ownerId?: string | null): boolean {
  switch (level) {
    case 'full':
      return true
    case 'manage':
      return ['view', 'add', 'update', 'delete'].includes(action)
    case 'edit':
      return ['view', 'add', 'update'].includes(action)
    case 'update':
      return action === 'view' || action === 'update'
    case 'team':
      return action === 'view' || (['add', 'update', 'delete'].includes(action) && !!committeeId && isLeadOf(me, committeeId))
    case 'own':
      if (action === 'view') return area !== 'money' || ownerId === me.profileId
      return ['add', 'update', 'delete'].includes(action) && !!ownerId && ownerId === me.profileId
    case 'add':
      return action === 'view' || action === 'add'
    case 'publish':
      return action === 'view' || action === 'publish'
    case 'rsvp':
      return action === 'view' || action === 'rsvp'
    case 'view':
      return action === 'view'
  }
}

/**
 * can() from 002_access.sql: may this person take this action on a row that belongs to
 * this committee (for "team" rights) and this owner (for "own" rights)?
 */
export function can(me: Me, area: Area, action: Action, committeeId?: string | null, ownerId?: string | null): boolean {
  if (!me.workspaceRole) return false
  if (isSuperAdmin(me)) return true
  if (action === 'publish' && isAdmin(me)) return true
  return roleKeys(me).some((key) => {
    const level = MATRIX[key]?.[area]
    return !!level && levelAllows(me, level, area, action, committeeId, ownerId)
  })
}

/**
 * Could this person add a row in this area for some committee or owner? Used to decide whether to
 * show an "add" button before the committee and owner are chosen. Everyone with "own" rights can add
 * their own item; leads can add for their committee.
 */
export function canAddSome(me: Me, area: Area): boolean {
  return can(me, area, 'add', null, me.profileId) || me.memberships.some((m) => can(me, area, 'add', m.committee_id, null))
}

/** can_verify_impact(): admins and the Impact Office */
export const canVerifyImpact = (me: Me) => isAdmin(me) || inCommittee(me, 'impact-office')

// ---------------------------------------------------------------------
// Knowledge base and website resources
// ---------------------------------------------------------------------

export type ResourceType = 'newsletter' | 'project_report' | 'annual_report' | 'other'
export const RESOURCE_TYPES: ResourceType[] = ['newsletter', 'project_report', 'annual_report', 'other']

export type ResourceAction = 'add' | 'update' | 'delete' | 'publish'

/**
 * resource_can() from 010_website_resources.sql: the per-type table for website resources in design/Access.dc.html.
 * Admins and super admins can do everything with every type.
 */
export function resourceCan(me: Me, type: ResourceType, action: ResourceAction): boolean {
  if (!me.workspaceRole) return false
  if (isAdmin(me)) return true
  const comms = inCommittee(me, 'communications')
  const impact = inCommittee(me, 'impact-office')
  switch (type) {
    case 'newsletter':
    case 'other':
      return comms
    case 'project_report':
      if (action === 'add') return impact || isLeadOfAny(me)
      if (action === 'publish') return impact || comms
      return impact
    case 'annual_report':
      return (action === 'add' || action === 'update') && impact
  }
}

/**
 * can_approve_knowledge() from 009_knowledge_approvers.sql: admins, super admins, the Secretariat, and the
 * Communications lead and co-lead approve knowledge base uploads
 */
export const canApproveKnowledge = (me: Me) =>
  isAdmin(me) || inCommittee(me, 'secretariat') || inCommittee(me, 'communications', ['lead', 'co-lead'])

/**
 * The "On website" switch in the knowledge base (knowledge_to_website() in 008_knowledge.sql): "Publish" on the
 * knowledge base (Communications, admins, super admins), for the resource types this person can publish.
 */
export function websiteTypesFor(me: Me): ResourceType[] {
  if (!isCurrentShaper(me) || !can(me, 'knowledge', 'publish')) return []
  return RESOURCE_TYPES.filter((t) => resourceCan(me, t, 'publish'))
}
