import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { useMe } from '../../auth/AuthProvider'
import AttendanceModal from '../../components/AttendanceModal'
import { Avatar, Button, Card, ErrorNote, Modal, Pill, Spinner, friendlyError, inputClass } from '../../components/ui'
import { can, canAddSome, isCurrentShaper, type Me } from '../../lib/access'
import { longDate, dayMonthYear, shortDayMonth, todayIso } from '../../lib/dates'
import { usePhotoUrls } from '../../lib/photos'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import { ConfirmTrash, LinkButton, loadCommittees, loadPeople, selectClass } from '../projects/shared'
import MeetingForm from './MeetingForm'
import { MEETING_COLUMNS, TEMPLATES, type ActionItem, type AgendaItem, type Decision, type Meeting, type MeetingKind } from './shared'

// design/Meetings.dc.html
// The database decides who reads and changes what (meetings, meeting_agenda_items, meeting_decisions,
// meeting_attendance and tasks policies in 003_modules.sql). Current Shapers read every meeting;
// Secretariat and admins run them; leads run their committee's; whoever takes the notes can update them;
// the owner of an action item can tick it off.

async function loadMeetings() {
  const [meetings, agenda, decisions, actions, attendance, people, committees] = await Promise.all([
    supabase.from('meetings').select(MEETING_COLUMNS).is('deleted_at', null).order('held_on', { ascending: false }).order('created_at', { ascending: false }),
    supabase.from('meeting_agenda_items').select('id, meeting_id, title, sort_order').order('sort_order'),
    supabase.from('meeting_decisions').select('id, number, meeting_id, decided_on, body').is('deleted_at', null).order('number', { ascending: false }),
    supabase
      .from('tasks')
      .select('id, title, assignee_id, due_on, status, meeting_id, committee_id, created_by')
      .not('meeting_id', 'is', null)
      .is('deleted_at', null)
      .order('due_on', { ascending: true, nullsFirst: false })
      .order('created_at'),
    supabase.from('meeting_attendance').select('meeting_id, profile_id'),
    loadPeople(),
    loadCommittees(),
  ])
  return {
    meetings: must(meetings) as Meeting[],
    agenda: must(agenda) as AgendaItem[],
    decisions: must(decisions) as Decision[],
    actions: must(actions) as ActionItem[],
    attendance: must(attendance) as { meeting_id: string; profile_id: string }[],
    people,
    committees,
  }
}

type MeetingsData = Awaited<ReturnType<typeof loadMeetings>>

/** Rights on a meeting, as in meeting_right() */
function meetingRights(me: Me, m: Meeting) {
  const edit = can(me, 'meetings', 'update', m.committee_id, m.created_by) || (m.notes_by === me.profileId && isCurrentShaper(me))
  const del = can(me, 'meetings', 'delete', m.committee_id, m.created_by)
  return { edit, del }
}

function actionSummary(actions: ActionItem[], today: string): { text: string; overdue: boolean } {
  if (!actions.length) return { text: 'No actions', overdue: false }
  const open = actions.filter((a) => a.status === 'open')
  const late = open.filter((a) => a.due_on && a.due_on < today).length
  if (late) return { text: `${late} overdue ${late === 1 ? 'action' : 'actions'}`, overdue: true }
  if (open.length) return { text: `${open.length} open ${open.length === 1 ? 'action' : 'actions'}`, overdue: false }
  return { text: 'All actions done', overdue: false }
}

export default function Meetings() {
  const me = useMe()
  const { data, error, loading, reload } = useAsync(loadMeetings, [])
  const [params, setParams] = useSearchParams()
  const [form, setForm] = useState<{ meeting: Meeting | null; kind?: MeetingKind } | null>(null)
  const [templates, setTemplates] = useState(false)
  const notesRef = useRef<HTMLDivElement>(null)
  const today = todayIso()

  const picked = params.get('meeting')
  const selected = data ? (data.meetings.find((m) => m.id === picked) ?? data.meetings[0] ?? null) : null
  const canAdd = canAddSome(me, 'meetings')

  function pick(id: string) {
    setParams({ meeting: id }, { replace: true })
    notesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-[720px] flex-col gap-1.5">
          <span className="text-[15px] text-muted">Meetings</span>
          <h1 className="text-[40px] leading-none sm:text-5xl">Notes, decisions and actions</h1>
          <p className="mt-1 text-[17px] leading-normal text-[#3C4C75]">
            Every meeting gets the same template. Action items have an owner and a due date, and overdue ones show up on the home page.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" onClick={() => setTemplates(true)}>
            Templates
          </Button>
          {canAdd ? <Button onClick={() => setForm({ meeting: null })}>New meeting</Button> : null}
        </div>
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {!data && loading ? <Spinner /> : null}

      {data ? (
        <>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-4">
            <Card className="h-fit">
              <h2 className="text-[26px]">Meetings</h2>
              {data.meetings.length ? (
                <nav aria-label="Meetings" className="flex flex-col gap-1.5">
                  {data.meetings.map((m) => {
                    const active = m.id === selected?.id
                    const s = actionSummary(data.actions.filter((a) => a.meeting_id === m.id), today)
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => pick(m.id)}
                        aria-current={active ? 'true' : undefined}
                        className={`flex cursor-pointer flex-col gap-0.5 rounded-[14px] p-3 text-left ${active ? 'bg-navy text-white' : 'bg-[#F6F8FB] text-navy hover:bg-page'}`}
                      >
                        <span className={`text-[13px] ${active ? 'text-[#C9D6EE]' : 'text-muted'}`}>{dayMonthYear(m.held_on)}</span>
                        <span className="text-base font-bold">{m.title}</span>
                        <span className={`text-[13px] ${s.overdue ? (active ? 'text-[#F5B8CF]' : 'font-semibold text-[#A30D4C]') : active ? 'text-[#C9D6EE]' : 'text-muted'}`}>
                          {s.text}
                        </span>
                      </button>
                    )
                  })}
                </nav>
              ) : (
                <p className="text-[15px] text-muted">No meetings yet.</p>
              )}
              {canAdd ? (
                <Button variant="secondary" onClick={() => setForm({ meeting: null })}>
                  New meeting
                </Button>
              ) : null}
            </Card>
            <div ref={notesRef} className="min-w-0 scroll-mt-6 xl:col-span-3">
              {selected ? (
                <MeetingNotes
                  key={selected.id}
                  meeting={selected}
                  data={data}
                  today={today}
                  onEdit={() => setForm({ meeting: selected })}
                  onChanged={() => void reload()}
                />
              ) : (
                <Card>
                  <h2 className="text-[28px] leading-tight">No meeting notes yet</h2>
                  <p className="text-[15px] leading-normal text-[#3C4C75]">Add a meeting to start its notes from the standard template.</p>
                </Card>
              )}
            </div>
          </div>
          <DecisionsRegister data={data} onOpen={pick} />
        </>
      ) : null}

      <Modal title="Meeting templates" open={templates} onClose={() => setTemplates(false)}>
        <p className="text-[15px] leading-normal text-[#3C4C75]">Every new meeting starts from one of these agendas. You can change the agenda for each meeting.</p>
        <div className="flex flex-col gap-4">
          {TEMPLATES.map((t) => (
            <div key={t.kind} className="flex flex-col gap-2 border-t border-[#E1E7EF] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xl">{t.label}</h3>
                {canAdd ? (
                  <LinkButton
                    onClick={() => {
                      setTemplates(false)
                      setForm({ meeting: null, kind: t.kind })
                    }}
                  >
                    Use this template
                  </LinkButton>
                ) : null}
              </div>
              <ol className="list-decimal pl-5 text-[15px] leading-normal text-[#2B3B66]">
                {t.agenda.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </Modal>

      {form && data ? (
        <MeetingForm
          meeting={form.meeting}
          kind={form.kind}
          agenda={form.meeting ? data.agenda.filter((a) => a.meeting_id === form.meeting!.id).map((a) => a.title) : []}
          people={data.people}
          committees={data.committees}
          onClose={() => setForm(null)}
          onSaved={(id) => {
            setParams({ meeting: id }, { replace: true })
            void reload()
          }}
        />
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------
// One meeting's notes
// ---------------------------------------------------------------------

const STATUS = {
  overdue: { label: 'Overdue', tone: 'magenta' },
  open: { label: 'Open', tone: 'amber' },
  done: { label: 'Done', tone: 'green' },
} as const

function MeetingNotes({
  meeting,
  data,
  today,
  onEdit,
  onChanged,
}: {
  meeting: Meeting
  data: MeetingsData
  today: string
  onEdit: () => void
  onChanged: () => void
}) {
  const me = useMe()
  const rights = meetingRights(me, meeting)
  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [trashDecision, setTrashDecision] = useState<string | null>(null)
  const [trashAction, setTrashAction] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)

  const people = useMemo(() => new Map(data.people.map((p) => [p.id, p])), [data.people])
  const agenda = data.agenda.filter((a) => a.meeting_id === meeting.id)
  const decisions = data.decisions.filter((d) => d.meeting_id === meeting.id).sort((a, b) => a.number - b.number)
  const actions = data.actions.filter((a) => a.meeting_id === meeting.id)
  const present = useMemo(
    () => new Set(data.attendance.filter((a) => a.meeting_id === meeting.id).map((a) => a.profile_id)),
    [data.attendance, meeting.id],
  )
  const total = meeting.members_total ?? data.people.length
  const photos = usePhotoUrls(actions.map((a) => (a.assignee_id ? people.get(a.assignee_id)?.photo_path : null)))
  const notesBy = meeting.notes_by ? people.get(meeting.notes_by)?.full_name : null
  const canDeleteDecision = rights.del || can(me, 'meetings', 'delete')

  const when = [
    longDate(new Date(`${meeting.held_on}T12:00:00+01:00`)),
    [meeting.venue, meeting.city].filter(Boolean).join(', '),
    notesBy ? `Notes by ${notesBy}` : '',
  ].filter(Boolean)

  async function setStatus(a: ActionItem, status: 'open' | 'done') {
    setActionError(null)
    const { error } = await supabase.from('tasks').update({ status }).eq('id', a.id)
    if (error) setActionError(friendlyError(error))
    onChanged()
  }

  async function shareNotes() {
    const name = (id: string | null) => (id ? (people.get(id)?.full_name ?? 'Unknown') : 'No owner')
    const lines = [meeting.title, when.join(' · '), '']
    if (present.size) lines.push(`Present: ${present.size} of ${total}${meeting.quorum_met === null ? '' : meeting.quorum_met ? ' (quorum met)' : ' (quorum not met)'}`, '')
    if (agenda.length) lines.push('AGENDA', ...agenda.map((a, i) => `${i + 1}. ${a.title}`), '')
    if (decisions.length) lines.push('DECISIONS', ...decisions.map((d) => `D${d.number}: ${d.body}`), '')
    if (actions.length) {
      lines.push('ACTION ITEMS', ...actions.map((a) => `- ${a.title}: ${name(a.assignee_id)}${a.due_on ? `, due ${shortDayMonth(a.due_on)}` : ''}${a.status === 'done' ? ' (done)' : ''}`), '')
    }
    if (meeting.notes) lines.push('NOTES', meeting.notes, '')
    const text = lines.join('\n').trim()
    try {
      await navigator.clipboard.writeText(text)
      setNotice('Notes copied. Paste them into an email or the hub group chat.')
    } catch {
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `${meeting.title} ${meeting.held_on}.txt`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setNotice('Notes downloaded as a text file.')
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-sm text-muted">{when.join(' · ')}</span>
          <h2 className="text-[32px] leading-tight">{meeting.title}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {rights.del ? (
            <LinkButton danger onClick={() => setDeleting(true)} label={`Delete ${meeting.title}`}>
              Delete
            </LinkButton>
          ) : null}
          <Button variant="secondary" onClick={() => void shareNotes()}>
            Share notes
          </Button>
          {rights.edit ? <Button onClick={onEdit}>Edit</Button> : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{present.size ? `Present: ${present.size} of ${total}` : 'Attendance not recorded'}</span>
        {meeting.quorum_met === true ? <Pill tone="green">Quorum met</Pill> : null}
        {meeting.quorum_met === false ? <Pill tone="magenta">Quorum not met</Pill> : null}
        {rights.edit ? <LinkButton onClick={() => setRecording(true)}>{present.size ? 'Edit attendance' : 'Record attendance'}</LinkButton> : null}
      </div>

      {notice ? <p role="status" className="rounded-2xl border border-line bg-page px-4 py-3 text-[15px]">{notice}</p> : null}
      {actionError ? <ErrorNote>{actionError}</ErrorNote> : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-2">
          <h3 className="text-xl">Agenda</h3>
          {agenda.length ? (
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[15px] leading-normal text-[#2B3B66]">
              {agenda.map((a) => (
                <li key={a.id}>{a.title}</li>
              ))}
            </ol>
          ) : (
            <p className="text-[15px] text-muted">No agenda written.</p>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-xl">Decisions</h3>
          {decisions.map((d) => (
            <div key={d.id} className="flex items-start gap-2.5 text-[15px] leading-normal text-[#2B3B66]">
              <span className="mt-0.5 flex-none rounded-md bg-navy px-[7px] py-0.5 text-xs font-bold text-white">D{d.number}</span>
              <span className="flex-1">{d.body}</span>
              {canDeleteDecision ? (
                <LinkButton danger onClick={() => setTrashDecision(d.id)} label={`Delete decision D${d.number}`}>
                  Delete
                </LinkButton>
              ) : null}
            </div>
          ))}
          {!decisions.length && !rights.edit ? <p className="text-[15px] text-muted">No decisions recorded.</p> : null}
          {rights.edit ? <AddDecision meeting={meeting} onAdded={onChanged} /> : null}
        </div>
      </div>

      {meeting.notes ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-xl">Notes</h3>
          <p className="whitespace-pre-line text-[15px] leading-normal text-[#2B3B66]">{meeting.notes}</p>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <h3 className="text-xl">Action items</h3>
        {actions.length ? (
          <div className="overflow-x-auto">
            <table className="data-table min-w-[620px]">
              <thead>
                <tr>
                  <th scope="col" className="w-[40%]">Action</th>
                  <th scope="col" className="w-[28%]">Owner</th>
                  <th scope="col" className="w-[12%]">Due</th>
                  <th scope="col" className="w-[20%]">Status</th>
                </tr>
              </thead>
              <tbody>
                {actions.map((a) => {
                  const owner = a.assignee_id ? people.get(a.assignee_id) : null
                  const state = a.status === 'done' ? 'done' : a.due_on && a.due_on < today ? 'overdue' : 'open'
                  const mine = isCurrentShaper(me) && (a.assignee_id === me.profileId || a.created_by === me.profileId)
                  const canTick = mine || rights.edit
                  return (
                    <tr key={a.id}>
                      <th scope="row" className="text-left font-semibold">
                        {a.title}
                      </th>
                      <td>
                        {owner ? (
                          <span className="flex items-center gap-2">
                            <Avatar name={owner.full_name} url={owner.photo_path ? photos[owner.photo_path] : null} size={28} />
                            <span>{owner.full_name}</span>
                          </span>
                        ) : (
                          <span className="text-muted">No owner</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap">{a.due_on ? shortDayMonth(a.due_on) : '—'}</td>
                      <td>
                        <span className="flex flex-wrap items-center gap-x-2.5">
                          <Pill tone={STATUS[state].tone}>{STATUS[state].label}</Pill>
                          {canTick ? (
                            <LinkButton
                              onClick={() => void setStatus(a, a.status === 'done' ? 'open' : 'done')}
                              label={a.status === 'done' ? `Reopen: ${a.title}` : `Mark done: ${a.title}`}
                            >
                              {a.status === 'done' ? 'Reopen' : 'Mark done'}
                            </LinkButton>
                          ) : null}
                          {mine || rights.del ? (
                            <LinkButton danger onClick={() => setTrashAction(a.id)} label={`Delete: ${a.title}`}>
                              Delete
                            </LinkButton>
                          ) : null}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[15px] text-muted">No action items.</p>
        )}
        {rights.edit ? <AddAction meeting={meeting} people={data.people} onAdded={onChanged} /> : null}
      </div>

      <ConfirmTrash open={deleting} what="this meeting" table="meetings" id={meeting.id} onClose={() => setDeleting(false)} onDone={onChanged} />
      <ConfirmTrash open={!!trashDecision} what="this decision" table="meeting_decisions" id={trashDecision} onClose={() => setTrashDecision(null)} onDone={onChanged} />
      <ConfirmTrash open={!!trashAction} what="this action item" table="tasks" id={trashAction} onClose={() => setTrashAction(null)} onDone={onChanged} />
      {recording ? (
        <AttendanceModal
          title="Who was present"
          intro={`${meeting.title}, ${dayMonthYear(meeting.held_on)}. Tick everyone who was there.`}
          people={data.people}
          present={present}
          onClose={() => setRecording(false)}
          onSave={async (added, removed) => {
            if (added.length) {
              const { error } = await supabase.from('meeting_attendance').insert(added.map((profile_id) => ({ meeting_id: meeting.id, profile_id })))
              if (error) throw error
            }
            if (removed.length) {
              const { error } = await supabase.from('meeting_attendance').delete().eq('meeting_id', meeting.id).in('profile_id', removed)
              if (error) throw error
            }
            // Keep "of 35" as it was on the day, for meetings that didn't record it
            if (meeting.members_total === null) {
              const { error } = await supabase.from('meetings').update({ members_total: data.people.length }).eq('id', meeting.id)
              if (error) throw error
            }
            onChanged()
          }}
        />
      ) : null}
    </Card>
  )
}

function AddDecision({ meeting, onAdded }: { meeting: Meeting; onAdded: () => void }) {
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('meeting_decisions').insert({ meeting_id: meeting.id, decided_on: meeting.held_on, body: body.trim() })
    setBusy(false)
    if (error) return setError(friendlyError(error))
    setBody('')
    onAdded()
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <label htmlFor={`decision-${meeting.id}`} className="sr-only">
          New decision
        </label>
        <input
          id={`decision-${meeting.id}`}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          required
          maxLength={1000}
          placeholder="Record a decision"
          className={`${inputClass} min-w-0 flex-1`}
        />
        <Button type="submit" variant="secondary" disabled={busy}>
          {busy ? 'Adding…' : 'Add'}
        </Button>
      </div>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </form>
  )
}

function AddAction({ meeting, people, onAdded }: { meeting: Meeting; people: { id: string; full_name: string }[]; onAdded: () => void }) {
  const me = useMe()
  const [title, setTitle] = useState('')
  const [owner, setOwner] = useState('')
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('tasks').insert({
      title: title.trim(),
      meeting_id: meeting.id,
      committee_id: meeting.committee_id,
      assignee_id: owner || null,
      due_on: due || null,
      created_by: me.profileId,
    })
    setBusy(false)
    if (error) return setError(friendlyError(error))
    setTitle('')
    setOwner('')
    setDue('')
    onAdded()
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-[14px] bg-[#F6F8FB] p-3.5">
      <span className="text-[15px] font-semibold">Add an action item</span>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_auto_auto]">
        <input aria-label="Action" required maxLength={500} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing" className={inputClass} />
        <select aria-label="Owner" required value={owner} onChange={(e) => setOwner(e.target.value)} className={selectClass}>
          <option value="">Owner</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.full_name}
            </option>
          ))}
        </select>
        <input aria-label="Due date" type="date" required value={due} onChange={(e) => setDue(e.target.value)} className={inputClass} />
        <Button type="submit" disabled={busy}>
          {busy ? 'Adding…' : 'Add'}
        </Button>
      </div>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </form>
  )
}

// ---------------------------------------------------------------------
// Decisions register
// ---------------------------------------------------------------------

function DecisionsRegister({ data, onOpen }: { data: MeetingsData; onOpen: (meetingId: string) => void }) {
  const [query, setQuery] = useState('')
  const titles = useMemo(() => new Map(data.meetings.map((m) => [m.id, m.title])), [data.meetings])
  const q = query.trim().toLowerCase()
  const list = q
    ? data.decisions.filter((d) => d.body.toLowerCase().includes(q) || `d${d.number}` === q.replace(/\s/g, ''))
    : data.decisions

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[26px]">Decisions register</h2>
        <label className="flex min-h-11 w-[300px] max-w-full items-center gap-2 rounded-full border border-[#B9C6D8] bg-white px-4 focus-within:border-blue focus-within:ring-2 focus-within:ring-blue/20">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="text-muted">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search past decisions"
            aria-label="Search past decisions"
            className="min-w-0 flex-1 border-0 bg-transparent text-[15px] text-navy outline-none"
          />
        </label>
      </div>
      <p className="text-[15px] text-[#3C4C75]">
        Every decision the hub has made, in one searchable list, so new leaders know why things are the way they are.
      </p>
      <div aria-live="polite" className="flex flex-col">
        {list.map((d) => {
          const from = d.meeting_id ? titles.get(d.meeting_id) : null
          return (
            <div key={d.id} className="flex items-baseline gap-3.5 border-t border-[#E1E7EF] py-2.5 text-[15px]">
              <strong className="w-11 flex-none">D{d.number}</strong>
              <span className="flex-1">{d.body}</span>
              {from && d.meeting_id ? (
                <button
                  type="button"
                  onClick={() => onOpen(d.meeting_id!)}
                  className="cursor-pointer whitespace-nowrap text-sm text-muted hover:text-blue hover:underline"
                  aria-label={`${dayMonthYear(d.decided_on)}, open the ${from} notes`}
                >
                  {dayMonthYear(d.decided_on)}
                </button>
              ) : (
                <span className="whitespace-nowrap text-sm text-muted">{dayMonthYear(d.decided_on)}</span>
              )}
            </div>
          )
        })}
        {!list.length ? <p className="border-t border-[#E1E7EF] pt-3 text-[15px] text-muted">{q ? 'No decisions match that search.' : 'No decisions recorded yet.'}</p> : null}
      </div>
    </Card>
  )
}
