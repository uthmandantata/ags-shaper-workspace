import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMe } from '../../auth/AuthProvider'
import { Button, Card, ErrorNote, Field, Modal, Pill, ProgressBar, Spinner, friendlyError, textareaClass, inputClass } from '../../components/ui'
import { firstName } from '../../lib/access'
import { applicationsWaiting, currentIntake } from '../../lib/badges'
import { addDays, dateTile, dayMonth, daysBetween, greeting, longDate, shortDayMonth, termStart, todayIso, weekday, MONTHS } from '../../lib/dates'
import { LIVE_STAGES, projectPill, type ProjectHealth, type ProjectStage } from '../../lib/projects'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import ApprovalInbox from './ApprovalInbox'
import Notices from './Notices'

// Home for admins and super admins: design/Main.dc.html

type Project = {
  id: string
  title: string
  stage: ProjectStage
  health: ProjectHealth
  next_step: string | null
  owner_id: string | null
  committee_id: string | null
  committee: { name: string } | null
}

type AttentionItem = {
  key: string
  tone: 'magenta' | 'amber' | 'blue'
  title: string
  detail: string
  action: { label: string; to: string } | { label: string; onClick: () => void; done?: boolean }
}

const DOT = { magenta: '#C70E5D', amber: '#E8A317', blue: '#155597' }
const STALE_AFTER_DAYS = 14
const NUDGE_PREFIX = 'Post an update on '

async function loadAdminHome(profileId: string, hubYear: string | null) {
  const today = todayIso()
  const start = termStart(hubYear)
  const nowIso = new Date().toISOString()

  const [profiles, projects, hours, recentHours, updates, events, overdue, partners, notes, roles, settings, myProjectRows, files, nudges, intake] =
    await Promise.all([
      supabase.from('profiles').select('id, full_name, workspace_role, status').is('deleted_at', null),
      supabase
        .from('projects')
        .select('id, title, stage, health, next_step, owner_id, committee_id, committee:committees(name)')
        .is('deleted_at', null),
      supabase.from('volunteer_hours').select('hours').is('deleted_at', null).gte('worked_on', start),
      supabase
        .from('volunteer_hours')
        .select('id, profile_id, project_id, hours, created_at')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(4),
      supabase
        .from('project_updates')
        .select('id, project_id, author_id, created_at')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(500),
      supabase
        .from('events')
        .select('id, title, starts_at, venue, city, is_online')
        .is('deleted_at', null)
        .gte('starts_at', nowIso)
        .order('starts_at', { ascending: true })
        .limit(3),
      supabase
        .from('tasks')
        .select('id, meeting_id, meeting:meetings(title, held_on)')
        .is('deleted_at', null)
        .eq('status', 'open')
        .not('meeting_id', 'is', null)
        .lt('due_on', today),
      supabase
        .from('partners')
        .select('id, name, next_step, next_step_due, owner_id')
        .is('deleted_at', null)
        .neq('stage', 'past')
        .not('next_step_due', 'is', null)
        .lte('next_step_due', addDays(today, 7))
        .order('next_step_due', { ascending: true }),
      supabase.from('handover_notes').select('role_id, holder_id, status').eq('hub_year', hubYear ?? ''),
      supabase.from('leadership_roles').select('id, title'),
      supabase.from('workspace_settings').select('handover_date').maybeSingle(),
      supabase.from('project_members').select('project_id').eq('profile_id', profileId),
      supabase
        .from('knowledge_files')
        .select('id, title, uploaded_by, created_at')
        .is('deleted_at', null)
        .eq('status', 'approved')
        .order('created_at', { ascending: false })
        .limit(4),
      supabase.from('tasks').select('project_id').eq('status', 'open').is('deleted_at', null).like('title', `${NUDGE_PREFIX}%`),
      currentIntake(),
    ])

  const projectList = must(projects) as unknown as Project[]
  const people = must(profiles) as { id: string; full_name: string; workspace_role: string | null; status: string }[]
  const eventList = must(events) as { id: string; title: string; starts_at: string; venue: string | null; city: string | null; is_online: boolean }[]

  const myProjectIds = new Set([
    ...projectList.filter((p) => p.owner_id === profileId).map((p) => p.id),
    ...((myProjectRows.data ?? []) as { project_id: string }[]).map((r) => r.project_id),
  ])
  const myProjects = projectList.filter((p) => myProjectIds.has(p.id) && p.stage !== 'completed')

  const [milestones, rsvps, waiting, assigned] = await Promise.all([
    myProjects.length
      ? supabase.from('project_milestones').select('project_id, status').in('project_id', myProjects.map((p) => p.id))
      : Promise.resolve({ data: [], error: null }),
    eventList.length
      ? supabase.from('event_rsvps').select('event_id').eq('response', 'going').in('event_id', eventList.map((e) => e.id))
      : Promise.resolve({ data: [], error: null }),
    intake ? applicationsWaiting(intake.id) : Promise.resolve(0),
    supabase.from('applicant_assignments').select('applicant_id', { count: 'exact', head: true }).eq('reviewer_id', profileId),
  ])

  return {
    today,
    people,
    projects: projectList,
    myProjects,
    milestones: (milestones.data ?? []) as { project_id: string; status: string }[],
    hoursThisTerm: ((hours.data ?? []) as { hours: number }[]).reduce((n, r) => n + Number(r.hours), 0),
    recentHours: (recentHours.data ?? []) as { id: string; profile_id: string; project_id: string | null; hours: number; created_at: string }[],
    updates: (updates.data ?? []) as { id: string; project_id: string; author_id: string | null; created_at: string }[],
    events: eventList,
    going: (rsvps.data ?? []) as { event_id: string }[],
    overdue: (overdue.data ?? []) as unknown as { id: string; meeting_id: string; meeting: { title: string; held_on: string } | null }[],
    partners: (partners.data ?? []) as { id: string; name: string; next_step: string | null; next_step_due: string; owner_id: string | null }[],
    notes: (notes.data ?? []) as { role_id: string; holder_id: string | null; status: string }[],
    roles: (roles.data ?? []) as { id: string; title: string }[],
    handoverDate: (settings.data as { handover_date: string | null } | null)?.handover_date ?? null,
    files: (files.data ?? []) as { id: string; title: string; uploaded_by: string | null; created_at: string }[],
    nudged: new Set(((nudges.data ?? []) as { project_id: string | null }[]).map((t) => t.project_id)),
    intake,
    waiting,
    assignedToMe: assigned.count ?? 0,
  }
}

type HomeData = Awaited<ReturnType<typeof loadAdminHome>>

export default function AdminHome() {
  const me = useMe()
  const navigate = useNavigate()
  const { data, error, loading, reload } = useAsync(() => loadAdminHome(me.profileId, me.hubYear), [me.profileId, me.hubYear])
  const [search, setSearch] = useState('')
  const [posting, setPosting] = useState(false)
  const [nudgeError, setNudgeError] = useState<string | null>(null)

  function onSearch(e: FormEvent) {
    e.preventDefault()
    const q = search.trim()
    navigate(q ? `/members?q=${encodeURIComponent(q)}` : '/members')
  }

  async function nudge(project: Project) {
    if (!data || !project.owner_id) return
    setNudgeError(null)
    const { error } = await supabase.from('tasks').insert({
      title: `${NUDGE_PREFIX}${project.title}`,
      assignee_id: project.owner_id,
      due_on: addDays(data.today, 3),
      project_id: project.id,
      committee_id: project.committee_id,
      created_by: me.profileId,
    })
    if (error) setNudgeError(friendlyError(error))
    else void reload()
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
        <div className="flex flex-wrap gap-2.5">
          <form onSubmit={onSearch} role="search">
            <label className="flex min-h-11 w-[280px] max-w-full items-center gap-2 rounded-full border border-[#B9C6D8] bg-white px-[18px]">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4A5878" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-4-4" />
              </svg>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search people"
                aria-label="Search people in the hub"
                className="min-w-0 flex-1 border-0 bg-transparent text-[15px] text-navy outline-none"
              />
            </label>
          </form>
          <Button onClick={() => setPosting(true)}>Post project update</Button>
        </div>
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {nudgeError ? <ErrorNote>{nudgeError}</ErrorNote> : null}
      {!data && loading ? <Spinner /> : null}
      <Notices />
      <ApprovalInbox />

      {data ? (
        <>
          <Glance data={data} hubYear={me.hubYear} />
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Attention data={data} onNudge={nudge} />
            <ComingUp data={data} />
            <MyProjects data={data} />
            <Activity data={data} />
          </div>
          <PostUpdateModal
            open={posting}
            onClose={() => setPosting(false)}
            projects={data.projects.filter((p) => p.stage !== 'completed')}
            onPosted={() => {
              setPosting(false)
              void reload()
            }}
          />
        </>
      ) : null}
    </div>
  )
}

function Glance({ data, hubYear }: { data: HomeData; hubYear: string | null }) {
  const active = data.people.filter((p) => ['super_admin', 'admin', 'shaper'].includes(p.workspace_role ?? '') && p.status === 'active').length
  const live = data.projects.filter((p) => LIVE_STAGES.includes(p.stage))
  const behind = live.filter((p) => p.health === 'behind').length
  const number = "font-heading text-[44px] leading-none"

  return (
    <section aria-label="Hub at a glance" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div className="flex flex-col gap-1.5 rounded-card bg-navy p-[22px] text-white">
        <span className="text-sm text-[#C9D6EE]">Active members</span>
        <span className={number}>{active}</span>
        <span className="text-sm text-[#C9D6EE]">{hubYear ? `Hub year ${hubYear}` : 'This hub year'}</span>
      </div>
      <div className="flex flex-col gap-1.5 rounded-card border border-line bg-white p-[22px]">
        <span className="text-sm text-muted">Live projects</span>
        <span className={number}>{live.length}</span>
        {behind ? (
          <span className="text-sm font-semibold text-[#B0154F]">{behind} behind schedule</span>
        ) : (
          <span className="text-sm text-muted">All on track</span>
        )}
      </div>
      <div className="flex flex-col gap-1.5 rounded-card border border-line bg-white p-[22px]">
        <span className="text-sm text-muted">Volunteer hours this term</span>
        <span className={number}>{Math.round(data.hoursThisTerm).toLocaleString('en-GB')}</span>
        <span className="text-sm text-muted">Logged across all projects</span>
      </div>
      <div className="flex flex-col gap-1.5 rounded-card bg-blue p-[22px] text-white">
        <span className="text-sm text-[#DCE8F7]">Applications to review</span>
        <span className={number}>{data.waiting}</span>
        <span className="text-sm text-[#DCE8F7]">
          {data.intake ? `${data.intake.name} closes ${dayMonth(data.intake.closes_on)}` : 'No intake open'}
        </span>
      </div>
    </section>
  )
}

function dueText(due: string, today: string): string {
  const days = daysBetween(today, due)
  if (days < 0) return `overdue since ${shortDayMonth(due)}`
  if (days === 0) return 'due today'
  if (days === 1) return 'due tomorrow'
  if (days < 7) return `due ${weekday(due)}`
  return `due ${dayMonth(due)}`
}

function Attention({ data, onNudge }: { data: HomeData; onNudge: (p: Project) => void }) {
  const me = useMe()
  const name = (id: string | null) => data.people.find((p) => p.id === id)?.full_name ?? 'No owner'
  const items: AttentionItem[] = []

  // Running projects with no update for two weeks or more
  const lastUpdate = new Map<string, string>()
  for (const u of data.updates) if (!lastUpdate.has(u.project_id)) lastUpdate.set(u.project_id, u.created_at)
  for (const p of data.projects.filter((p) => p.stage === 'active')) {
    const last = lastUpdate.get(p.id)
    const days = last ? daysBetween(last.slice(0, 10), data.today) : null
    if (days !== null && days < STALE_AFTER_DAYS) continue
    const weeks = days !== null ? Math.floor(days / 7) : 0
    items.push({
      key: `stale-${p.id}`,
      tone: 'magenta',
      title: days === null ? `${p.title} has no updates yet` : `${p.title} has no update for ${weeks} weeks`,
      detail: `Owner: ${name(p.owner_id)} · ${last ? `Last update ${dayMonth(last)}` : 'Nothing posted'}`,
      action: p.owner_id
        ? { label: data.nudged.has(p.id) ? 'Nudged' : 'Nudge', onClick: () => onNudge(p), done: data.nudged.has(p.id) }
        : { label: 'See projects', to: '/projects' },
    })
  }

  if (data.waiting > 0) {
    items.push({
      key: 'applications',
      tone: 'magenta',
      title: `${data.waiting} ${data.waiting === 1 ? 'application is' : 'applications are'} waiting for a reviewer`,
      detail: data.assignedToMe ? `You are assigned ${data.assignedToMe} of them` : `${data.intake?.name ?? 'Intake'} closes ${dayMonth(data.intake!.closes_on)}`,
      action: { label: 'Review', to: '/recruitment' },
    })
  }

  // My own handover notes that aren't finished
  const done = data.notes.filter((n) => n.status === 'done').length
  for (const n of data.notes.filter((n) => n.holder_id === me.profileId && n.status !== 'done')) {
    const role = data.roles.find((r) => r.id === n.role_id)?.title ?? 'your role'
    const handoverMonth = data.handoverDate ? MONTHS[Number(data.handoverDate.slice(5, 7)) - 1] : null
    items.push({
      key: `handover-${n.role_id}`,
      tone: 'amber',
      title: n.status === 'not_started' ? `Handover note missing for ${role}` : `Handover note for ${role} isn’t finished`,
      detail: `${handoverMonth ? `Due before the ${handoverMonth} handover` : 'Due before handover'} · ${done} of ${data.notes.length} roles done`,
      action: { label: 'Write it', to: '/handover' },
    })
  }

  // Overdue action items, grouped by meeting
  const byMeeting = new Map<string, { title: string; held_on: string; count: number }>()
  for (const t of data.overdue) {
    if (!t.meeting) continue
    const entry = byMeeting.get(t.meeting_id) ?? { ...t.meeting, count: 0 }
    entry.count += 1
    byMeeting.set(t.meeting_id, entry)
  }
  for (const [id, m] of byMeeting) {
    items.push({
      key: `meeting-${id}`,
      tone: 'amber',
      title: `${m.count} action ${m.count === 1 ? 'item' : 'items'} from the ${m.title} ${m.count === 1 ? 'is' : 'are'} overdue`,
      detail: `Meeting held ${dayMonth(m.held_on)}`,
      action: { label: 'Open notes', to: `/meetings?meeting=${id}` },
    })
  }

  // Partner follow-ups due within a week, or overdue (overdue ones in magenta)
  for (const p of data.partners) {
    items.push({
      key: `partner-${p.id}`,
      tone: p.next_step_due < data.today ? 'magenta' : 'blue',
      title: `${p.name}: ${p.next_step ?? 'follow up'}, ${dueText(p.next_step_due, data.today)}`,
      detail: `Partner owner: ${p.owner_id === me.profileId ? 'You' : name(p.owner_id)}`,
      action: { label: 'See partner', to: `/partners?partner=${p.id}` },
    })
  }

  return (
    <Card className="xl:col-span-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[26px]">Needs your attention</h2>
        <span className="text-sm text-muted">
          {items.length} {items.length === 1 ? 'item' : 'items'}
        </span>
      </div>
      {items.length ? (
        <ul className="flex flex-col">
          {items.map((item) => (
            <li key={item.key} className="flex items-center gap-3.5 border-t border-[#E1E7EF] py-3.5">
              <span className="size-2.5 flex-none rounded-full" style={{ background: DOT[item.tone] }} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="text-base font-semibold">{item.title}</div>
                <div className="text-sm text-muted">{item.detail}</div>
              </div>
              {'to' in item.action ? (
                <Link to={item.action.to} className="py-2.5 text-[15px] font-semibold text-blue no-underline hover:text-navy hover:underline">
                  {item.action.label}
                </Link>
              ) : item.action.done ? (
                <span className="py-2.5 text-[15px] font-semibold text-muted" title="An open task to post an update is in their task list">
                  {item.action.label}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={item.action.onClick}
                  title="Adds a task to their list: post an update within 3 days"
                  className="cursor-pointer py-2.5 text-[15px] font-semibold text-blue hover:text-navy hover:underline"
                >
                  {item.action.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-[#E1E7EF] pt-3.5 text-[15px] text-muted">Nothing needs your attention right now.</p>
      )}
    </Card>
  )
}

function ComingUp({ data }: { data: HomeData }) {
  return (
    <Card>
      <h2 className="text-[26px]">Coming up</h2>
      {data.events.length ? (
        data.events.map((e) => {
          const tile = dateTile(e.starts_at)
          const going = data.going.filter((r) => r.event_id === e.id).length
          const place = e.is_online ? 'Online' : e.venue && !e.venue.startsWith('[') ? e.venue : (e.city ?? '')
          return (
            <div key={e.id} className="flex items-start gap-3.5">
              <div className="w-14 flex-none rounded-[14px] bg-page py-2 text-center">
                <div className="text-xs font-bold text-magenta">{tile.month}</div>
                <div className="font-heading text-2xl leading-[1.1]">{tile.day}</div>
              </div>
              <div>
                <div className="text-base font-semibold">{e.title}</div>
                <div className="text-sm text-muted">{[place, going ? `${going} going` : null].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
          )
        })
      ) : (
        <p className="text-[15px] text-muted">No events in the calendar yet.</p>
      )}
      <Link to="/events" className="mt-auto font-bold text-blue no-underline hover:text-navy hover:underline">
        All events
      </Link>
    </Card>
  )
}

function MyProjects({ data }: { data: HomeData }) {
  return (
    <Card className="xl:col-span-2">
      <div className="flex items-center justify-between">
        <h2 className="text-[26px]">My projects</h2>
        <Link to="/projects" className="font-bold text-blue no-underline hover:text-navy hover:underline">
          Project board
        </Link>
      </div>
      {data.myProjects.length ? (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {data.myProjects.map((p) => {
            const pill = projectPill(p.stage, p.health)
            const ms = data.milestones.filter((m) => m.project_id === p.id)
            const pct = ms.length ? (ms.filter((m) => m.status === 'done').length / ms.length) * 100 : 0
            return (
              <Link key={p.id} to={`/projects/${p.id}`} className="flex flex-col overflow-hidden rounded-2xl border border-line text-navy no-underline hover:border-blue">
                <div className="flex h-[120px] items-end bg-navy p-4 text-white">
                  <span className="font-heading text-[28px] leading-none">{p.title}</span>
                </div>
                <div className="flex flex-col gap-2 p-4">
                  <Pill tone={pill.tone}>{pill.label}</Pill>
                  <span className="text-[17px] font-bold">{p.committee?.name ?? 'Hub-wide'}</span>
                  <ProgressBar percent={pct} tone={p.health === 'behind' ? 'magenta' : 'blue'} />
                  <span className="text-sm text-muted">
                    {ms.length ? `${Math.round(pct)}% of milestones` : 'No milestones yet'}
                    {p.next_step ? ` · next: ${p.next_step.charAt(0).toLowerCase()}${p.next_step.slice(1)}` : ''}
                  </span>
                </div>
              </Link>
            )
          })}
        </div>
      ) : (
        <p className="text-[15px] text-muted">You’re not on any running projects.</p>
      )}
    </Card>
  )
}

function Activity({ data }: { data: HomeData }) {
  const name = (id: string | null) => data.people.find((p) => p.id === id)?.full_name ?? 'Someone'
  const project = (id: string | null) => data.projects.find((p) => p.id === id)?.title
  const items = [
    ...data.updates.slice(0, 4).map((u) => ({ at: u.created_at, who: name(u.author_id), what: `posted an update on ${project(u.project_id) ?? 'a project'}` })),
    ...data.recentHours.map((h) => ({
      at: h.created_at,
      who: name(h.profile_id),
      what: `logged ${Number(h.hours)} ${Number(h.hours) === 1 ? 'hour' : 'hours'}${project(h.project_id) ? ` on ${project(h.project_id)}` : ''}`,
    })),
    ...data.files.map((f) => ({ at: f.created_at, who: name(f.uploaded_by), what: `uploaded ${f.title}` })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 4)

  return (
    <section className="flex flex-col gap-3 rounded-card bg-magenta p-6 text-white">
      <h2 className="text-[26px]">Hub activity</h2>
      {items.length ? (
        <ul className="flex flex-col gap-3 text-[15px] leading-[1.45]">
          {items.map((a, i) => (
            <li key={i}>
              <strong>{a.who}</strong> {a.what}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[15px]">Nothing logged yet.</p>
      )}
      <Link to="/impact" className="mt-auto font-bold text-white underline hover:text-white">
        See impact
      </Link>
    </section>
  )
}

function PostUpdateModal({ open, onClose, projects, onPosted }: { open: boolean; onClose: () => void; projects: Project[]; onPosted: () => void }) {
  const me = useMe()
  const [projectId, setProjectId] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!projectId || !body.trim()) return
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('project_updates').insert({ project_id: projectId, author_id: me.profileId, body: body.trim() })
    setBusy(false)
    if (error) return setError(friendlyError(error))
    setBody('')
    setProjectId('')
    onPosted()
  }

  const sorted = [...projects].sort((a, b) => a.title.localeCompare(b.title))
  return (
    <Modal title="Post project update" open={open} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Project">
          {(id) => (
            <select id={id} required value={projectId} onChange={(e) => setProjectId(e.target.value)} className={inputClass}>
              <option value="">Choose a project</option>
              {sorted.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="What moved this week?">
          {(id) => <textarea id={id} required rows={4} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} className={textareaClass} />}
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy}>
            {busy ? 'Posting…' : 'Post update'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}
