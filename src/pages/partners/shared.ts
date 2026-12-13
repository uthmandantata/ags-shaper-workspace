import type { PillTone } from '../../components/ui'
import { can, isCurrentShaper, type Me } from '../../lib/access'
import { areaLabel, type FocusArea } from '../../lib/projects'

// Types, labels and rights for the Partners page (design/Partners.dc.html).
// The rights mirror the partners and partner_interactions policies in 003_modules.sql and the owner guard in
// 011_partners.sql. They only decide which buttons show; the database enforces them.

export type PartnerStage = 'prospect' | 'in_talks' | 'committed' | 'active' | 'past'
export type InteractionKind = 'meeting' | 'event' | 'letter' | 'call' | 'email' | 'other'

export type Partner = {
  id: string
  name: string
  kind: 'partner' | 'sponsor'
  stage: PartnerStage
  focus_area: FocusArea | null
  project_id: string | null
  linked_to_label: string | null
  owner_id: string | null
  main_contact_name: string | null
  main_contact_title: string | null
  main_contact_email: string | null
  main_contact_phone: string | null
  agreement_file_id: string | null
  agreement_label: string | null
  next_step: string | null
  next_step_due: string | null
  owner: { id: string; full_name: string; photo_path: string | null } | null
  project: { id: string; title: string } | null
  agreement: { id: string; title: string; file_path: string } | null
}

export const PARTNER_COLUMNS =
  'id, name, kind, stage, focus_area, project_id, linked_to_label, owner_id, main_contact_name, main_contact_title, ' +
  'main_contact_email, main_contact_phone, agreement_file_id, agreement_label, next_step, next_step_due, ' +
  'owner:profiles!partners_owner_id_fkey(id, full_name, photo_path), project:projects(id, title), ' +
  'agreement:knowledge_files(id, title, file_path)'

export type Interaction = {
  id: string
  partner_id: string
  happened_on: string
  kind: InteractionKind
  summary: string
  logged_by: string | null
  logger: { full_name: string } | null
}

export const INTERACTION_COLUMNS =
  'id, partner_id, happened_on, kind, summary, logged_by, logger:profiles!partner_interactions_logged_by_fkey(full_name)'

/** The stage cards and pills, in the design's order */
export const STAGES: { id: PartnerStage; label: string; tone: PillTone }[] = [
  { id: 'prospect', label: 'Prospect', tone: 'grey' },
  { id: 'in_talks', label: 'In talks', tone: 'amber' },
  { id: 'committed', label: 'Committed', tone: 'blue' },
  { id: 'active', label: 'Active', tone: 'green' },
  { id: 'past', label: 'Past', tone: 'grey' },
]
export const stageOf = (id: PartnerStage) => STAGES.find((s) => s.id === id) ?? STAGES[0]

export const INTERACTION_KINDS: { id: InteractionKind; label: string }[] = [
  { id: 'meeting', label: 'Meeting' },
  { id: 'call', label: 'Call' },
  { id: 'email', label: 'Email' },
  { id: 'letter', label: 'Letter' },
  { id: 'event', label: 'Event' },
  { id: 'other', label: 'Other' },
]
export const kindLabel = (k: InteractionKind) => INTERACTION_KINDS.find((x) => x.id === k)?.label ?? k

/** "Linked to": the project, or a free label such as "Dialogue Series", or the focus area */
export function linkedTo(p: Partner): string {
  return p.project?.title ?? p.linked_to_label ?? (p.focus_area ? areaLabel(p.focus_area) : '—')
}

/** A follow-up whose date has passed (past partners have no follow-ups to chase) */
export const isOverdue = (p: Pick<Partner, 'next_step_due' | 'stage'>, today: string) =>
  !!p.next_step_due && p.next_step_due < today && p.stage !== 'past'

const isOwner = (me: Me, p: Pick<Partner, 'owner_id'>) => isCurrentShaper(me) && !!p.owner_id && p.owner_id === me.profileId

/** partners_insert: "Manage" or "Full" on partners (admins, super admins, Grants & Partnerships, Legal) */
export const canAddPartner = (me: Me) => can(me, 'partners', 'add')

/** partners_update, without the owner's follow-up-only right (011) */
export const canEditPartner = (me: Me) => can(me, 'partners', 'update') || can(me, 'partners', 'delete')

/** can_trash() for partners */
export const canDeletePartner = (me: Me) => can(me, 'partners', 'delete')

/** interactions_insert: add rights on partners, or the relationship owner */
export const canLogContact = (me: Me, p: Pick<Partner, 'owner_id'>) => canAddPartner(me) || isOwner(me, p)

/** The owner may change the next step and its due date (011_partners.sql) */
export const canSetFollowUp = (me: Me, p: Pick<Partner, 'owner_id'>) => canEditPartner(me) || isOwner(me, p)

/** ...and the stage (013_partner_owner_stage.sql). Editors change it in the Edit form. */
export const canChangeStageOnly = (me: Me, p: Pick<Partner, 'owner_id'>) => !canEditPartner(me) && isOwner(me, p)

/** can_trash() for partner_interactions: whoever logged it, or delete rights on partners */
export const canRemoveEntry = (me: Me, i: Pick<Interaction, 'logged_by'>) =>
  (isCurrentShaper(me) && !!i.logged_by && i.logged_by === me.profileId) || canDeletePartner(me)

/** Sees every partner, rather than only the ones they own */
export const seesAllPartners = (me: Me) => can(me, 'partners', 'view')
