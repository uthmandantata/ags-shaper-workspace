import type { PillTone } from '../../components/ui'
import { isAdmin, isCurrentShaper, isRecruiter, isSuperAdmin, type Me } from '../../lib/access'
import { supabase } from '../../lib/supabase'

// Types, labels and rights for the Recruitment page. The rights mirror the recruitment policies in
// 003_modules.sql and the guards in 012_recruitment.sql; the database is what actually enforces them.

export type Stage = 'applied' | 'reviewed' | 'interview' | 'offer' | 'joined' | 'not_eligible' | 'on_hold' | 'declined'
export type Recommendation = 'interview' | 'hold' | 'decline'

export type Question = { key: string; label: string }

export type Intake = {
  id: string
  name: string
  opens_on: string
  closes_on: string
  interviews_label: string | null
  reviewers_per_applicant: number
  max_age: number
  must_live_in_abuja: boolean
  form_questions: Question[]
}

export type Criterion = { id: string; intake_id: string; label: string; sort_order: number }

export type Applicant = {
  id: string
  intake_id: string
  number: number
  code: string
  focus_areas: string | null
  age: number | null
  lives_in_abuja: boolean
  is_eligible: boolean
  stage: Stage
  answers: Record<string, string>
  profile_id: string | null
  submitted_at: string
}

export type PersonLite = { id: string; full_name: string; photo_path: string | null }

export type Assignment = { applicant_id: string; reviewer_id: string; reviewer: PersonLite | null }

export type Review = {
  id: string
  applicant_id: string
  reviewer_id: string
  comment: string | null
  recommendation: Recommendation | null
  submitted_at: string | null
  scores: { criterion_id: string; score: number }[]
}

export type PoolMember = { intake_id: string; profile_id: string; profile: PersonLite | null }

export type Identity = {
  applicant_id: string
  full_name: string
  email: string
  phone: string | null
  city: string | null
  attachments: { name: string; path: string }[]
}

export const INTAKE_COLUMNS =
  'id, name, opens_on, closes_on, interviews_label, reviewers_per_applicant, max_age, must_live_in_abuja, form_questions'
export const APPLICANT_COLUMNS =
  'id, intake_id, number, code, focus_areas, age, lives_in_abuja, is_eligible, stage, answers, profile_id, submitted_at'
export const REVIEW_COLUMNS = 'id, applicant_id, reviewer_id, comment, recommendation, submitted_at, scores:applicant_review_scores(criterion_id, score)'
export const ASSIGNMENT_COLUMNS =
  'applicant_id, reviewer_id, reviewer:profiles!applicant_assignments_reviewer_id_fkey(id, full_name, photo_path)'

export const STAGES: Record<Stage, { label: string; tone: PillTone }> = {
  applied: { label: 'Applied', tone: 'grey' },
  reviewed: { label: 'Reviewed', tone: 'blue' },
  interview: { label: 'Interview', tone: 'green' },
  offer: { label: 'Offer', tone: 'green' },
  joined: { label: 'Joined', tone: 'green' },
  not_eligible: { label: 'Not eligible', tone: 'magenta' },
  on_hold: { label: 'On hold', tone: 'amber' },
  declined: { label: 'Declined', tone: 'magenta' },
}

export const RECOMMENDATIONS: Record<Recommendation, string> = {
  interview: 'Interview',
  hold: 'Hold',
  decline: 'Decline',
}

/** Reviewers see names and CVs from the interview stage (reviewer_sees_identity() in 003) */
export const IDENTITY_STAGES: Stage[] = ['interview', 'offer', 'joined']

// ---------------------------------------------------------------------
// Rights
// ---------------------------------------------------------------------

/** Applicants, reviews, the reviewer pool and stage moves: Recruitment and the Curator */
export { isRecruiter }

/** intakes_update / criteria policies: Recruitment, the Curator and super admins */
export const canEditIntake = (me: Me) => isRecruiter(me) || isSuperAdmin(me)

/** recruitment_counts(): admins and super admins see the numbers, not the applicants */
export const seesCounts = (me: Me) => isAdmin(me) || isRecruiter(me)

/** Assigned reviewers write their own review (reviews_insert in 003) */
export const canReview = (me: Me, assignments: Assignment[], applicantId: string) =>
  isCurrentShaper(me) && assignments.some((a) => a.applicant_id === applicantId && a.reviewer_id === me.profileId)

/** The moves 012 allows, as the buttons a recruiter sees for each stage */
export type Move = { to: Stage | 'admit'; label: string; primary?: boolean }
export function movesFrom(stage: Stage): Move[] {
  switch (stage) {
    case 'applied':
    case 'reviewed':
      return [{ to: 'interview', label: 'Move to interview', primary: true }, { to: 'on_hold', label: 'Hold' }, { to: 'declined', label: 'Decline' }]
    case 'interview':
      return [{ to: 'offer', label: 'Make an offer', primary: true }, { to: 'on_hold', label: 'Hold' }, { to: 'declined', label: 'Decline' }]
    case 'offer':
      return [{ to: 'admit', label: 'Mark as joined', primary: true }, { to: 'declined', label: 'Decline' }]
    case 'on_hold':
      return [{ to: 'interview', label: 'Move to interview', primary: true }, { to: 'declined', label: 'Decline' }]
    case 'declined':
      return [{ to: 'on_hold', label: 'Reopen (on hold)' }]
    case 'not_eligible':
      return [{ to: 'applied', label: 'Mark eligible' }]
    default:
      return []
  }
}

/** "Not eligible" by hand, from the stages 012 allows it */
export const canMarkIneligible = (stage: Stage) => stage === 'applied' || stage === 'reviewed' || stage === 'on_hold'

// ---------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------

/** The five cards: each counts everyone who got at least that far */
export function funnel(counts: Partial<Record<Stage, number>>) {
  const n = (...stages: Stage[]) => stages.reduce((s, st) => s + (counts[st] ?? 0), 0)
  const applied = n('applied', 'reviewed', 'interview', 'offer', 'joined', 'not_eligible', 'on_hold', 'declined')
  return [
    { label: 'Applied', value: applied },
    { label: 'Reviewed', value: n('reviewed', 'interview', 'offer', 'joined', 'on_hold', 'declined') },
    { label: 'Interview', value: n('interview', 'offer', 'joined') },
    { label: 'Offer', value: n('offer', 'joined') },
    { label: 'Joined', value: n('joined') },
  ].map((c) => ({ ...c, percent: applied ? (c.value / applied) * 100 : 0 }))
}

/** The mean of one review's scores */
export const reviewMean = (r: Review) => (r.scores.length ? r.scores.reduce((s, x) => s + x.score, 0) / r.scores.length : null)

/** The average over submitted reviews, to one decimal */
export function averageScore(reviews: Review[]): number | null {
  const means = reviews.filter((r) => r.submitted_at).map(reviewMean).filter((m): m is number => m !== null)
  return means.length ? Math.round((means.reduce((s, m) => s + m, 0) / means.length) * 10) / 10 : null
}

/** The eligibility pill: the age and Abuja check, or a recruiter's decision */
export function eligibility(a: Applicant, intake: Intake): { ok: boolean; text: string } {
  const ageOk = a.age !== null && a.age < intake.max_age
  const placeOk = !intake.must_live_in_abuja || a.lives_in_abuja
  if (a.is_eligible) {
    if (ageOk && placeOk) return { ok: true, text: `Eligible: under ${intake.max_age}${intake.must_live_in_abuja ? ', lives in Abuja' : ''}` }
    return { ok: true, text: 'Eligible: marked by Recruitment' }
  }
  const why = [!ageOk && a.age !== null ? `${a.age} on the closing date` : null, !placeOk ? 'lives outside Abuja' : null].filter(Boolean)
  return { ok: false, text: why.length ? `Not eligible: ${why.join(', ')}` : 'Not eligible: marked by Recruitment' }
}

/** A short key for a new form question ("Why do you want to join?" -> "why_do_you_want_to_join") */
export function questionKey(label: string, taken: string[]): string {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'question'
  let key = base
  for (let i = 2; taken.includes(key); i++) key = `${base}_${i}`
  return key
}

/** Application attachments are in the private "applications" bucket */
export async function openApplicationFile(path: string) {
  const win = window.open('', '_blank')
  const { data, error } = await supabase.storage.from('applications').createSignedUrl(path, 300)
  if (error || !data?.signedUrl) {
    win?.close()
    alert("That file couldn't be opened. It may have been removed, or you may not have access to it.")
    return
  }
  if (win) win.location.href = data.signedUrl
  else window.location.href = data.signedUrl
}

/**
 * The public application form's address: this app's own /apply page (src/pages/apply/Apply.tsx), unless
 * VITE_APPLY_URL in .env.local points somewhere else, for example the public website
 */
export const APPLY_URL: string =
  (import.meta.env.VITE_APPLY_URL as string | undefined)?.trim() || `${window.location.origin}/apply`

/** Unsuccessful applications, deleted for good by purge_unsuccessful_applications() (014_apply.sql) */
export const UNSUCCESSFUL: Stage[] = ['declined', 'not_eligible']

/**
 * Deletes an intake's unsuccessful applications for good: their files first (the database can't remove files from
 * storage), then the applications, names, reviews and scores. Includes ones already in the trash.
 */
export async function purgeUnsuccessful(intakeId: string): Promise<number> {
  const { data: apps, error } = await supabase
    .from('applicants')
    .select('id')
    .eq('intake_id', intakeId)
    .in('stage', UNSUCCESSFUL)
    .is('profile_id', null)
  if (error) throw error
  const ids = (apps ?? []).map((a) => a.id as string)
  if (ids.length) {
    const { data: ident, error: idError } = await supabase.from('applicant_identities').select('attachments').in('applicant_id', ids)
    if (idError) throw idError
    const paths = (ident ?? []).flatMap((i) => ((i.attachments ?? []) as { path: string }[]).map((f) => f.path))
    for (let i = 0; i < paths.length; i += 100) {
      const { error: rmError } = await supabase.storage.from('applications').remove(paths.slice(i, i + 100))
      if (rmError) throw rmError
    }
  }
  const { data, error: purgeError } = await supabase.rpc('purge_unsuccessful_applications', { p_intake: intakeId })
  if (purgeError) throw purgeError
  return data as number
}
