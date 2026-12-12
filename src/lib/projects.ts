import type { PillTone } from '../components/ui'
import { can, isCurrentShaper, type Me } from './access'

export type ProjectStage = 'idea' | 'planning' | 'active' | 'reporting' | 'completed'
export type ProjectHealth = 'on_track' | 'behind' | null
export type FocusArea = 'education' | 'civic' | 'health' | 'climate' | 'safety' | 'skills' | 'technology' | 'hub'

/** The status pill on project cards (design/Projects.dc.html): health while running, else the stage */
export function projectPill(stage: ProjectStage, health: ProjectHealth): { label: string; tone: PillTone } {
  if (stage === 'completed') return { label: 'Done', tone: 'blue' }
  if (stage === 'reporting') return { label: 'Report due', tone: 'amber' }
  if (stage === 'idea') return { label: 'Idea', tone: 'grey' }
  if (health === 'behind') return { label: 'Behind', tone: 'magenta' }
  if (health === 'on_track') return { label: 'On track', tone: 'green' }
  return { label: 'Planning', tone: 'blue' }
}

/** Projects that are running: past the idea stage and not finished */
export const LIVE_STAGES: ProjectStage[] = ['planning', 'active', 'reporting']

/** The board columns, in order (design/Projects.dc.html) */
export const STAGES: { id: ProjectStage; label: string; column: string; tone: PillTone }[] = [
  { id: 'idea', label: 'Idea', column: 'Ideas', tone: 'grey' },
  { id: 'planning', label: 'Planning', column: 'Planning', tone: 'blue' },
  { id: 'active', label: 'Active', column: 'Active', tone: 'green' },
  { id: 'reporting', label: 'Reporting', column: 'Reporting', tone: 'amber' },
  { id: 'completed', label: 'Completed', column: 'Completed', tone: 'blue' },
]

export const stageLabel = (stage: ProjectStage) => STAGES.find((s) => s.id === stage)?.label ?? stage

/** The focus areas in the database (003_modules.sql). The first six have a filter button in the design. */
export const FOCUS_AREAS: { id: FocusArea; label: string }[] = [
  { id: 'education', label: 'Education' },
  { id: 'civic', label: 'Civic' },
  { id: 'health', label: 'Health' },
  { id: 'climate', label: 'Climate' },
  { id: 'safety', label: 'Safety' },
  { id: 'skills', label: 'Skills' },
  { id: 'technology', label: 'Technology' },
  { id: 'hub', label: 'Hub' },
]
export const DESIGN_AREAS: FocusArea[] = ['education', 'civic', 'health', 'climate', 'safety', 'skills']

export const areaLabel = (area: string | null | undefined) =>
  FOCUS_AREAS.find((a) => a.id === area)?.label ?? (area ? area.charAt(0).toUpperCase() + area.slice(1) : 'Hub-wide')

/** Share of milestones done, 0-100, or null when there are none */
export function milestoneProgress(milestones: { status: string }[]): number | null {
  if (!milestones.length) return null
  return (milestones.filter((m) => m.status === 'done').length / milestones.length) * 100
}

export function naira(amount: number | null | undefined): string {
  if (amount == null) return '—'
  return `₦${Number(amount).toLocaleString('en-NG', { maximumFractionDigits: 0 })}`
}

// ---------------------------------------------------------------------
// Rights on a project and its parts, mirroring the RLS in 003_modules.sql.
// The database enforces them; these only decide which buttons to show.
// ---------------------------------------------------------------------

export type ProjectRef = { id: string; committee_id: string | null; owner_id: string | null }

/** project_right(): the projects rights on this project's row */
export const projectRight = (me: Me, p: ProjectRef, action: 'update' | 'delete') =>
  can(me, 'projects', action, p.committee_id, p.owner_id)

/** Editing the project itself (projects_update allows update or delete rights) */
export const canEditProject = (me: Me, p: ProjectRef) => projectRight(me, p, 'update') || projectRight(me, p, 'delete')

/** Moving the project to the trash (can_trash 'projects') */
export const canTrashProject = (me: Me, p: ProjectRef) => projectRight(me, p, 'delete')

/** is_project_member(): the owner or someone on the team */
export const isProjectMember = (me: Me, p: ProjectRef, teamIds: string[]) =>
  isCurrentShaper(me) && (p.owner_id === me.profileId || teamIds.includes(me.profileId))

/** project_updates_insert */
export const canPostUpdate = (me: Me, p: ProjectRef, teamIds: string[]) =>
  isProjectMember(me, p, teamIds) || projectRight(me, p, 'update')

/** project_updates_update */
export const canEditUpdate = (me: Me, p: ProjectRef, authorId: string | null) =>
  (authorId === me.profileId && isCurrentShaper(me)) || projectRight(me, p, 'update')

/** can_trash 'project_updates' */
export const canTrashUpdate = (me: Me, p: ProjectRef, authorId: string | null) =>
  (authorId === me.profileId && isCurrentShaper(me)) || projectRight(me, p, 'delete')

/** Milestones and the team: project_right(update) */
export const canManagePlan = (me: Me, p: ProjectRef) => projectRight(me, p, 'update')

/** task_allowed() for a project task */
export function canTask(
  me: Me,
  p: ProjectRef,
  action: 'add' | 'update' | 'delete',
  task: { assignee_id: string | null; created_by?: string | null; committee_id?: string | null },
): boolean {
  if (!isCurrentShaper(me)) return false
  if (action !== 'add' && (task.assignee_id === me.profileId || task.created_by === me.profileId)) return true
  if (projectRight(me, p, action === 'add' ? 'update' : action)) return true
  return can(me, 'projects', action, task.committee_id ?? p.committee_id, task.assignee_id)
}

/** impact_insert, for a result on this project */
export const canAddImpact = (me: Me, p: ProjectRef, teamIds: string[]) =>
  can(me, 'impact', 'add', p.committee_id, null) ||
  (can(me, 'impact', 'add', null, me.profileId) && (isProjectMember(me, p, teamIds) || projectRight(me, p, 'update')))

/** impact_update */
export const canEditImpact = (me: Me, p: ProjectRef, createdBy: string | null) =>
  (createdBy === me.profileId && isCurrentShaper(me)) || can(me, 'impact', 'update', p.committee_id, null) || projectRight(me, p, 'update')

/** can_trash 'impact_measures' */
export const canTrashImpact = (me: Me, p: ProjectRef, createdBy: string | null) =>
  (createdBy === me.profileId && isCurrentShaper(me)) || can(me, 'impact', 'delete', p.committee_id, null) || projectRight(me, p, 'delete')
