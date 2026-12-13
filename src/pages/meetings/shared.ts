// Meeting types and the standard agendas ("every meeting gets the same template", design/Meetings.dc.html).

export type MeetingKind = 'general' | 'leads_sync' | 'committee' | 'debrief' | 'other'

export type Meeting = {
  id: string
  title: string
  kind: MeetingKind
  held_on: string
  starts_at: string | null
  venue: string | null
  city: string | null
  committee_id: string | null
  notes_by: string | null
  members_total: number | null
  quorum_met: boolean | null
  notes: string | null
  created_by: string | null
}

export const MEETING_COLUMNS =
  'id, title, kind, held_on, starts_at, venue, city, committee_id, notes_by, members_total, quorum_met, notes, created_by'

export type AgendaItem = { id: string; meeting_id: string; title: string; sort_order: number }
export type Decision = { id: string; number: number; meeting_id: string | null; decided_on: string; body: string }
export type ActionItem = {
  id: string
  title: string
  assignee_id: string | null
  due_on: string | null
  status: 'open' | 'done'
  meeting_id: string
  committee_id: string | null
  created_by: string | null
}

/** The standard agenda for each kind of meeting. New meetings start from these; edit them freely. */
export const TEMPLATES: { kind: MeetingKind; label: string; title: string; agenda: string[] }[] = [
  {
    kind: 'general',
    label: 'General Meeting',
    title: 'General Meeting',
    agenda: [
      'Welcome and apologies',
      'Actions from the last meeting',
      'Project updates, 2 minutes each',
      'Committee reports',
      'Decisions needed',
      'Any other business',
    ],
  },
  {
    kind: 'leads_sync',
    label: 'Committee leads sync',
    title: 'Committee leads sync',
    agenda: ['Actions from the last sync', 'Committee updates', 'Blockers and help needed', 'Coming up this month', 'Any other business'],
  },
  {
    kind: 'committee',
    label: 'Committee meeting',
    title: 'Committee meeting',
    agenda: ['Actions from the last meeting', 'Updates', 'Plans for the next month', 'Any other business'],
  },
  {
    kind: 'debrief',
    label: 'Project or event debrief',
    title: 'Debrief',
    agenda: ['What happened: numbers and results', 'What went well', 'What to change next time', 'Follow-ups and thank-yous'],
  },
  {
    kind: 'other',
    label: 'Other meeting',
    title: '',
    agenda: ['Purpose of the meeting', 'Discussion', 'Decisions and actions'],
  },
]

export const kindLabel = (kind: MeetingKind) => TEMPLATES.find((t) => t.kind === kind)?.label ?? 'Meeting'
