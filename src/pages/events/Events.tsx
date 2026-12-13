import qrcode from 'qrcode-generator'
import { useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useMe } from '../../auth/AuthProvider'
import { Avatar, Button, Card, ErrorNote, Modal, Pill, Spinner, friendlyError, inputClass } from '../../components/ui'
import { can, canAddSome, canSeeNav, type Committee } from '../../lib/access'
import { MONTHS, addDays, dateTile, termStart, todayIso } from '../../lib/dates'
import { usePhotoUrls } from '../../lib/photos'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import { ConfirmTrash, LinkButton, loadCommittees } from '../projects/shared'
import EventForm from './EventForm'
import { EVENT_COLUMNS, checkInOpen, checkInUrl, clockTime, dayKey, eventEnd, fullDate, place, type HubEvent } from './shared'

// design/Events.dc.html
// The database decides who reads and changes what (events, event_rsvps, event_attendance and
// event_check_in_codes policies in 003_modules.sql). Everyone with access sees events and replies;
// admins, Secretariat, Recruitment, Elections and committee leads (for their committee) run them;
// Communications decides what shows on the public website.

type Rsvp = 'going' | 'maybe' | 'not_going'
type Person = { id: string; full_name: string; photo_path: string | null; workspace_role: string | null }

const CURRENT = ['super_admin', 'admin', 'shaper']

async function loadEvents() {
  const [events, rsvps, attendance, codes, people, committees] = await Promise.all([
    supabase.from('events').select(EVENT_COLUMNS).is('deleted_at', null).order('starts_at', { ascending: true }),
    supabase.from('event_rsvps').select('event_id, profile_id, response'),
    supabase.from('event_attendance').select('event_id, profile_id'),
    // Only the people running an event can read its code (check_in_codes_select)
    supabase.from('event_check_in_codes').select('event_id, code, is_open'),
    supabase.from('profiles').select('id, full_name, photo_path, workspace_role').is('deleted_at', null).order('full_name'),
    loadCommittees(),
  ])
  const peopleList = must(people) as Person[]
  return {
    events: must(events) as HubEvent[],
    rsvps: must(rsvps) as { event_id: string; profile_id: string; response: Rsvp }[],
    attendance: must(attendance) as { event_id: string; profile_id: string }[],
    codes: (codes.data ?? []) as { event_id: string; code: string; is_open: boolean }[],
    people: new Map(peopleList.map((p) => [p.id, p])),
    shapers: peopleList.filter((p) => p.workspace_role && CURRENT.includes(p.workspace_role)),
    committees: committees as Committee[],
  }
}

type EventsData = Awaited<ReturnType<typeof loadEvents>>

export default function Events() {
  const me = useMe()
  const { data, error, loading, reload } = useAsync(loadEvents, [])
  const today = todayIso()
  // Read once per visit, so 'past' and 'upcoming' don't shift while the page is open
  const [now] = useState(Date.now)
  const [month, setMonth] = useState(today.slice(0, 7))
  const [picked, setPicked] = useState<string | null>(null)
  const [editing, setEditing] = useState<HubEvent | 'new' | null>(null)
  const detailRef = useRef<HTMLDivElement>(null)

  // The picked event, or else the next one coming up, or else the most recent
  const selected = useMemo(() => {
    if (!data) return null
    return (
      data.events.find((e) => e.id === picked) ??
      data.events.find((e) => eventEnd(e) >= now) ??
      data.events[data.events.length - 1] ??
      null
    )
  }, [data, picked, now])

  function pick(id: string, scroll = false) {
    setPicked(id)
    if (scroll) detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  function exportCalendar() {
    if (!data) return
    const from = now - 24 * 3_600_000
    download('ags-events.ics', toIcs(data.events.filter((e) => eventEnd(e) >= from)))
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-[720px] flex-col gap-1.5">
          <span className="text-[15px] text-muted">Events</span>
          <h1 className="text-[40px] leading-none sm:text-5xl">Calendar and attendance</h1>
          <p className="mt-1 text-[17px] leading-normal text-[#3C4C75]">
            Plan events, collect RSVPs and record who came. Public events also appear on the hub website.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" onClick={exportCalendar} disabled={!data}>
            Export calendar
          </Button>
          {canAddSome(me, 'events') ? <Button onClick={() => setEditing('new')}>New event</Button> : null}
        </div>
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {!data && loading ? <Spinner /> : null}

      {data ? (
        <>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Calendar
              month={month}
              today={today}
              events={data.events}
              selectedId={selected?.id ?? null}
              onMonth={setMonth}
              onPick={(id) => pick(id, true)}
            />
            <div ref={detailRef} className="min-w-0 scroll-mt-6">
              {selected ? (
                <EventCard key={selected.id} event={selected} data={data} now={now} onEdit={() => setEditing(selected)} onChanged={() => void reload()} />
              ) : (
                <Card>
                  <h2 className="text-[28px] leading-tight">No events yet</h2>
                  <p className="text-[15px] leading-normal text-[#3C4C75]">Events appear here once they are added to the calendar.</p>
                </Card>
              )}
            </div>
          </div>
          <PastEvents
            data={data}
            now={now}
            hubYearStart={termStart(me.hubYear)}
            onPick={(e) => {
              setMonth(dayKey(e.starts_at).slice(0, 7))
              pick(e.id, true)
            }}
          />
        </>
      ) : null}

      {editing && data ? (
        <EventForm
          open
          event={editing === 'new' ? null : editing}
          committees={data.committees}
          onClose={() => setEditing(null)}
          onSaved={(id) => {
            setPicked(id)
            void reload()
          }}
        />
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------
// Month calendar
// ---------------------------------------------------------------------

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return d.toISOString().slice(0, 7)
}

function Calendar({
  month,
  today,
  events,
  selectedId,
  onMonth,
  onPick,
}: {
  month: string
  today: string
  events: HubEvent[]
  selectedId: string | null
  onMonth: (month: string) => void
  onPick: (id: string) => void
}) {
  const [y, m] = month.split('-').map(Number)
  const first = `${month}-01`
  const offset = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7 // Monday = 0
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const cells = Math.ceil((offset + daysInMonth) / 7) * 7
  const days = Array.from({ length: cells }, (_, i) => addDays(first, i - offset))

  const byDay = useMemo(() => {
    const map = new Map<string, HubEvent[]>()
    for (const e of events) {
      const k = dayKey(e.starts_at)
      map.set(k, [...(map.get(k) ?? []), e])
    }
    return map
  }, [events])

  return (
    <Card className="min-w-0 xl:col-span-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[28px]" aria-live="polite">
          {MONTHS[m - 1]} {y}
        </h2>
        <div className="flex gap-2">
          <MonthButton label="Previous month" onClick={() => onMonth(shiftMonth(month, -1))}>
            ‹
          </MonthButton>
          <MonthButton label="Next month" onClick={() => onMonth(shiftMonth(month, 1))}>
            ›
          </MonthButton>
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="flex min-w-[560px] flex-col gap-1.5 rounded-2xl bg-page p-2">
          <div className="grid grid-cols-7 gap-1.5 text-center text-[13px] font-bold text-[#3C4C75]">
            {WEEKDAYS.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {days.map((day) => {
              const inMonth = day.slice(0, 7) === month
              const list = byDay.get(day) ?? []
              const shown = list.slice(0, 2)
              return (
                <div key={day} className="flex min-h-[92px] min-w-0 flex-col items-start gap-1.5 rounded-xl bg-white p-2">
                  <span
                    className={`text-sm font-bold ${day === today ? 'rounded-full bg-navy px-2 py-0.5 text-white' : inMonth ? 'text-navy' : 'text-[#8C9BB5]'}`}
                    aria-label={day === today ? `Today, ${Number(day.slice(8))}` : undefined}
                  >
                    {Number(day.slice(8))}
                  </span>
                  {shown.map((e) => {
                    const tone = e.id === selectedId ? 'bg-magenta' : day === today ? 'bg-navy' : 'bg-blue'
                    return (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => onPick(e.id)}
                        aria-pressed={e.id === selectedId}
                        aria-label={`${e.title}, ${clockTime(e.starts_at)}`}
                        className={`${tone} max-w-full cursor-pointer rounded-lg px-1.5 py-1 text-left text-xs font-semibold leading-tight text-white hover:opacity-90`}
                      >
                        <span className="line-clamp-2 break-words">{e.title}</span>
                      </button>
                    )
                  })}
                  {list.length > shown.length ? (
                    <button type="button" onClick={() => onPick(list[2].id)} className="cursor-pointer text-xs font-semibold text-blue hover:underline">
                      +{list.length - shown.length} more
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </Card>
  )
}

function MonthButton({ label, onClick, children }: { label: string; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-11 cursor-pointer items-center justify-center rounded-full border border-[#B9C6D8] bg-white text-lg hover:bg-page"
    >
      {children}
    </button>
  )
}

// ---------------------------------------------------------------------
// The picked event: RSVPs, check-in and website
// ---------------------------------------------------------------------

function EventCard({ event, data, now, onEdit, onChanged }: { event: HubEvent; data: EventsData; now: number; onEdit: () => void; onChanged: () => void }) {
  const me = useMe()
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [recording, setRecording] = useState(false)
  const [bigCode, setBigCode] = useState(false)

  const tile = dateTile(event.starts_at)
  const past = eventEnd(event) < now
  const runs = can(me, 'events', 'update', event.committee_id, event.created_by)
  const canDelete = can(me, 'events', 'delete', event.committee_id, event.created_by)
  const canPublish = can(me, 'events', 'publish')
  const canReply = can(me, 'events', 'rsvp')

  const rsvps = data.rsvps.filter((r) => r.event_id === event.id)
  const mine = rsvps.find((r) => r.profile_id === me.profileId)?.response
  const going = rsvps.filter((r) => r.response === 'going')
  const maybe = rsvps.filter((r) => r.response === 'maybe').length
  const replied = new Set(rsvps.map((r) => r.profile_id))
  const noReply = data.shapers.filter((p) => !replied.has(p.id)).length
  const goingPeople = going.map((r) => data.people.get(r.profile_id)).filter((p): p is Person => !!p)
  const photos = usePhotoUrls(goingPeople.slice(0, 5).map((p) => p.photo_path))
  const attended = data.attendance.filter((a) => a.event_id === event.id)
  const iCameIn = attended.some((a) => a.profile_id === me.profileId)
  const code = data.codes.find((c) => c.event_id === event.id)

  async function run(fn: () => PromiseLike<{ error: unknown }>) {
    setBusy(true)
    setActionError(null)
    const { error } = await fn()
    if (error) setActionError(friendlyError(error))
    setBusy(false)
    onChanged()
  }

  const reply = (response: Rsvp) =>
    run(() => supabase.from('event_rsvps').upsert({ event_id: event.id, profile_id: me.profileId, response }, { onConflict: 'event_id,profile_id' }))

  return (
    <Card className="h-full">
      <div className="flex flex-wrap items-start justify-between gap-x-3">
        <span className="text-sm font-bold text-magenta">
          {tile.weekday} {tile.day} {tile.month} · {clockTime(event.starts_at)}
        </span>
        {runs || canDelete ? (
          <span className="-mt-1.5 flex gap-3">
            {runs ? <LinkButton onClick={onEdit} label={`Edit ${event.title}`}>Edit</LinkButton> : null}
            {canDelete ? (
              <LinkButton danger onClick={() => setDeleting(true)} label={`Delete ${event.title}`}>
                Delete
              </LinkButton>
            ) : null}
          </span>
        ) : null}
      </div>
      <h2 className="text-[28px] leading-[1.05]">{event.title}</h2>
      <div className="text-[15px] leading-normal text-[#3C4C75]">
        {place(event)} · {event.audience === 'public' ? 'Open to the public' : 'Members only'}
      </div>
      {event.description ? <p className="whitespace-pre-line text-[15px] leading-normal">{event.description}</p> : null}

      {!past && canReply ? (
        <div className="flex flex-wrap gap-2">
          <Button variant={mine && mine !== 'going' ? 'secondary' : 'primary'} aria-pressed={mine === 'going'} disabled={busy} onClick={() => void reply('going')}>
            {mine === 'going' ? 'You’re going' : 'Going'}
          </Button>
          <Button variant={mine === 'not_going' ? 'primary' : 'secondary'} aria-pressed={mine === 'not_going'} disabled={busy} onClick={() => void reply('not_going')}>
            Can’t make it
          </Button>
        </div>
      ) : null}
      {mine === 'maybe' && !past ? <p className="-mt-1 text-sm text-muted">You said you might go.</p> : null}

      <div className="grid grid-cols-3 gap-2 text-center">
        <Count value={going.length} label="going" className="bg-[#DDF3E6]" />
        <Count value={maybe} label="maybe" className="bg-[#FDF0D5]" />
        <Count value={noReply} label="no reply" className="bg-page" />
      </div>

      {goingPeople.length ? (
        <div className="flex items-center gap-2">
          <div className="flex pl-2">
            {goingPeople.slice(0, 5).map((p) => (
              <span key={p.id} className="-ml-2 rounded-full border-2 border-white" title={p.full_name}>
                <Avatar name={p.full_name} url={p.photo_path ? photos[p.photo_path] : null} size={32} />
              </span>
            ))}
          </div>
          {goingPeople.length > 5 ? <span className="text-sm text-muted">+{goingPeople.length - 5}</span> : null}
          <span className="sr-only">Going: {goingPeople.map((p) => p.full_name).join(', ')}</span>
        </div>
      ) : null}

      {runs ? (
        <div className="flex items-center gap-3.5 rounded-[14px] border border-dashed border-[#8C9BB5] p-3.5">
          {code ? (
            <button type="button" onClick={() => setBigCode(true)} className="flex-none cursor-pointer rounded-lg" aria-label="Show the check-in code full size">
              <QrCode text={checkInUrl(code.code)} size={64} />
            </button>
          ) : null}
          <div className="flex flex-col gap-1 text-sm leading-[1.45] text-[#2B3B66]">
            <span>
              <strong>Check-in on the day.</strong> Shapers scan this code at the door. Attendance goes straight to each member profile.
            </span>
            <span className="flex flex-wrap gap-x-3">
              {code ? <LinkButton onClick={() => setBigCode(true)}>Show full size</LinkButton> : null}
              <LinkButton onClick={() => setRecording(true)}>{attended.length ? `Attendance (${attended.length})` : 'Record attendance'}</LinkButton>
            </span>
          </div>
        </div>
      ) : (
        <SelfCheckIn event={event} now={now} checkedIn={iCameIn} onDone={onChanged} />
      )}

      {runs || canPublish ? (
        <label className="flex items-center gap-2.5 text-[15px]">
          <input
            type="checkbox"
            className="size-5"
            checked={event.show_on_website}
            disabled={!canPublish || busy}
            onChange={(e) => void run(() => supabase.from('events').update({ show_on_website: e.target.checked }).eq('id', event.id))}
          />
          Also show on the public website
          {!canPublish ? <span className="text-[13px] text-muted">(Communications decides)</span> : null}
        </label>
      ) : null}

      {actionError ? <ErrorNote>{actionError}</ErrorNote> : null}

      {canSeeNav(me, 'meetings') ? (
        <Link to="/meetings" className="font-bold text-blue hover:text-navy hover:underline">
          Agenda and notes
        </Link>
      ) : null}

      <ConfirmTrash
        open={deleting}
        what="this event"
        table="events"
        id={event.id}
        onClose={() => setDeleting(false)}
        onDone={onChanged}
      />
      {code ? (
        <Modal title="Check-in code" open={bigCode} onClose={() => setBigCode(false)}>
          <p className="text-[15px] leading-normal text-[#3C4C75]">
            Show or print this at the door of <strong>{event.title}</strong>. It works from two hours before the start until two hours after the end.
          </p>
          <div className="flex justify-center">
            <QrCode text={checkInUrl(code.code)} size={280} />
          </div>
          <p className="text-center text-[15px]">
            Or type the code: <strong className="font-mono text-lg tracking-wider">{code.code}</strong>
          </p>
        </Modal>
      ) : null}
      {recording ? <AttendanceModal event={event} data={data} onClose={() => setRecording(false)} onSaved={onChanged} /> : null}
    </Card>
  )
}

function Count({ value, label, className }: { value: number; label: string; className: string }) {
  return (
    <div className={`rounded-xl p-2.5 ${className}`}>
      <div className="font-heading text-[26px] font-extrabold">{value}</div>
      <div className="text-[13px]">{label}</div>
    </div>
  )
}

/** For people who don't run the event: check in by typing the code, if the camera scan didn't work */
function SelfCheckIn({ event, now, checkedIn, onDone }: { event: HubEvent; now: number; checkedIn: boolean; onDone: () => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const open = checkInOpen(event, now)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('check_in', { p_code: code })
    setBusy(false)
    if (error) setError(friendlyError(error))
    else onDone()
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-[14px] border border-dashed border-[#8C9BB5] p-3.5 text-sm leading-[1.45] text-[#2B3B66]">
      {checkedIn ? (
        <span>
          <strong>You checked in.</strong> It’s on your member profile.
        </span>
      ) : (
        <span>
          <strong>Check-in on the day.</strong> Scan the code at the door with your phone camera. Attendance goes straight to your member profile.
        </span>
      )}
      {open && !checkedIn ? (
        <form onSubmit={submit} className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor={`code-${event.id}`}>
            Check-in code
          </label>
          <input
            id={`code-${event.id}`}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Or type the code"
            required
            autoComplete="off"
            className={`${inputClass} max-w-[220px] flex-1 uppercase`}
          />
          <Button type="submit" disabled={busy}>
            {busy ? 'Checking in…' : 'Check in'}
          </Button>
        </form>
      ) : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  )
}

/** A QR code drawn as SVG squares */
function QrCode({ text, size }: { text: string; size: number }) {
  const cells = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(text)
    qr.make()
    const n = qr.getModuleCount()
    const dark: [number, number][] = []
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) dark.push([c, r])
    return { n, dark }
  }, [text])
  const quiet = 2
  const span = cells.n + quiet * 2
  return (
    <svg width={size} height={size} viewBox={`0 0 ${span} ${span}`} role="img" aria-label="Check-in QR code" shapeRendering="crispEdges" className="block rounded-lg">
      <rect width={span} height={span} fill="#fff" />
      <path fill="#0A1A4A" d={cells.dark.map(([x, y]) => `M${x + quiet} ${y + quiet}h1v1h-1z`).join('')} />
    </svg>
  )
}

/** Organisers tick who came, for people who couldn't scan (or for events before check-in existed) */
function AttendanceModal({ event, data, onClose, onSaved }: { event: HubEvent; data: EventsData; onClose: () => void; onSaved: () => void }) {
  const before = useMemo(
    () => new Set(data.attendance.filter((a) => a.event_id === event.id).map((a) => a.profile_id)),
    [data.attendance, event.id],
  )
  const [ticked, setTicked] = useState(() => new Set(before))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function toggle(id: string, on: boolean) {
    setTicked((s) => {
      const next = new Set(s)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  async function save() {
    setBusy(true)
    setError(null)
    const shaperIds = new Set(data.shapers.map((p) => p.id))
    const added = [...ticked].filter((id) => !before.has(id))
    const removed = [...before].filter((id) => shaperIds.has(id) && !ticked.has(id))
    try {
      if (added.length) {
        const { error } = await supabase
          .from('event_attendance')
          .insert(added.map((profile_id) => ({ event_id: event.id, profile_id, method: 'manual' })))
        if (error) throw error
      }
      if (removed.length) {
        const { error } = await supabase.from('event_attendance').delete().eq('event_id', event.id).in('profile_id', removed)
        if (error) throw error
      }
      onSaved()
      onClose()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Who came" open onClose={onClose}>
      <p className="text-[15px] leading-normal text-[#3C4C75]">
        {event.title}, {fullDate(event.starts_at)}. Shapers who scanned the code at the door are already ticked.
      </p>
      <div className="flex max-h-[50vh] flex-col overflow-y-auto rounded-[14px] border border-line">
        {data.shapers.map((p) => (
          <label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-[#E1E7EF] px-3.5 text-[15px] last:border-b-0 hover:bg-page">
            <input type="checkbox" className="size-5" checked={ticked.has(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} />
            {p.full_name}
          </label>
        ))}
      </div>
      <p className="text-sm text-muted">
        {[...ticked].filter((id) => data.shapers.some((p) => p.id === id)).length} of {data.shapers.length} Shapers ticked
      </p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={() => void save()} disabled={busy}>
          {busy ? 'Saving…' : 'Save attendance'}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------
// Past events
// ---------------------------------------------------------------------

function PastEvents({ data, now, hubYearStart, onPick }: { data: EventsData; now: number; hubYearStart: string; onPick: (e: HubEvent) => void }) {
  const [all, setAll] = useState(false)
  const past = data.events.filter((e) => eventEnd(e) < now).reverse()
  const shown = all ? past : past.slice(0, 8)
  const shaperIds = new Set(data.shapers.map((p) => p.id))

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-[26px]">Past events</h2>
      {past.length ? (
        <div className="overflow-x-auto">
          <table className="data-table min-w-[760px]">
            <thead>
              <tr>
                <th scope="col" className="w-[14%]">Date</th>
                <th scope="col" className="w-[30%]">Event</th>
                <th scope="col" className="w-[18%]">Where</th>
                <th scope="col" className="w-[12%]">Open to</th>
                <th scope="col" className="w-[16%]">Attendance</th>
                <th scope="col" className="w-[10%]">
                  <span className="sr-only">Photos</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => {
                const came = data.attendance.filter((a) => a.event_id === e.id)
                // Only this hub year's events are counted against today's Shapers; older ones show the head count
                const thisYear = dayKey(e.starts_at) >= hubYearStart
                const shapersCame = came.filter((a) => shaperIds.has(a.profile_id)).length
                return (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap">{fullDate(e.starts_at)}</td>
                    <th scope="row" className="text-left font-semibold">
                      <button type="button" onClick={() => onPick(e)} className="cursor-pointer text-left font-semibold hover:text-blue hover:underline">
                        {e.title}
                      </button>
                    </th>
                    <td>{place(e)}</td>
                    <td>{e.audience === 'public' ? <Pill tone="blue">Public</Pill> : <Pill tone="grey">Members</Pill>}</td>
                    <td>
                      {!came.length ? (
                        <span className="text-muted">Not recorded</span>
                      ) : thisYear ? (
                        <>
                          <strong>
                            {shapersCame} of {data.shapers.length}
                          </strong>{' '}
                          Shapers
                        </>
                      ) : (
                        <>
                          <strong>{came.length}</strong> {came.length === 1 ? 'person' : 'people'}
                        </>
                      )}
                    </td>
                    <td>
                      {e.photos_link ? (
                        <a href={e.photos_link} target="_blank" rel="noreferrer" className="font-semibold">
                          Photos<span className="sr-only"> from {e.title} (opens in a new tab)</span>
                        </a>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-[15px] text-muted">No past events yet.</p>
      )}
      {past.length > 8 ? (
        <Button variant="secondary" className="self-start" onClick={() => setAll((a) => !a)}>
          {all ? 'Show fewer' : `Show all ${past.length} past events`}
        </Button>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------
// Calendar file (.ics) for phones and email calendars
// ---------------------------------------------------------------------

const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1')
const icsTime = (ts: string) => new Date(ts).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

function toIcs(events: HubEvent[]): string {
  const stamp = icsTime(new Date().toISOString())
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Abuja Global Shapers//Shaper Workspace//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Abuja Global Shapers']
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.id}@ags-workspace`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsTime(e.starts_at)}`,
      // Events without an end time go in calendars as two hours long
      `DTEND:${icsTime(e.ends_at ?? new Date(new Date(e.starts_at).getTime() + 2 * 3_600_000).toISOString())}`,
      `SUMMARY:${icsText(e.title)}`,
      `LOCATION:${icsText(place(e))}`,
    )
    if (e.description) lines.push(`DESCRIPTION:${icsText(e.description)}`)
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.join('\r\n')
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
