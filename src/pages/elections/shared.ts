import { HUB_TIME_ZONE } from '../../lib/dates'
import { supabase } from '../../lib/supabase'

// Types, loaders and date helpers shared by the Elections pages (design/Elections.dc.html, design/Candidate.dc.html).
// The database decides who sees and changes what (004_elections.sql and 017_elections.sql): the Chair runs the
// election, the observer checks it, and everyone else (super admins included) gets the Shaper view.

export type ElectionStatus = 'draft' | 'nominations' | 'campaign' | 'voting' | 'closed' | 'certified'

export type Election = {
  id: string
  title: string
  year: number
  status: ElectionStatus
  nominations_open_at: string | null
  nominations_close_at: string | null
  campaign_open_at: string | null
  campaign_close_at: string | null
  voting_open_at: string | null
  voting_close_at: string | null
  closed_early_at: string | null
  chair_id: string
  observer_id: string | null
  observer_label: string | null
  eligibility_frozen_at: string | null
  pages_published_at: string | null
  rules: string[]
  /** A run-off (018): the election and the tied position it settles */
  runoff_of: string | null
  runoff_position_id: string | null
  created_at: string
  chair: { full_name: string } | null
  observer: { full_name: string } | null
}

export const ELECTION_COLUMNS =
  'id, title, year, status, nominations_open_at, nominations_close_at, campaign_open_at, campaign_close_at, voting_open_at, ' +
  'voting_close_at, closed_early_at, chair_id, observer_id, observer_label, eligibility_frozen_at, pages_published_at, rules, ' +
  'runoff_of, runoff_position_id, created_at, chair:profiles!elections_chair_id_fkey(full_name), observer:profiles!elections_observer_id_fkey(full_name)'

export type Position = { id: string; election_id: string; title: string; sort_order: number }

export type PageStatus = 'draft' | 'submitted' | 'changes_requested' | 'approved' | 'withdrawn'
export type NominationStatus = 'pending' | 'approved' | 'rejected'

export type TrackItem = { title: string; change: string }
export type Priority = { title: string; how: string }

export type Candidate = {
  id: string
  election_id: string
  position_id: string
  profile_id: string
  full_name: string
  hub_role: string | null
  shaper_since: number | null
  sort_order: number
  photo_path: string | null
  pitch: string | null
  why_running: string | null
  track_record: TrackItem[]
  priorities: Priority[]
  video_url: string | null
  video_seconds: number | null
  status: PageStatus
  chair_note: string | null
  approved_at: string | null
  nomination_status: NominationStatus
  nomination_note: string | null
  nomination_decided_at: string | null
  created_at: string
}

export const CANDIDATE_COLUMNS =
  'id, election_id, position_id, profile_id, full_name, hub_role, shaper_since, sort_order, photo_path, pitch, why_running, ' +
  'track_record, priorities, video_url, video_seconds, status, chair_note, approved_at, nomination_status, nomination_note, ' +
  'nomination_decided_at, created_at'

export type Question = {
  id: string
  candidate_id: string
  question: string
  answer: string | null
  answered_at: string | null
  is_hidden: boolean
  created_at: string
}

/** Where the election really is: election_phase() in 004. Voting opens and closes by the clock. */
export function phaseOf(e: Election, now = Date.now()): ElectionStatus {
  if (e.status === 'certified') return 'certified'
  const t = (v: string | null) => (v ? Date.parse(v) : Infinity)
  if (['campaign', 'voting', 'closed'].includes(e.status) && (e.closed_early_at || now >= t(e.voting_close_at))) return 'closed'
  if (['campaign', 'voting'].includes(e.status) && now >= t(e.voting_open_at)) return 'voting'
  return e.status
}

/** Inside the nominations window, when Shapers can nominate themselves (guard_candidate() in 017) */
export function nominationsOpen(e: Election, now = Date.now()): boolean {
  return (
    e.status === 'nominations' &&
    !!e.nominations_open_at &&
    !!e.nominations_close_at &&
    now >= Date.parse(e.nominations_open_at) &&
    now < Date.parse(e.nominations_close_at)
  )
}

/** A candidacy still in the race: not withdrawn, nomination not rejected */
export const isActive = (c: Candidate) => c.status !== 'withdrawn' && c.nomination_status !== 'rejected'

/** Same count as word_count() in 004 */
export function wordCount(text: string | null | undefined): number {
  const t = (text ?? '').trim()
  return t ? t.split(/\s+/).length : 0
}

export async function loadPositions(electionId: string): Promise<Position[]> {
  const { data, error } = await supabase
    .from('election_positions')
    .select('id, election_id, title, sort_order')
    .eq('election_id', electionId)
    .order('sort_order')
    .order('title')
  if (error) throw error
  return (data ?? []) as Position[]
}

// ---------------------------------------------------------------------------------------------------------------
// Dates, always in Abuja time
// ---------------------------------------------------------------------------------------------------------------
const fmt = (iso: string, opts: Intl.DateTimeFormatOptions, locale = 'en-GB') =>
  new Intl.DateTimeFormat(locale, { timeZone: HUB_TIME_ZONE, ...opts }).format(new Date(iso))

/** 9 AM, 6:30 PM */
export function clock(iso: string): string {
  return fmt(iso, { hour: 'numeric', minute: '2-digit', hour12: true }, 'en-US').replace(':00', '')
}

/** 30 April */
export const dayMonthOf = (iso: string) => fmt(iso, { day: 'numeric', month: 'long' })

/** 30 April, 6 PM */
export const dayAndTime = (iso: string) => `${dayMonthOf(iso)}, ${clock(iso)}`

/** "1 to 14 April", or "28 March to 4 April" */
export function dayRange(from: string | null, to: string | null): string {
  if (!from || !to) return 'Dates not set'
  const sameMonth = fmt(from, { month: 'long', year: 'numeric' }) === fmt(to, { month: 'long', year: 'numeric' })
  return sameMonth ? `${fmt(from, { day: 'numeric' })} to ${dayMonthOf(to)}` : `${dayMonthOf(from)} to ${dayMonthOf(to)}`
}

/** "30 April, 9 AM to 6 PM" (same day), or both dates in full */
export function timeRange(from: string | null, to: string | null): string {
  if (!from || !to) return 'Dates not set'
  return dayMonthOf(from) === dayMonthOf(to) ? `${dayMonthOf(from)}, ${clock(from)} to ${clock(to)}` : `${dayAndTime(from)} to ${dayAndTime(to)}`
}

/** A timestamp as the value of an <input type="datetime-local">, in Abuja time */
export function toInput(iso: string | null): string {
  if (!iso) return ''
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: HUB_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  )
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

/** The input's value back to a timestamp. Abuja is UTC+1 all year (no daylight saving). */
export function fromInput(value: string): string | null {
  return value ? new Date(`${value}:00+01:00`).toISOString() : null
}

/** "2 h 14 min", "45 min", "1 day 3 h": the time left until a timestamp, never below 0 */
export function timeLeft(iso: string | null, now = Date.now()): string {
  if (!iso) return ''
  const minutes = Math.max(0, Math.ceil((Date.parse(iso) - now) / 60_000))
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  if (days) return `${days} ${days === 1 ? 'day' : 'days'}${hours ? ` ${hours} h` : ''}`
  if (hours) return `${hours} h${mins ? ` ${mins} min` : ''}`
  return `${mins} min`
}

/** Whole days from now until a timestamp, never below 0 */
export function daysUntil(iso: string | null, now = Date.now()): number {
  if (!iso) return 0
  return Math.max(0, Math.ceil((Date.parse(iso) - now) / 86_400_000))
}

// ---------------------------------------------------------------------------------------------------------------
// Voting and results (004 and 018)
// ---------------------------------------------------------------------------------------------------------------
/** On the ballot and in the results: approved pages of accepted nominations */
export const onBallot = (c: Candidate) => c.status === 'approved' && c.nomination_status === 'approved'

/** Candidates the signed-in person can see on the ballot, in ballot order (A, B, C) */
export async function loadBallotCandidates(electionId: string): Promise<Candidate[]> {
  const { data, error } = await supabase
    .from('election_candidates')
    .select(CANDIDATE_COLUMNS)
    .eq('election_id', electionId)
    .eq('status', 'approved')
    .order('sort_order')
    .order('full_name')
  if (error) throw error
  return ((data ?? []) as unknown as Candidate[]).filter(onBallot)
}

export type Turnout = { voted: number; eligible: number }

/** "24 of 35 Shapers have voted": election_turnout() in 004, for everyone who can see the election */
export async function loadTurnout(electionId: string): Promise<Turnout | null> {
  const { data, error } = await supabase.rpc('election_turnout', { p_election: electionId })
  if (error) throw error
  const t = (data as Turnout[] | null)?.[0]
  return t ? { voted: Number(t.voted), eligible: Number(t.eligible) } : null
}

/** election_outcomes() in 018: one row per position once voting has closed */
export type Outcome = {
  position_id: string
  outcome: 'elected' | 'tied' | 'unopposed' | 'no_candidates'
  candidate_ids: string[]
  votes: number
  blanks: number
}

/** election_results() in 004: one row per candidate, plus one per position (no candidate) for the blanks */
export type ResultRow = {
  position_id: string
  position_title: string
  position_order: number
  candidate_id: string | null
  candidate_name: string | null
  votes: number
}

/** Letters on the ballot: A, B, C... */
export const ballotLetter = (i: number) => String.fromCharCode(65 + (i % 26))

/** Has the signed-in person voted? have_i_voted() in 004. Says nothing about their choices. */
export async function haveIVoted(electionId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('have_i_voted', { p_election: electionId })
  if (error) throw error
  return data === true
}

/** Is the signed-in person on the frozen eligibility list? (eligible_select in 004: your own row) */
export async function onEligibilityList(electionId: string, profileId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('election_eligible_voters')
    .select('profile_id')
    .eq('election_id', electionId)
    .eq('profile_id', profileId)
  if (error) throw error
  return (data ?? []).length > 0
}

// ---------------------------------------------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------------------------------------------
export const PHASE_LABEL: Record<ElectionStatus, string> = {
  draft: 'Setting up',
  nominations: 'Nominations',
  campaign: 'Campaign',
  voting: 'Voting open',
  closed: 'Voting closed',
  certified: 'Certified',
}

export const PAGE_LABEL: Record<PageStatus, { label: string; tone: 'green' | 'magenta' | 'blue' | 'amber' | 'grey' }> = {
  draft: { label: 'Page in draft', tone: 'grey' },
  submitted: { label: 'Page waiting for approval', tone: 'amber' },
  changes_requested: { label: 'Changes asked for', tone: 'magenta' },
  approved: { label: 'Page approved', tone: 'green' },
  withdrawn: { label: 'Withdrawn', tone: 'grey' },
}

export const NOMINATION_LABEL: Record<NominationStatus, { label: string; tone: 'green' | 'magenta' | 'amber' }> = {
  pending: { label: 'Nomination waiting', tone: 'amber' },
  approved: { label: 'Nomination accepted', tone: 'green' },
  rejected: { label: 'Nomination not accepted', tone: 'magenta' },
}

/** Download a list as a CSV file, with cells quoted and formulas neutralised */
export function downloadCsv(filename: string, header: string[], rows: string[][]) {
  const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`
  const csv = [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
