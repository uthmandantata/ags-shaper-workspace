import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useMe } from '../../auth/AuthProvider'
import { Button, Card, ErrorNote, Field, Modal, Pill, ProgressBar, Spinner, friendlyError, inputClass, textareaClass } from '../../components/ui'
import { firstName, isCurrentShaper } from '../../lib/access'
import { dateTile, greeting, longDate, shortDayMonth, termStart, todayIso } from '../../lib/dates'
import { projectPill, type ProjectHealth, type ProjectStage } from '../../lib/projects'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import ApprovalInbox from './ApprovalInbox'
import Notices from './Notices'

// Home for Shapers (and alumni): design/MemberHome.dc.html

type Task = {
  id: string
  title: string
  due_on: string | null
  project: { title: string } | null
  meeting: { title: string } | null
  committee: { name: string } | null
}

/** A partner follow-up that is due or overdue, for the relationship owner (design/Partners.dc.html) */
type FollowUp = { id: string; name: string; next_step: string | null; next_step_due: string }

type MyProject = { id: string; title: string; stage: ProjectStage; health: ProjectHealth; part: string | null }
type Rsvp = 'going' | 'maybe' | 'not_going'

async function loadMemberHome(profileId: string, hubYear: string | null, current: boolean) {
  const today = todayIso()
  const start = termStart(hubYear)

  const events = must(
    await supabase
      .from('events')
      .select('id, title, starts_at')
      .is('deleted_at', null)
      .gte('starts_at', new Date().toISOString())
      .order('starts_at', { ascending: true })
      .limit(6),
  ) as { id: string; title: string; starts_at: string }[]

  const rsvps = events.length
    ? (must(
        await supabase.from('event_rsvps').select('event_id, response').eq('profile_id', profileId).in('event_id', events.map((e) => e.id)),
      ) as { event_id: string; response: Rsvp }[])
    : []

  if (!current) {
    return { today, events, rsvps, tasks: [] as Task[], followUps: [] as FollowUp[], projects: [] as MyProject[], hours: 0, meetingsHeld: 0, meetingsAttended: 0 }
  }

  const [tasks, memberOf, owned, hours, meetings, followUps] = await Promise.all([
    supabase
      .from('tasks')
      .select('id, title, due_on, project:projects(title), meeting:meetings(title), committee:committees(name)')
      .eq('assignee_id', profileId)
      .eq('status', 'open')
      .is('deleted_at', null)
      .order('due_on', { ascending: true, nullsFirst: false }),
    supabase.from('project_members').select('part, project:projects(id, title, stage, health, deleted_at)').eq('profile_id', profileId),
    supabase.from('projects').select('id, title, stage, health').eq('owner_id', profileId).is('deleted_at', null),
    supabase.from('volunteer_hours').select('hours').eq('profile_id', profileId).is('deleted_at', null).gte('worked_on', start),
    supabase.from('meetings').select('id').eq('kind', 'general').is('deleted_at', null).gte('held_on', start).lte('held_on', today),
    supabase
      .from('partners')
      .select('id, name, next_step, next_step_due')
      .eq('owner_id', profileId)
      .is('deleted_at', null)
      .neq('stage', 'past')
      .lte('next_step_due', today)
      .order('next_step_due', { ascending: true }),
  ])

  const meetingIds = ((must(meetings) ?? []) as { id: string }[]).map((m) => m.id)
  const attended = meetingIds.length
    ? (await supabase.from('meeting_attendance').select('meeting_id', { count: 'exact', head: true }).eq('profile_id', profileId).in('meeting_id', meetingIds)).count ?? 0
    : 0

  const projects = new Map<string, MyProject>()
  for (const p of (must(owned) ?? []) as Omit<MyProject, 'part'>[]) projects.set(p.id, { ...p, part: null })
  for (const row of (must(memberOf) ?? []) as unknown as { part: string | null; project: (Omit<MyProject, 'part'> & { deleted_at: string | null }) | null }[]) {
    if (!row.project || row.project.deleted_at) continue
    projects.set(row.project.id, { ...row.project, part: row.part ?? projects.get(row.project.id)?.part ?? null })
  }

  return {
    today,
    events,
    rsvps,
    tasks: (must(tasks) ?? []) as unknown as Task[],
    followUps: (followUps.data ?? []) as FollowUp[],
    projects: [...projects.values()].filter((p) => p.stage !== 'completed').sort((a, b) => a.title.localeCompare(b.title)),
    hours: ((must(hours) ?? []) as { hours: number }[]).reduce((n, r) => n + Number(r.hours), 0),
    meetingsHeld: meetingIds.length,
    meetingsAttended: attended,
  }
}

type HomeData = Awaited<ReturnType<typeof loadMemberHome>>

export default function MemberHome() {
  const me = useMe()
  const current = isCurrentShaper(me)
  const { data, error, loading, reload } = useAsync(() => loadMemberHome(me.profileId, me.hubYear, current), [me.profileId, me.hubYear, current])
  const [logging, setLogging] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  async function act(run: () => PromiseLike<{ error: unknown }>) {
    setActionError(null)
    const { error } = await run()
    if (error) setActionError(friendlyError(error))
    void reload()
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-[15px] text-muted">{longDate()}</span>
          <h1 className="text-[40px] leading-none sm:text-5xl">
            {greeting()}, {firstName(me.fullName)}
          </h1>
        </div>
        {current ? <Button onClick={() => setLogging(true)}>Log volunteer hours</Button> : null}
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {actionError ? <ErrorNote>{actionError}</ErrorNote> : null}
      {!data && loading ? <Spinner /> : null}
      <Notices />
      <ApprovalInbox />

      {data ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          {current ? (
            <MyTasks
              tasks={data.tasks}
              followUps={data.followUps}
              today={data.today}
              onDone={(id) => act(() => supabase.from('tasks').update({ status: 'done' }).eq('id', id))}
            />
          ) : null}
          <Invitations
            data={data}
            className={current ? '' : 'xl:col-span-2'}
            onReply={(eventId, response) =>
              act(() =>
                supabase.from('event_rsvps').upsert({ event_id: eventId, profile_id: me.profileId, response }, { onConflict: 'event_id,profile_id' }),
              )
            }
          />
          {current ? (
            <>
              <ProjectsImOn projects={data.projects} onPosted={() => void reload()} />
              <MyTerm data={data} />
            </>
          ) : (
            <Card>
              <h2 className="text-[26px]">Alumni access</h2>
              <p className="text-[15px] leading-normal text-[#3C4C75]">
                As an alum you can read the member list, events, impact and the knowledge base, and reply to event invitations.
              </p>
            </Card>
          )}
          {current ? (
            <LogHoursModal
              open={logging}
              projects={data.projects}
              today={data.today}
              onClose={() => setLogging(false)}
              onLogged={() => {
                setLogging(false)
                void reload()
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function MyTasks({ tasks, followUps, today, onDone }: { tasks: Task[]; followUps: FollowUp[]; today: string; onDone: (id: string) => void }) {
  return (
    <Card className="xl:col-span-2">
      <div className="flex items-center justify-between">
        <h2 className="text-[26px]">My tasks</h2>
        <span className="text-sm text-muted">{tasks.length + followUps.length} open</span>
      </div>
      {tasks.length || followUps.length ? (
        <ul className="flex flex-col">
          {followUps.map((p) => {
            const overdue = p.next_step_due < today
            return (
              <li key={`partner-${p.id}`} className="flex items-center gap-3 border-t border-[#E1E7EF] py-3">
                <span className="flex size-[22px] flex-none items-center justify-center" aria-hidden="true">
                  <span className={`size-2.5 rounded-full ${overdue ? 'bg-magenta' : 'bg-blue'}`} />
                </span>
                <div className="min-w-0 flex-1 pl-2">
                  <div className="text-base font-semibold">{p.next_step ?? 'Follow up'}</div>
                  <div className="text-sm text-muted">Partner follow-up · {p.name}</div>
                </div>
                <span className={`whitespace-nowrap text-sm ${overdue ? 'font-semibold text-[#A30D4C]' : 'text-[#3C4C75]'}`}>
                  {overdue ? `Overdue since ${shortDayMonth(p.next_step_due)}` : 'Due today'}
                </span>
                <Link to={`/partners?partner=${p.id}`} className="whitespace-nowrap py-2.5 text-sm font-semibold text-blue no-underline hover:text-navy hover:underline">
                  See partner
                </Link>
              </li>
            )
          })}
          {tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-3 border-t border-[#E1E7EF] py-3">
              <button
                type="button"
                onClick={() => onDone(t.id)}
                aria-label={`Mark “${t.title}” as done`}
                title="Mark as done"
                className="group flex size-11 flex-none cursor-pointer items-center justify-center -m-[11px]"
              >
                <span className="flex size-[22px] items-center justify-center rounded-md border-2 border-blue group-hover:bg-[#DCE8F7]">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#155597" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="opacity-0 group-hover:opacity-100">
                    <path d="M5 12l5 5 9-10" />
                  </svg>
                </span>
              </button>
              <div className="min-w-0 flex-1 pl-2">
                <div className="text-base font-semibold">{t.title}</div>
                <div className="text-sm text-muted">{t.project?.title ?? t.meeting?.title ?? t.committee?.name ?? 'Personal'}</div>
              </div>
              {t.due_on ? <span className="whitespace-nowrap text-sm text-[#3C4C75]">Due {shortDayMonth(t.due_on)}</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-[#E1E7EF] pt-3 text-[15px] text-muted">No open tasks. Nice work.</p>
      )}
    </Card>
  )
}

function Invitations({ data, className, onReply }: { data: HomeData; className: string; onReply: (eventId: string, response: Rsvp) => void }) {
  const reply = (id: string) => data.rsvps.find((r) => r.event_id === id)?.response
  // Invitations still waiting for a reply come first
  const events = [...data.events].sort((a, b) => Number(!!reply(a.id)) - Number(!!reply(b.id))).slice(0, 3)
  const [changing, setChanging] = useState<string | null>(null)

  return (
    <Card className={className}>
      <h2 className="text-[26px]">Your invitations</h2>
      {events.length ? (
        events.map((e) => {
          const tile = dateTile(e.starts_at)
          const answer = changing === e.id ? undefined : reply(e.id)
          return (
            <div key={e.id} className="flex flex-col gap-2.5 border-t border-[#E1E7EF] py-3">
              <div>
                <div className="text-[13px] font-bold text-magenta">
                  {tile.weekday} {tile.day} {tile.month}
                </div>
                <div className="text-base font-semibold">{e.title}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {answer ? (
                  <>
                    <Pill tone={answer === 'going' ? 'green' : 'grey'}>
                      {answer === 'going' ? 'You’re going' : answer === 'maybe' ? 'You might go' : 'You can’t go'}
                    </Pill>
                    <button type="button" onClick={() => setChanging(e.id)} className="cursor-pointer px-1 py-2 text-sm font-semibold text-blue hover:text-navy hover:underline">
                      Change
                    </button>
                  </>
                ) : (
                  <>
                    <Button onClick={() => { setChanging(null); onReply(e.id, 'going') }}>Going</Button>
                    <Button variant="secondary" onClick={() => { setChanging(null); onReply(e.id, 'not_going') }}>
                      Can’t go
                    </Button>
                  </>
                )}
              </div>
            </div>
          )
        })
      ) : (
        <p className="border-t border-[#E1E7EF] pt-3 text-[15px] text-muted">No upcoming events.</p>
      )}
    </Card>
  )
}

function ProjectsImOn({ projects, onPosted }: { projects: MyProject[]; onPosted: () => void }) {
  const me = useMe()
  const [projectId, setProjectId] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [posted, setPosted] = useState(false)
  const target = projects.length === 1 ? projects[0].id : projectId

  async function post(e: FormEvent) {
    e.preventDefault()
    if (!target || !body.trim()) return
    setBusy(true)
    setError(null)
    setPosted(false)
    const { error } = await supabase.from('project_updates').insert({ project_id: target, author_id: me.profileId, body: body.trim() })
    setBusy(false)
    if (error) return setError(friendlyError(error))
    setBody('')
    setPosted(true)
    onPosted()
  }

  return (
    <Card className="xl:col-span-2">
      <div className="flex items-center justify-between">
        <h2 className="text-[26px]">Projects I’m on</h2>
        <Link to="/projects" className="font-bold text-blue no-underline hover:text-navy hover:underline">
          All projects
        </Link>
      </div>
      {projects.length ? (
        <>
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {projects.map((p) => {
              const pill = projectPill(p.stage, p.health)
              return (
                <Link key={p.id} to={`/projects/${p.id}`} className="flex flex-col gap-2 rounded-2xl border border-line p-4 text-navy no-underline hover:border-blue">
                  <Pill tone={pill.tone}>{pill.label}</Pill>
                  <span className="text-[17px] font-bold">{p.title}</span>
                  {p.part ? <span className="text-sm text-[#3C4C75]">Your part: {p.part.charAt(0).toLowerCase() + p.part.slice(1)}</span> : null}
                </Link>
              )
            })}
          </div>
          <form onSubmit={post} className="flex flex-col gap-3">
            <Field label="Post a quick update">
              {(id) => (
                <textarea
                  id={id}
                  rows={2}
                  maxLength={4000}
                  placeholder="What did you do this week?"
                  value={body}
                  onChange={(e) => { setBody(e.target.value); setPosted(false) }}
                  className={textareaClass}
                />
              )}
            </Field>
            {error ? <ErrorNote>{error}</ErrorNote> : null}
            <div className="flex flex-wrap items-center gap-2.5">
              {projects.length > 1 ? (
                <select aria-label="Project for this update" value={projectId} onChange={(e) => setProjectId(e.target.value)} className={`${inputClass} w-auto max-w-full rounded-full`}>
                  <option value="">Choose a project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              ) : null}
              <Button type="submit" disabled={busy || !target || !body.trim()}>
                {busy ? 'Posting…' : 'Post update'}
              </Button>
              {posted ? <span role="status" className="text-sm font-semibold text-[#0E6B3A]">Update posted</span> : null}
            </div>
          </form>
        </>
      ) : (
        <p className="text-[15px] text-muted">You’re not on a project yet. Ask a committee lead, or browse the project board.</p>
      )}
    </Card>
  )
}

function MyTerm({ data }: { data: HomeData }) {
  const ratio = data.meetingsHeld ? data.meetingsAttended / data.meetingsHeld : 0
  const onTrack = ratio >= 2 / 3
  return (
    <section className="flex flex-col gap-3.5 rounded-card bg-navy p-6 text-white">
      <h2 className="text-[26px]">My term so far</h2>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="font-heading text-[40px] leading-none">{Math.round(data.hours * 10) / 10}</div>
          <div className="text-sm text-[#C9D6EE]">hours logged</div>
        </div>
        <div>
          <div className="font-heading text-[40px] leading-none">
            {data.meetingsAttended}/{data.meetingsHeld}
          </div>
          <div className="text-sm text-[#C9D6EE]">meetings attended</div>
        </div>
      </div>
      <ProgressBar percent={ratio * 100} tone="pink" track="#2B3B66" />
      <p className="text-sm leading-normal text-[#C9D6EE]">
        Shapers are asked to attend at least two-thirds of meetings.{' '}
        {data.meetingsHeld === 0 ? 'No general meetings yet this term.' : onTrack ? 'You’re on track.' : 'You’re below two-thirds so far.'}
      </p>
      <Link to="/members?profile=me" className="font-bold text-white underline hover:text-white">
        Edit my profile
      </Link>
    </section>
  )
}

function LogHoursModal({ open, projects, today, onClose, onLogged }: { open: boolean; projects: MyProject[]; today: string; onClose: () => void; onLogged: () => void }) {
  const me = useMe()
  const [workedOn, setWorkedOn] = useState(today)
  const [hours, setHours] = useState('')
  const [projectId, setProjectId] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const h = Number(hours)
    if (!(h > 0 && h <= 24)) return setError('Enter between 0.5 and 24 hours.')
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('volunteer_hours').insert({
      profile_id: me.profileId,
      project_id: projectId || null,
      worked_on: workedOn,
      hours: h,
      note: note.trim() || null,
    })
    setBusy(false)
    if (error) return setError(friendlyError(error))
    setHours('')
    setNote('')
    setProjectId('')
    onLogged()
  }

  return (
    <Modal title="Log volunteer hours" open={open} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            {(id) => <input id={id} type="date" required max={today} value={workedOn} onChange={(e) => setWorkedOn(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Hours">
            {(id) => (
              <input id={id} type="number" required min="0.5" max="24" step="0.5" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} className={inputClass} />
            )}
          </Field>
        </div>
        <Field label="Project">
          {(id) => (
            <select id={id} value={projectId} onChange={(e) => setProjectId(e.target.value)} className={inputClass}>
              <option value="">General hub work</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="What did you do?" hint="Optional">
          {(id) => <textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={textareaClass} />}
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Log hours'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}
