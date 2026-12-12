import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMe } from '../../auth/AuthProvider'
import { Avatar, Button, Card, ErrorNote, Field, Modal, Pill, Spinner, friendlyError, inputClass, textareaClass } from '../../components/ui'
import { canVerifyImpact, firstName, type Committee } from '../../lib/access'
import { daysBetween, looseDate, monthYear, timeAgo, todayIso } from '../../lib/dates'
import { usePhotoUrls } from '../../lib/photos'
import {
  areaLabel,
  canAddImpact,
  canEditImpact,
  canEditProject,
  canEditUpdate,
  canManagePlan,
  canPostUpdate,
  canTask,
  canTrashImpact,
  canTrashProject,
  canTrashUpdate,
  isProjectMember,
  naira,
  stageLabel,
  STAGES,
} from '../../lib/projects'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import ImpactForm, { IMPACT_COLUMNS, impactStatus, openProof, verifyImpact, type ImpactRow } from './ImpactForm'
import ProjectForm, { type ProjectFields } from './ProjectForm'
import { ConfirmTrash, LinkButton, loadCommittees, loadPeople, selectClass, type Person } from './shared'

// design/ProjectDetail.dc.html

type Project = ProjectFields & {
  spent_amount: number
  created_at: string
  owner: Person | null
  committee: { name: string } | null
}
type TeamRow = { profile_id: string; part: string | null; profile: Person | null }
type Update = { id: string; body: string; is_blocker: boolean; author_id: string | null; created_at: string; author: Person | null }
type Milestone = { id: string; title: string; due_on: string | null; status: 'planned' | 'next' | 'done'; sort_order: number }
type Task = { id: string; title: string; assignee_id: string | null; due_on: string | null; status: string; committee_id: string | null; created_by: string | null }

async function loadProject(id: string) {
  const project = await supabase
    .from('projects')
    .select(
      'id, title, summary, location, focus_area, stage, health, next_step, next_step_due, committee_id, owner_id, started_on, volunteers_count, budget_amount, spent_amount, created_at, owner:profiles!projects_owner_id_fkey(id, full_name, photo_path), committee:committees(name)',
    )
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()
  if (project.error) throw project.error
  if (!project.data) return null

  const [team, updates, milestones, tasks, impact, people, committees] = await Promise.all([
    supabase.from('project_members').select('profile_id, part, profile:profiles!project_members_profile_id_fkey(id, full_name, photo_path)').eq('project_id', id),
    supabase
      .from('project_updates')
      .select('id, body, is_blocker, author_id, created_at, author:profiles!project_updates_author_id_fkey(id, full_name, photo_path)')
      .eq('project_id', id)
      .is('deleted_at', null)
      .order('created_at', { ascending: false }),
    supabase.from('project_milestones').select('id, title, due_on, status, sort_order').eq('project_id', id).order('sort_order').order('due_on'),
    supabase
      .from('tasks')
      .select('id, title, assignee_id, due_on, status, committee_id, created_by')
      .eq('project_id', id)
      .eq('status', 'open')
      .is('deleted_at', null)
      .order('due_on', { ascending: true, nullsFirst: false })
      .order('created_at'),
    supabase.from('impact_measures').select(IMPACT_COLUMNS).eq('project_id', id).is('deleted_at', null).order('measured_on'),
    loadPeople(),
    loadCommittees(),
  ])

  return {
    project: project.data as unknown as Project,
    team: (must(team) as unknown as TeamRow[]).filter((t) => t.profile),
    updates: must(updates) as unknown as Update[],
    milestones: must(milestones) as Milestone[],
    tasks: must(tasks) as Task[],
    impact: must(impact) as ImpactRow[],
    people,
    committees: committees as Committee[],
  }
}

type Data = NonNullable<Awaited<ReturnType<typeof loadProject>>>

const MILESTONE_TONE = { done: 'green', next: 'amber', planned: 'grey' } as const
const MILESTONE_LABEL = { done: 'Done', next: 'Next', planned: 'Planned' }

export default function ProjectDetail() {
  const { id = '' } = useParams()
  const { data, error, loading, reload } = useAsync(() => loadProject(id), [id])

  if (error) return <ErrorNote>{error}</ErrorNote>
  if (!data && loading) return <Spinner />
  if (!data) {
    return (
      <div className="flex flex-col gap-4">
        <nav aria-label="Breadcrumb" className="text-[15px] text-muted">
          <Link to="/projects">Projects</Link>
        </nav>
        <h1 className="text-4xl leading-none sm:text-5xl">Project not found</h1>
        <p className="text-[15px] text-muted">It may have been moved to the trash, or the link is wrong.</p>
      </div>
    )
  }
  return <ProjectView data={data} reload={reload} />
}

function ProjectView({ data, reload }: { data: Data; reload: () => Promise<void> }) {
  const me = useMe()
  const navigate = useNavigate()
  const { project: p, team } = data
  const teamIds = team.map((t) => t.profile_id)
  const [editing, setEditing] = useState(false)
  const [trashing, setTrashing] = useState(false)
  const [managingTeam, setManagingTeam] = useState(false)

  const photos = usePhotoUrls([
    p.owner?.photo_path,
    ...team.map((t) => t.profile?.photo_path),
    ...data.updates.map((u) => u.author?.photo_path),
  ])

  const statusPills = [
    { label: areaLabel(p.focus_area), tone: 'blue' as const },
    { label: stageLabel(p.stage), tone: STAGES.find((s) => s.id === p.stage)?.tone ?? ('grey' as const) },
    ...(p.stage === 'planning' || p.stage === 'active'
      ? [p.health === 'behind' ? { label: 'Behind', tone: 'magenta' as const } : p.health === 'on_track' ? { label: 'On track', tone: 'green' as const } : null]
      : []),
  ].filter((x): x is { label: string; tone: 'blue' | 'green' | 'magenta' | 'grey' | 'amber' } => !!x)

  // Owner first, then the rest of the team
  const faces: Person[] = [...(p.owner ? [p.owner] : []), ...team.map((t) => t.profile!).filter((x) => x.id !== p.owner_id)]
  const moreVolunteers = Math.max(0, p.volunteers_count - faces.length)

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Breadcrumb" className="text-[15px] text-muted">
        <Link to="/projects">Projects</Link> / {p.title}
      </nav>

      <section className="grid grid-cols-1 overflow-hidden rounded-card border border-line bg-white md:grid-cols-5">
        <div className="flex min-h-[200px] flex-col justify-end gap-2 bg-navy p-7 text-white md:col-span-2 md:min-h-[260px]">
          <span className="text-[15px] text-[#C9D6EE]">{p.committee?.name ?? 'Hub-wide'}</span>
          <span className="font-heading text-[34px] leading-none">{areaLabel(p.focus_area)}</span>
        </div>
        <div className="flex flex-col gap-3.5 p-7 md:col-span-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {statusPills.map((s) => (
                <Pill key={s.label} tone={s.tone}>
                  {s.label}
                </Pill>
              ))}
            </div>
            <div className="flex flex-wrap gap-3">
              {canEditProject(me, p) ? <LinkButton onClick={() => setEditing(true)}>Edit project</LinkButton> : null}
              {canTrashProject(me, p) ? (
                <LinkButton danger onClick={() => setTrashing(true)}>
                  Delete
                </LinkButton>
              ) : null}
            </div>
          </div>
          <h1 className="text-[34px] leading-none sm:text-[40px]">{p.title}</h1>
          {p.summary ? <p className="text-base leading-normal text-[#3C4C75]">{p.summary}</p> : null}
          <div className="grid grid-cols-2 gap-3 text-[15px] lg:grid-cols-4">
            <div>
              <div className="text-[13px] text-muted">{p.stage === 'idea' ? 'Proposer' : 'Owner'}</div>
              <strong>{p.owner?.full_name ?? 'Not named yet'}</strong>
            </div>
            <div>
              <div className="text-[13px] text-muted">Started</div>
              <strong>{p.started_on ? looseDate(p.started_on) : 'Not yet'}</strong>
            </div>
            <div>
              <div className="text-[13px] text-muted">Volunteers</div>
              <strong>{p.volunteers_count}</strong>
            </div>
            <div>
              <div className="text-[13px] text-muted">Budget used</div>
              <strong>{p.budget_amount != null ? `${naira(p.spent_amount)} of ${naira(p.budget_amount)}` : 'No budget set'}</strong>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {faces.length ? (
              <div className="flex pl-2">
                {faces.slice(0, 6).map((f) => (
                  <span key={f.id} className="-ml-2 rounded-full border-2 border-white" title={f.full_name}>
                    <Avatar name={f.full_name} url={f.photo_path ? photos[f.photo_path] : null} size={36} />
                  </span>
                ))}
              </div>
            ) : null}
            <span className="text-sm text-muted">
              {faces.length ? (moreVolunteers ? `+ ${moreVolunteers} volunteers` : `${faces.length} on the team`) : 'No team yet'}
            </span>
            <LinkButton onClick={() => setManagingTeam(true)}>{canManagePlan(me, p) ? 'Manage team' : 'See team'}</LinkButton>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Updates data={data} teamIds={teamIds} photos={photos} reload={reload} />
        <Milestones data={data} reload={reload} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ImpactLog data={data} teamIds={teamIds} reload={reload} />
        <Tasks data={data} reload={reload} />
      </div>

      {editing ? (
        <ProjectForm
          open
          project={p}
          people={data.people}
          committees={data.committees}
          onClose={() => setEditing(false)}
          onSaved={() => void reload()}
        />
      ) : null}
      <ConfirmTrash
        open={trashing}
        what={`“${p.title}”`}
        table="projects"
        id={p.id}
        onClose={() => setTrashing(false)}
        onDone={() => navigate('/projects')}
      />
      {managingTeam ? <TeamModal data={data} photos={photos} onClose={() => setManagingTeam(false)} reload={reload} /> : null}
    </div>
  )
}

// ---------------------------------------------------------------------
// Weekly updates
// ---------------------------------------------------------------------

function Updates({ data, teamIds, photos, reload }: { data: Data; teamIds: string[]; photos: Record<string, string>; reload: () => Promise<void> }) {
  const me = useMe()
  const p = data.project
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Update | null>(null)
  const [trashing, setTrashing] = useState<Update | null>(null)
  const canPost = canPostUpdate(me, p, teamIds)

  const last = data.updates[0]?.created_at
  const age = last ? daysBetween(last.slice(0, 10), todayIso()) : null

  async function post(isBlocker: boolean) {
    if (!body.trim()) {
      setError('Write a line or two first.')
      return
    }
    setBusy(true)
    setError(null)
    const { error } = await supabase
      .from('project_updates')
      .insert({ project_id: p.id, author_id: me.profileId, body: body.trim(), is_blocker: isBlocker })
    setBusy(false)
    if (error) {
      setError(friendlyError(error))
      return
    }
    setBody('')
    void reload()
  }

  return (
    <Card className="xl:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[26px]">Weekly updates</h2>
        {last ? (
          <span className={`text-sm font-semibold ${age !== null && age >= 14 ? 'text-[#A30D4C]' : 'text-[#0E6B3A]'}`}>Updated {timeAgo(last)}</span>
        ) : (
          <span className="text-sm font-semibold text-muted">No updates yet</span>
        )}
      </div>
      {canPost ? (
        <>
          <Field label="What moved this week?">
            {(id) => (
              <textarea
                id={id}
                rows={3}
                maxLength={4000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="One or two lines: done, next, blocked"
                className={`${textareaClass} resize-y`}
              />
            )}
          </Field>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <div className="flex flex-wrap gap-2.5">
            <Button onClick={() => post(false)} disabled={busy}>
              {busy ? 'Posting…' : 'Post update'}
            </Button>
            <Button variant="secondary" onClick={() => post(true)} disabled={busy}>
              Flag a blocker
            </Button>
          </div>
        </>
      ) : isProjectMember(me, p, teamIds) ? null : (
        <p className="text-sm text-muted">The project team posts updates here.</p>
      )}
      {data.updates.map((u) => (
        <div key={u.id} className="flex gap-3 border-t border-[#E1E7EF] pt-3.5">
          <Avatar name={u.author?.full_name ?? 'Former member'} url={u.author?.photo_path ? photos[u.author.photo_path] : null} size={36} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <strong>{u.author?.full_name ?? 'Former member'}</strong>
              <span className="text-muted">· {timeAgo(u.created_at)}</span>
              {u.is_blocker ? <Pill tone="magenta">Blocker</Pill> : null}
              <span className="ml-auto flex gap-3">
                {canEditUpdate(me, p, u.author_id) ? <LinkButton onClick={() => setEditing(u)}>Edit</LinkButton> : null}
                {canTrashUpdate(me, p, u.author_id) ? (
                  <LinkButton danger onClick={() => setTrashing(u)}>
                    Delete
                  </LinkButton>
                ) : null}
              </span>
            </div>
            <p className="whitespace-pre-line text-[15px] leading-normal text-nav">{u.body}</p>
          </div>
        </div>
      ))}
      {editing ? <EditUpdate update={editing} onClose={() => setEditing(null)} onSaved={() => void reload()} /> : null}
      <ConfirmTrash open={!!trashing} what="this update" table="project_updates" id={trashing?.id ?? null} onClose={() => setTrashing(null)} onDone={() => void reload()} />
    </Card>
  )
}

function EditUpdate({ update, onClose, onSaved }: { update: Update; onClose: () => void; onSaved: () => void }) {
  const [body, setBody] = useState(update.body)
  const [blocker, setBlocker] = useState(update.is_blocker)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.from('project_updates').update({ body: body.trim(), is_blocker: blocker }).eq('id', update.id)
    setBusy(false)
    if (error) return setError(friendlyError(error))
    onSaved()
    onClose()
  }

  return (
    <Modal title="Edit update" open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Update">
          {(id) => <textarea id={id} required rows={4} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} className={textareaClass} />}
        </Field>
        <label className="flex items-center gap-3 text-[15px]">
          <input type="checkbox" checked={blocker} onChange={(e) => setBlocker(e.target.checked)} className="size-5 accent-blue" />
          This is a blocker
        </label>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------
// Milestones (no trash column: removing one is permanent)
// ---------------------------------------------------------------------

function Milestones({ data, reload }: { data: Data; reload: () => Promise<void> }) {
  const me = useMe()
  const canManage = canManagePlan(me, data.project)
  const [editing, setEditing] = useState<Milestone | 'new' | null>(null)

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[26px]">Milestones</h2>
        {canManage ? <LinkButton onClick={() => setEditing('new')}>Add</LinkButton> : null}
      </div>
      {data.milestones.length ? (
        data.milestones.map((m) => {
          const inner = (
            <>
              <span className="flex-1 text-[15px] font-semibold">{m.title}</span>
              <span className="text-sm text-muted">{m.due_on ? looseDate(m.due_on) : 'No date'}</span>
              <Pill tone={MILESTONE_TONE[m.status]} className="self-center">
                {MILESTONE_LABEL[m.status]}
              </Pill>
            </>
          )
          return canManage ? (
            <button
              key={m.id}
              type="button"
              onClick={() => setEditing(m)}
              aria-label={`Edit milestone ${m.title}`}
              className="flex cursor-pointer items-center gap-3 border-t border-[#E1E7EF] py-2.5 text-left text-navy hover:bg-page"
            >
              {inner}
            </button>
          ) : (
            <div key={m.id} className="flex items-center gap-3 border-t border-[#E1E7EF] py-2.5">
              {inner}
            </div>
          )
        })
      ) : (
        <p className="text-[15px] text-muted">No milestones yet.</p>
      )}
      {editing ? (
        <MilestoneForm
          projectId={data.project.id}
          milestone={editing === 'new' ? null : editing}
          nextOrder={(data.milestones.at(-1)?.sort_order ?? 0) + 1}
          onClose={() => setEditing(null)}
          onSaved={() => void reload()}
        />
      ) : null}
    </Card>
  )
}

function MilestoneForm({
  projectId,
  milestone,
  nextOrder,
  onClose,
  onSaved,
}: {
  projectId: string
  milestone: Milestone | null
  nextOrder: number
  onClose: () => void
  onSaved: () => void
}) {
  const [title, setTitle] = useState(milestone?.title ?? '')
  const [due, setDue] = useState(milestone?.due_on ?? '')
  const [status, setStatus] = useState<Milestone['status']>(milestone?.status ?? 'planned')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(op: () => PromiseLike<{ error: unknown }>) {
    setBusy(true)
    setError(null)
    const { error } = await op()
    setBusy(false)
    if (error) return setError(friendlyError(error))
    onSaved()
    onClose()
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const fields = { title: title.trim(), due_on: due || null, status }
    void run(() =>
      milestone
        ? supabase.from('project_milestones').update(fields).eq('id', milestone.id)
        : supabase.from('project_milestones').insert({ ...fields, project_id: projectId, sort_order: nextOrder }),
    )
  }

  return (
    <Modal title={milestone ? 'Edit milestone' : 'Add a milestone'} open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Milestone">
          {(id) => <input id={id} required value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />}
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Due" hint="For a month only, pick the 1st">
            {(id) => <input id={id} type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Status">
            {(id) => (
              <select id={id} value={status} onChange={(e) => setStatus(e.target.value as Milestone['status'])} className={selectClass}>
                <option value="planned">Planned</option>
                <option value="next">Next</option>
                <option value="done">Done</option>
              </select>
            )}
          </Field>
        </div>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {confirmRemove && milestone ? (
          <div className="flex flex-col gap-3 rounded-2xl bg-[#FCE4EE] p-4">
            <p className="text-[15px] text-[#A30D4C]">Milestones don’t go to the trash. Removing this one can’t be undone.</p>
            <div className="flex flex-wrap gap-2.5">
              <Button disabled={busy} onClick={() => void run(() => supabase.from('project_milestones').delete().eq('id', milestone.id))}>
                Remove for good
              </Button>
              <Button variant="secondary" onClick={() => setConfirmRemove(false)}>
                Keep it
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            {milestone ? (
              <span className="ml-auto">
                <LinkButton danger onClick={() => setConfirmRemove(true)}>
                  Remove milestone
                </LinkButton>
              </span>
            ) : null}
          </div>
        )}
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------
// Impact log
// ---------------------------------------------------------------------

function ImpactLog({ data, teamIds, reload }: { data: Data; teamIds: string[]; reload: () => Promise<void> }) {
  const me = useMe()
  const p = data.project
  const verifier = canVerifyImpact(me)
  const [editing, setEditing] = useState<ImpactRow | 'new' | null>(null)
  const [trashing, setTrashing] = useState<ImpactRow | null>(null)
  const [error, setError] = useState<string | null>(null)
  const canAdd = canAddImpact(me, p, teamIds)
  const anyActions = data.impact.some((r) => canEditImpact(me, p, r.created_by) || canTrashImpact(me, p, r.created_by)) || verifier

  async function verify(id: string) {
    setError(null)
    try {
      await verifyImpact(id)
      void reload()
    } catch (e) {
      setError(friendlyError(e))
    }
  }

  return (
    <div className="flex flex-col gap-3 xl:col-span-2">
      <h2 className="text-[26px]">Impact log</h2>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {data.impact.length ? (
        <div className="overflow-x-auto">
          <table className="data-table min-w-[520px]">
            <thead>
              <tr>
                <th scope="col" style={{ width: '18%' }}>Date</th>
                <th scope="col">Measure</th>
                <th scope="col" style={{ width: '16%' }}>Value</th>
                <th scope="col" style={{ width: '16%' }}>Proof</th>
                {anyActions ? (
                  <th scope="col" style={{ width: '20%' }}>
                    <span className="sr-only">Actions</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {data.impact.map((r) => {
                const st = impactStatus[r.status]
                return (
                  <tr key={r.id}>
                    <td>{monthYear(r.measured_on)}</td>
                    <td>
                      <div className="flex flex-col gap-1">
                        <span>{r.measure}</span>
                        {r.status !== 'verified' ? <Pill tone={st.tone}>{st.label}</Pill> : null}
                      </div>
                    </td>
                    <td>
                      <strong>{r.value_text ?? '—'}</strong>
                    </td>
                    <td>
                      {r.proof_path ? (
                        <button type="button" onClick={() => void openProof(r.proof_path!)} className="cursor-pointer font-semibold text-blue hover:text-navy hover:underline">
                          {r.proof_label || 'Proof'}
                        </button>
                      ) : (
                        <span className="text-muted">{r.proof_label || '—'}</span>
                      )}
                    </td>
                    {anyActions ? (
                      <td>
                        <div className="flex flex-wrap gap-x-3">
                          {verifier && r.status === 'submitted' ? <LinkButton onClick={() => void verify(r.id)}>Verify</LinkButton> : null}
                          {canEditImpact(me, p, r.created_by) ? <LinkButton onClick={() => setEditing(r)}>Edit</LinkButton> : null}
                          {canTrashImpact(me, p, r.created_by) ? (
                            <LinkButton danger onClick={() => setTrashing(r)}>
                              Delete
                            </LinkButton>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-[15px] text-muted">No results logged yet.</p>
      )}
      {canAdd ? (
        <button type="button" onClick={() => setEditing('new')} className="cursor-pointer self-start font-bold text-blue hover:text-navy hover:underline">
          Add a measure
        </button>
      ) : null}
      {editing ? (
        <ImpactForm open projectId={p.id} row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => void reload()} />
      ) : null}
      <ConfirmTrash open={!!trashing} what="this measure" table="impact_measures" id={trashing?.id ?? null} onClose={() => setTrashing(null)} onDone={() => void reload()} />
    </div>
  )
}

// ---------------------------------------------------------------------
// Open tasks
// ---------------------------------------------------------------------

function Tasks({ data, reload }: { data: Data; reload: () => Promise<void> }) {
  const me = useMe()
  const p = data.project
  const [adding, setAdding] = useState(false)
  const [trashing, setTrashing] = useState<Task | null>(null)
  const [error, setError] = useState<string | null>(null)
  const names = new Map(data.people.map((x) => [x.id, x.full_name]))
  // A Shaper with only "own" rights can add tasks for themselves; leads and editors for anyone
  const canAddAny = canTask(me, p, 'add', { assignee_id: null })
  const canAddOwn = canTask(me, p, 'add', { assignee_id: me.profileId })

  async function complete(t: Task) {
    setError(null)
    const { error } = await supabase.from('tasks').update({ status: 'done' }).eq('id', t.id)
    if (error) return setError(friendlyError(error))
    void reload()
  }

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[26px]">Open tasks</h2>
        {canAddAny || canAddOwn ? <LinkButton onClick={() => setAdding(true)}>Add</LinkButton> : null}
      </div>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {data.tasks.length ? (
        data.tasks.map((t) => {
          const canUpdate = canTask(me, p, 'update', t)
          const canTrash = canTask(me, p, 'delete', t)
          return (
            <div key={t.id} className="flex items-center gap-3 border-t border-[#E1E7EF] py-2.5 text-[15px]">
              {canUpdate ? (
                <button
                  type="button"
                  onClick={() => void complete(t)}
                  aria-label={`Mark “${t.title}” done`}
                  className="size-5 flex-none cursor-pointer rounded-md border-2 border-blue hover:bg-[#DCE8F7]"
                />
              ) : (
                <span className="size-5 flex-none rounded-md border-2 border-blue" aria-hidden="true" />
              )}
              <span className="flex flex-1 flex-col">
                <span>{t.title}</span>
                {t.due_on ? <span className="text-[13px] text-muted">Due {looseDate(t.due_on)}</span> : null}
              </span>
              <span className="text-sm text-muted">{t.assignee_id ? firstName(names.get(t.assignee_id) ?? '') || '—' : 'Unassigned'}</span>
              {canTrash ? (
                <button
                  type="button"
                  onClick={() => setTrashing(t)}
                  aria-label={`Delete task “${t.title}”`}
                  className="flex size-8 flex-none cursor-pointer items-center justify-center rounded-full text-muted hover:bg-[#FCE4EE] hover:text-[#A30D4C]"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              ) : null}
            </div>
          )
        })
      ) : (
        <p className="text-[15px] text-muted">No open tasks.</p>
      )}
      {adding ? (
        <TaskForm
          projectId={p.id}
          people={canAddAny ? data.people : data.people.filter((x) => x.id === me.profileId)}
          allowUnassigned={canAddAny}
          onClose={() => setAdding(false)}
          onSaved={() => void reload()}
        />
      ) : null}
      <ConfirmTrash open={!!trashing} what="this task" table="tasks" id={trashing?.id ?? null} onClose={() => setTrashing(null)} onDone={() => void reload()} />
    </Card>
  )
}

function TaskForm({
  projectId,
  people,
  allowUnassigned,
  onClose,
  onSaved,
}: {
  projectId: string
  people: Person[]
  allowUnassigned: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const me = useMe()
  const [title, setTitle] = useState('')
  const [assignee, setAssignee] = useState<string>(allowUnassigned ? '' : me.profileId)
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.from('tasks').insert({
      title: title.trim(),
      project_id: projectId,
      assignee_id: assignee || null,
      due_on: due || null,
      created_by: me.profileId,
    })
    setBusy(false)
    if (error) return setError(friendlyError(error))
    onSaved()
    onClose()
  }

  return (
    <Modal title="Add a task" open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Task">
          {(id) => <input id={id} required maxLength={500} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />}
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Who">
            {(id) => (
              <select id={id} value={assignee} onChange={(e) => setAssignee(e.target.value)} className={selectClass}>
                {allowUnassigned ? <option value="">Unassigned</option> : null}
                {people.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.full_name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Due">
            {(id) => <input id={id} type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inputClass} />}
          </Field>
        </div>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy}>
            {busy ? 'Adding…' : 'Add task'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------
// Team
// ---------------------------------------------------------------------

function TeamModal({ data, photos, onClose, reload }: { data: Data; photos: Record<string, string>; onClose: () => void; reload: () => Promise<void> }) {
  const me = useMe()
  const p = data.project
  const canManage = canManagePlan(me, p)
  const [adding, setAdding] = useState('')
  const [part, setPart] = useState('')
  const [parts, setParts] = useState<Record<string, string>>(() => Object.fromEntries(data.team.map((t) => [t.profile_id, t.part ?? ''])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const onTeam = new Set(data.team.map((t) => t.profile_id))
  const choices = data.people.filter((x) => !onTeam.has(x.id))

  async function run(op: () => PromiseLike<{ error: unknown }>) {
    setBusy(true)
    setError(null)
    const { error } = await op()
    setBusy(false)
    if (error) {
      setError(friendlyError(error))
      return false
    }
    void reload()
    return true
  }

  return (
    <Modal title="Project team" open onClose={onClose}>
      <div className="flex flex-col gap-3">
        {p.owner ? (
          <div className="flex items-center gap-3">
            <Avatar name={p.owner.full_name} url={p.owner.photo_path ? photos[p.owner.photo_path] : null} size={36} />
            <span className="flex-1 text-[15px]">
              <strong>{p.owner.full_name}</strong> <span className="text-muted">· {p.stage === 'idea' ? 'proposer' : 'owner'}</span>
            </span>
          </div>
        ) : null}
        {data.team.map((t) => {
          const mine = t.profile_id === me.profileId
          const editable = canManage || mine
          return (
            <div key={t.profile_id} className="flex flex-col gap-2 border-t border-[#E1E7EF] pt-3">
              <div className="flex items-center gap-3">
                <Avatar name={t.profile!.full_name} url={t.profile!.photo_path ? photos[t.profile!.photo_path] : null} size={36} />
                <strong className="flex-1 text-[15px]">{t.profile!.full_name}</strong>
                {canManage ? (
                  <LinkButton
                    danger
                    onClick={() => void run(() => supabase.from('project_members').delete().eq('project_id', p.id).eq('profile_id', t.profile_id))}
                  >
                    Remove
                  </LinkButton>
                ) : null}
              </div>
              {editable ? (
                <div className="flex gap-2">
                  <input
                    aria-label={`${t.profile!.full_name}'s part`}
                    value={parts[t.profile_id] ?? ''}
                    onChange={(e) => setParts((x) => ({ ...x, [t.profile_id]: e.target.value }))}
                    placeholder="Their part, e.g. social media coverage"
                    className={inputClass}
                  />
                  <Button
                    variant="secondary"
                    disabled={busy || (parts[t.profile_id] ?? '') === (t.part ?? '')}
                    onClick={() =>
                      void run(() =>
                        supabase
                          .from('project_members')
                          .update({ part: parts[t.profile_id]?.trim() || null })
                          .eq('project_id', p.id)
                          .eq('profile_id', t.profile_id),
                      )
                    }
                  >
                    Save
                  </Button>
                </div>
              ) : t.part ? (
                <span className="pl-12 text-sm text-muted">{t.part}</span>
              ) : null}
            </div>
          )
        })}
        {!p.owner && !data.team.length ? <p className="text-[15px] text-muted">Nobody on the team yet.</p> : null}
      </div>
      {canManage ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!adding) return
            void run(() => supabase.from('project_members').insert({ project_id: p.id, profile_id: adding, part: part.trim() || null })).then((ok) => {
              if (ok) {
                setAdding('')
                setPart('')
              }
            })
          }}
          className="flex flex-col gap-3 border-t border-line pt-4"
        >
          <Field label="Add a Shaper">
            {(id) => (
              <select id={id} value={adding} onChange={(e) => setAdding(e.target.value)} className={selectClass}>
                <option value="">Choose someone</option>
                {choices.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.full_name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Their part (optional)">
            {(id) => <input id={id} value={part} onChange={(e) => setPart(e.target.value)} className={inputClass} />}
          </Field>
          <Button type="submit" disabled={busy || !adding} className="self-start">
            Add to team
          </Button>
        </form>
      ) : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </Modal>
  )
}
