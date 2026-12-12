import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMe } from '../../auth/AuthProvider'
import { Avatar, Button, ErrorNote, Pill, ProgressBar, Spinner } from '../../components/ui'
import { canAddSome, isAdmin, isLeadOfAny, type Committee, type Me } from '../../lib/access'
import { addDays, daysBetween, shortDayMonth, todayIso, weekStart } from '../../lib/dates'
import { usePhotoUrls } from '../../lib/photos'
import {
  DESIGN_AREAS,
  FOCUS_AREAS,
  LIVE_STAGES,
  STAGES,
  areaLabel,
  milestoneProgress,
  projectPill,
  type FocusArea,
  type ProjectStage,
} from '../../lib/projects'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import ProjectForm, { type ProjectFields } from './ProjectForm'
import { chipClass, loadCommittees, loadPeople, type Person } from './shared'

// design/Projects.dc.html

type BoardProject = ProjectFields & { created_at: string; owner: Person | null; committee: { name: string } | null }

const STALE_AFTER_DAYS = 14

async function loadBoard(profileId: string) {
  const today = todayIso()
  const [projects, milestones, updates, people, committees, teamOf, taskOn] = await Promise.all([
    supabase
      .from('projects')
      .select(
        'id, title, summary, location, focus_area, stage, health, next_step, next_step_due, committee_id, owner_id, started_on, volunteers_count, budget_amount, created_at, owner:profiles!projects_owner_id_fkey(id, full_name, photo_path), committee:committees(name)',
      )
      .is('deleted_at', null)
      .order('created_at', { ascending: true }),
    supabase.from('project_milestones').select('project_id, status, due_on'),
    supabase
      .from('project_updates')
      .select('project_id, created_at')
      .is('deleted_at', null)
      .gte('created_at', addDays(today, -400))
      .order('created_at', { ascending: false }),
    loadPeople(),
    loadCommittees(),
    // For "Projects I'm on": projects this person is on the team of, or has a task on
    supabase.from('project_members').select('project_id').eq('profile_id', profileId),
    supabase.from('tasks').select('project_id').eq('assignee_id', profileId).not('project_id', 'is', null).is('deleted_at', null),
  ])
  const onProjects = new Set<string>()
  for (const r of must(teamOf) as { project_id: string }[]) onProjects.add(r.project_id)
  for (const r of must(taskOn) as { project_id: string | null }[]) if (r.project_id) onProjects.add(r.project_id)
  return {
    onProjects,
    projects: must(projects) as unknown as BoardProject[],
    milestones: must(milestones) as { project_id: string; status: string; due_on: string | null }[],
    updates: must(updates) as { project_id: string; created_at: string }[],
    people,
    committees: committees as Committee[],
  }
}

type View = 'board' | 'list'
type Scope = 'mine' | 'all'

/** Shapers start on their own projects (their menu says "My projects"); admins and committee leads on every project */
const defaultScope = (me: Me): Scope => (isAdmin(me) || isLeadOfAny(me) ? 'all' : 'mine')

/** The choice is remembered per person, in this browser */
const scopeKey = (profileId: string) => `ags:projects-scope:${profileId}`

function savedScope(me: Me): Scope {
  try {
    const saved = localStorage.getItem(scopeKey(me.profileId))
    if (saved === 'mine' || saved === 'all') return saved
  } catch {
    // Storage blocked: fall back to the default
  }
  return defaultScope(me)
}

export default function ProjectBoard() {
  const me = useMe()
  const navigate = useNavigate()
  const { data, error, loading, reload } = useAsync(() => loadBoard(me.profileId), [me.profileId])
  const [scope, setScopeState] = useState<Scope>(() => savedScope(me))
  const [area, setArea] = useState<FocusArea | 'all'>('all')
  const [view, setView] = useState<View>('board')
  const [adding, setAdding] = useState<ProjectStage | null>(null)
  const canAdd = canAddSome(me, 'projects')

  const photos = usePhotoUrls(data?.projects.map((p) => p.owner?.photo_path) ?? [])

  const areas = useMemo(() => {
    const used = new Set(data?.projects.map((p) => p.focus_area))
    return FOCUS_AREAS.filter((a) => DESIGN_AREAS.includes(a.id) || used.has(a.id))
  }, [data])

  const setScope = (next: Scope) => {
    setScopeState(next)
    try {
      localStorage.setItem(scopeKey(me.profileId), next)
    } catch {
      // Storage blocked: the choice lasts until the page is left
    }
  }

  // Both counts follow the focus area filter
  const inArea = useMemo(() => (data ? data.projects.filter((p) => area === 'all' || p.focus_area === area) : []), [data, area])
  const mineInArea = useMemo(
    () => (data ? inArea.filter((p) => p.owner_id === me.profileId || data.onProjects.has(p.id)) : []),
    [data, inArea, me.profileId],
  )
  const onAnyProject = useMemo(
    () => !!data && data.projects.some((p) => p.owner_id === me.profileId || data.onProjects.has(p.id)),
    [data, me.profileId],
  )
  const shown = scope === 'mine' ? mineInArea : inArea

  const digest = useMemo(() => {
    if (!data) return null
    const today = todayIso()
    const lastWeek = addDays(today, -7)
    const lastUpdate = new Map<string, string>()
    for (const u of data.updates) if (!lastUpdate.has(u.project_id)) lastUpdate.set(u.project_id, u.created_at)
    const stale = data.projects.filter((p) => {
      if (!LIVE_STAGES.includes(p.stage)) return false
      const last = lastUpdate.get(p.id) ?? p.created_at
      return daysBetween(last.slice(0, 10), today) >= STALE_AFTER_DAYS
    }).length
    const live = new Set(data.projects.map((p) => p.id))
    const monday = weekStart(today)
    const sunday = addDays(monday, 6)
    return {
      posted: data.updates.filter((u) => u.created_at.slice(0, 10) > lastWeek).length,
      stale,
      milestonesDue: data.milestones.filter(
        (m) => live.has(m.project_id) && m.status !== 'done' && m.due_on && m.due_on >= monday && m.due_on <= sunday,
      ).length,
    }
  }, [data])

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-[720px] flex-col gap-1.5">
          <span className="text-[15px] text-muted">Projects</span>
          <h1 className="text-[40px] leading-none sm:text-5xl">Project board</h1>
          <p className="mt-1 text-[17px] leading-normal text-[#3C4C75]">
            Every project from idea to report. Each card shows its owner, status and next step, so stalled work is visible within a week.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link
            to="/knowledge?folder=templates"
            className="inline-flex min-h-11 items-center rounded-full border border-[#B9C6D8] bg-white px-5 text-[15px] font-semibold text-navy no-underline hover:bg-page hover:no-underline"
          >
            Templates
          </Link>
          {canAdd ? <Button onClick={() => setAdding('idea')}>New project</Button> : null}
        </div>
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {!data && loading ? <Spinner /> : null}

      {data ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label="Whose projects" className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={scope === 'mine'} onClick={() => setScope('mine')} className={chipClass(scope === 'mine')}>
                  Projects I'm on ({mineInArea.length})
                </button>
                <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')} className={chipClass(scope === 'all')}>
                  All projects ({inArea.length})
                </button>
              </div>
              <span aria-hidden="true" className="mx-1 hidden h-6 w-px bg-line sm:block" />
              <div role="group" aria-label="Filter by focus area" className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={area === 'all'} onClick={() => setArea('all')} className={chipClass(area === 'all')}>
                  All areas
                </button>
                {areas.map((a) => (
                  <button key={a.id} type="button" aria-pressed={area === a.id} onClick={() => setArea(a.id)} className={chipClass(area === a.id)}>
                    {a.label}
                  </button>
                ))}
              </div>
            </div>
            <div role="group" aria-label="View" className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={view === 'board'} onClick={() => setView('board')} className={chipClass(view === 'board')}>
                Board
              </button>
              <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')} className={chipClass(view === 'list')}>
                List
              </button>
              <button type="button" disabled title="Coming soon" className={chipClass(false)}>
                Timeline
              </button>
            </div>
          </div>

          {scope === 'mine' && !shown.length ? (
            <section className="flex flex-col items-start gap-2 rounded-card border border-line bg-white p-6">
              <h2 className="text-[22px]">{onAnyProject ? `None of your projects are in ${areaLabel(area)}` : "You're not on any projects yet"}</h2>
              <p className="text-[15px] text-muted">
                {onAnyProject
                  ? 'Pick another area, or see every project in this one.'
                  : 'Projects show here once you own one, join a team or get a task.'}
              </p>
              <Button variant="secondary" className="mt-1" onClick={() => setScope('all')}>
                Show all projects
              </Button>
            </section>
          ) : view === 'board' ? (
            <div className="overflow-x-auto pb-1.5">
              <div className="grid min-w-[1240px] grid-cols-5 gap-4">
                {STAGES.map((stage) => {
                  const cards = shown.filter((p) => p.stage === stage.id)
                  return (
                    <div key={stage.id} className="flex flex-col gap-3 rounded-card bg-[#DDE4EC] p-3.5">
                      <div className="flex items-center justify-between px-1 py-0.5">
                        <h2 className="text-xl">{stage.column}</h2>
                        <span className="text-sm font-bold text-[#3C4C75]">{cards.length}</span>
                      </div>
                      {cards.map((p) => (
                        <ProjectCard key={p.id} project={p} milestones={data.milestones} photo={p.owner?.photo_path ? photos[p.owner.photo_path] : null} />
                      ))}
                      {canAdd ? (
                        <button
                          type="button"
                          onClick={() => setAdding(stage.id)}
                          className="min-h-11 cursor-pointer rounded-[14px] border border-dashed border-[#8C9BB5] bg-transparent text-[15px] font-semibold text-nav hover:bg-white/60"
                        >
                          Add project
                        </button>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>
          ) : (
            <ProjectList projects={shown} milestones={data.milestones} />
          )}

          {digest ? (
            <section className="flex flex-col gap-3.5 rounded-card border border-line bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[26px]">Weekly digest</h2>
                <span className="text-sm text-muted">The last 7 days, as of today</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-[14px] bg-page p-4">
                  <div className="font-heading text-[32px]">{digest.posted}</div>
                  <div className="text-sm text-[#3C4C75]">{digest.posted === 1 ? 'update' : 'updates'} posted last week</div>
                </div>
                <div className={`rounded-[14px] p-4 ${digest.stale ? 'bg-[#FCE4EE]' : 'bg-page'}`}>
                  <div className={`font-heading text-[32px] ${digest.stale ? 'text-[#A30D4C]' : ''}`}>{digest.stale}</div>
                  <div className="text-sm text-[#3C4C75]">
                    {digest.stale === 1 ? 'project' : 'projects'} with no update for {STALE_AFTER_DAYS}+ days
                  </div>
                </div>
                <div className="rounded-[14px] bg-page p-4">
                  <div className="font-heading text-[32px]">{digest.milestonesDue}</div>
                  <div className="text-sm text-[#3C4C75]">{digest.milestonesDue === 1 ? 'milestone' : 'milestones'} due this week</div>
                </div>
              </div>
            </section>
          ) : null}

          {adding ? (
            <ProjectForm
              open
              project={null}
              stage={adding}
              people={data.people}
              committees={data.committees}
              onClose={() => setAdding(null)}
              onSaved={(id) => {
                void reload()
                navigate(`/projects/${id}`)
              }}
            />
          ) : null}
        </>
      ) : null}
    </div>
  )
}

function nextLine(p: BoardProject): string | null {
  if (!p.next_step) return null
  return `Next: ${p.next_step.charAt(0).toLowerCase()}${p.next_step.slice(1)}${p.next_step_due ? `, ${shortDayMonth(p.next_step_due)}` : ''}`
}

function ProjectCard({ project: p, milestones, photo }: { project: BoardProject; milestones: { project_id: string; status: string }[]; photo: string | null }) {
  const pill = projectPill(p.stage, p.health)
  const pct = milestoneProgress(milestones.filter((m) => m.project_id === p.id))
  const showBar = LIVE_STAGES.includes(p.stage)
  const next = nextLine(p)
  return (
    <Link
      to={`/projects/${p.id}`}
      className="flex flex-col gap-2.5 rounded-2xl border border-line bg-white p-4 text-navy no-underline hover:border-blue hover:text-navy hover:no-underline"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-muted">{areaLabel(p.focus_area)}</span>
        <Pill tone={pill.tone} className="self-center">
          {pill.label}
        </Pill>
      </div>
      <span className="text-[17px] font-bold leading-tight">{p.title}</span>
      {showBar ? <ProgressBar percent={pct ?? 0} height={6} tone={p.health === 'behind' ? 'magenta' : 'blue'} /> : null}
      {next ? <span className="text-sm leading-snug text-[#3C4C75]">{next}</span> : null}
      <div className="flex items-center gap-2 text-sm text-muted">
        {p.owner ? (
          <>
            <Avatar name={p.owner.full_name} url={photo} size={28} />
            <span>{p.owner.full_name}</span>
          </>
        ) : (
          <span>{p.stage === 'idea' ? 'No proposer named' : 'No owner yet'}</span>
        )}
      </div>
    </Link>
  )
}

function ProjectList({ projects, milestones }: { projects: BoardProject[]; milestones: { project_id: string; status: string }[] }) {
  if (!projects.length) return <p className="text-[15px] text-muted">No projects in this area yet.</p>
  const order = (s: ProjectStage) => STAGES.findIndex((x) => x.id === s)
  const sorted = [...projects].sort((a, b) => order(a.stage) - order(b.stage) || a.title.localeCompare(b.title))
  return (
    <div className="overflow-x-auto">
      <table className="data-table min-w-[860px]">
        <thead>
          <tr>
            <th scope="col" style={{ width: '28%' }}>Project</th>
            <th scope="col" style={{ width: '12%' }}>Area</th>
            <th scope="col" style={{ width: '12%' }}>Status</th>
            <th scope="col" style={{ width: '14%' }}>Milestones</th>
            <th scope="col" style={{ width: '18%' }}>Next step</th>
            <th scope="col" style={{ width: '16%' }}>Owner</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((p) => {
            const pill = projectPill(p.stage, p.health)
            const pct = milestoneProgress(milestones.filter((m) => m.project_id === p.id))
            return (
              <tr key={p.id}>
                <th scope="row" className="font-semibold">
                  <Link to={`/projects/${p.id}`}>{p.title}</Link>
                </th>
                <td>{areaLabel(p.focus_area)}</td>
                <td>
                  <Pill tone={pill.tone}>{pill.label}</Pill>
                </td>
                <td>{pct === null ? '—' : `${Math.round(pct)}% done`}</td>
                <td>{p.next_step ? `${p.next_step}${p.next_step_due ? `, ${shortDayMonth(p.next_step_due)}` : ''}` : '—'}</td>
                <td>{p.owner?.full_name ?? '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
