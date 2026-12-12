import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { useMe } from '../auth/AuthProvider'
import { Avatar, Button, Card, ErrorNote, Field, Modal, Pill, ProgressBar, Spinner, friendlyError, inputClass } from '../components/ui'
import {
  canAddMembers,
  canExport,
  canUpdateAnyMember,
  isCurrentShaper,
  isLeadOf,
  isSuperAdmin,
  membershipLabel,
  sortMemberships,
  type Committee,
  type CommitteeRole,
  type WorkspaceRole,
} from '../lib/access'
import { MONTHS, termStart, todayIso } from '../lib/dates'
import { usePhotoUrls } from '../lib/photos'
import { supabase } from '../lib/supabase'
import { must, useAsync } from '../lib/useAsync'

// design/Members.dc.html

type Profile = {
  id: string
  full_name: string
  headline: string | null
  photo_path: string | null
  skills: string | null
  birthday_month: number | null
  joined_year: number | null
  status: 'active' | 'on_leave'
  workspace_role: WorkspaceRole
}

type MembershipRow = { profile_id: string; committee_id: string; role: CommitteeRole; title: string | null; committee: Committee }

type Member = Profile & {
  memberships: MembershipRow[]
  role: string
  committee: string
  email: string | null
  phone: string | null
  attended: number
}

type StatusFilter = 'all' | 'active' | 'on_leave' | 'alumni'

/** The committees with their own filter button in the design; the rest open with "All 19 committees" */
const FEATURED = ['curatorship', 'impact-office', 'secretariat', 'communications', 'finance', 'technology-website']
const PAGE = 10

async function loadMembers(hubYear: string | null) {
  const today = todayIso()
  const [profiles, memberships, committees, contacts, meetings] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, full_name, headline, photo_path, skills, birthday_month, joined_year, status, workspace_role')
      .is('deleted_at', null)
      .not('workspace_role', 'is', null)
      .order('full_name'),
    supabase
      .from('committee_memberships')
      .select('profile_id, committee_id, role, title, committee:committees(id, slug, name, sort_order)')
      .eq('hub_year', hubYear ?? ''),
    supabase.from('committees').select('id, slug, name, sort_order').is('deleted_at', null).order('sort_order'),
    // Current Shapers see everyone's contact details; alumni get only their own (row level security)
    supabase.from('profile_contacts').select('profile_id, email, phone'),
    supabase.from('meetings').select('id').eq('kind', 'general').is('deleted_at', null).gte('held_on', termStart(hubYear)).lte('held_on', today),
  ])

  const meetingIds = ((meetings.data ?? []) as { id: string }[]).map((m) => m.id)
  const attendance = meetingIds.length
    ? ((await supabase.from('meeting_attendance').select('profile_id').in('meeting_id', meetingIds)).data ?? [])
    : []

  const byProfile = new Map<string, MembershipRow[]>()
  for (const m of (must(memberships) ?? []) as unknown as MembershipRow[]) {
    if (!m.committee) continue
    byProfile.set(m.profile_id, [...(byProfile.get(m.profile_id) ?? []), m])
  }
  const contactMap = new Map(((contacts.data ?? []) as { profile_id: string; email: string | null; phone: string | null }[]).map((c) => [c.profile_id, c]))
  const attendedCount = new Map<string, number>()
  for (const a of attendance as { profile_id: string }[]) attendedCount.set(a.profile_id, (attendedCount.get(a.profile_id) ?? 0) + 1)

  const members: Member[] = ((must(profiles) ?? []) as Profile[]).map((p) => {
    const ms = sortMemberships(byProfile.get(p.id) ?? [])
    return {
      ...p,
      memberships: ms,
      role: p.headline || (ms.length ? ms.map(membershipLabel).join(' · ') : p.workspace_role === 'alumni' ? 'Alumni' : 'Shaper'),
      committee: ms[0]?.committee.name ?? '',
      email: contactMap.get(p.id)?.email ?? null,
      phone: contactMap.get(p.id)?.phone ?? null,
      attended: attendedCount.get(p.id) ?? 0,
    }
  })

  return {
    members,
    committees: (must(committees) ?? []) as Committee[],
    meetingsHeld: meetingIds.length,
  }
}

export default function Members() {
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const { data, error, loading, reload } = useAsync(() => loadMembers(me.hubYear), [me.hubYear])
  const [committee, setCommittee] = useState<string>('all')
  const [showAllCommittees, setShowAllCommittees] = useState(false)
  const [status, setStatus] = useState<StatusFilter>('all')
  const [shown, setShown] = useState(PAGE)
  const [adding, setAdding] = useState(false)
  const profileRef = useRef<HTMLDivElement>(null)

  const q = (params.get('q') ?? '').trim().toLowerCase()
  const selectedParam = params.get('profile')
  const selectedId = !selectedParam || selectedParam === 'me' ? me.profileId : selectedParam

  const filtered = useMemo(() => {
    if (!data) return []
    return data.members.filter((m) => {
      if (committee !== 'all' && !m.memberships.some((x) => x.committee.slug === committee)) return false
      if (status === 'alumni' && m.workspace_role !== 'alumni') return false
      if (status === 'active' && (m.workspace_role === 'alumni' || m.status !== 'active')) return false
      if (status === 'on_leave' && (m.workspace_role === 'alumni' || m.status !== 'on_leave')) return false
      if (q && !`${m.full_name} ${m.role} ${m.memberships.map((x) => x.committee.name).join(' ')} ${m.skills ?? ''}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [data, committee, status, q])

  useEffect(() => setShown(PAGE), [committee, status, q])

  // Scroll to the profile when someone arrives with ?profile=...
  useEffect(() => {
    if (selectedParam && data) profileRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [selectedParam, data])

  const visible = filtered.slice(0, shown)
  const photos = usePhotoUrls([...visible.map((m) => m.photo_path), data?.members.find((m) => m.id === selectedId)?.photo_path])
  const selected = data?.members.find((m) => m.id === selectedId) ?? null

  function view(id: string) {
    const next = new URLSearchParams(params)
    next.set('profile', id)
    setParams(next)
    profileRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function clearSearch() {
    const next = new URLSearchParams(params)
    next.delete('q')
    setParams(next)
  }

  const committeeButtons = data
    ? (showAllCommittees ? data.committees : data.committees.filter((c) => FEATURED.includes(c.slug)).sort((a, b) => FEATURED.indexOf(a.slug) - FEATURED.indexOf(b.slug)))
    : []
  const chip = (active: boolean) =>
    `inline-flex min-h-10 cursor-pointer items-center rounded-full border px-4 text-[15px] font-semibold ${active ? 'border-navy bg-navy text-white' : 'border-[#B9C6D8] bg-white text-navy hover:bg-page'}`

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-[720px] flex-col gap-1.5">
          <span className="text-[15px] text-muted">Members</span>
          <h1 className="text-[40px] leading-none sm:text-5xl">The people of the hub</h1>
          <p className="mt-1 text-[17px] leading-normal text-[#3C4C75]">
            Everyone in one place: roles, committees, contact details and how active each Shaper has been this term.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {canExport(me) && data ? (
            <Button variant="secondary" onClick={() => exportCsv(filtered, data.meetingsHeld)}>
              Export list
            </Button>
          ) : null}
          {canAddMembers(me) ? <Button onClick={() => setAdding(true)}>Add member</Button> : null}
        </div>
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {!data && loading ? <Spinner /> : null}

      {data ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="group" aria-label="Filter by committee" className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={committee === 'all'} onClick={() => setCommittee('all')} className={chip(committee === 'all')}>
                Everyone ({data.members.length})
              </button>
              {committeeButtons.map((c) => (
                <button key={c.id} type="button" aria-pressed={committee === c.slug} onClick={() => setCommittee(c.slug)} className={chip(committee === c.slug)}>
                  {c.name}
                </button>
              ))}
              <button type="button" aria-expanded={showAllCommittees} onClick={() => setShowAllCommittees((v) => !v)} className={chip(false)}>
                {showAllCommittees ? 'Fewer committees' : `All ${data.committees.length} committees`}
              </button>
            </div>
            <label className="flex min-h-11 items-center gap-2 rounded-full border border-[#B9C6D8] bg-white px-4">
              <span className="text-sm text-muted">Status</span>
              <select value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className="cursor-pointer border-0 bg-transparent text-[15px] text-navy outline-none">
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="on_leave">On leave</option>
                <option value="alumni">Alumni</option>
              </select>
            </label>
          </div>

          {q ? (
            <p className="text-[15px] text-muted">
              Results for “{params.get('q')}”.{' '}
              <button type="button" onClick={clearSearch} className="cursor-pointer font-semibold text-blue hover:text-navy hover:underline">
                Clear search
              </button>
            </p>
          ) : null}

          <div className="overflow-x-auto">
            <table className="data-table min-w-[860px]">
              <thead>
                <tr>
                  <th scope="col" style={{ width: '24%' }}>Name</th>
                  <th scope="col" style={{ width: '22%' }}>Role</th>
                  <th scope="col" style={{ width: '15%' }}>Committee</th>
                  <th scope="col" style={{ width: '8%' }}>Joined</th>
                  <th scope="col" style={{ width: '10%' }}>Status</th>
                  <th scope="col" style={{ width: '15%' }}>Attendance</th>
                  <th scope="col" style={{ width: '6%' }}>
                    <span className="sr-only">Profile</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((m) => {
                  const pct = data.meetingsHeld ? (m.attended / data.meetingsHeld) * 100 : null
                  return (
                    <tr key={m.id} aria-current={m.id === selectedId ? 'true' : undefined}>
                      <th scope="row">
                        <div className="flex items-center gap-3">
                          <Avatar name={m.full_name} url={m.photo_path ? photos[m.photo_path] : null} size={36} />
                          <span>{m.full_name}</span>
                        </div>
                      </th>
                      <td>{m.role}</td>
                      <td>{m.committee || '—'}</td>
                      <td>{m.joined_year ?? '—'}</td>
                      <td>
                        <StatusPill member={m} />
                      </td>
                      <td>
                        {pct === null || m.workspace_role === 'alumni' ? (
                          <span className="text-sm text-muted">—</span>
                        ) : (
                          <div className="flex items-center gap-2.5">
                            <div className="flex-1">
                              <ProgressBar percent={pct} height={6} />
                            </div>
                            <span className="w-9 text-sm text-[#3C4C75]">{Math.round(pct)}%</span>
                          </div>
                        )}
                      </td>
                      <td>
                        <button type="button" onClick={() => view(m.id)} className="cursor-pointer font-semibold text-blue hover:text-navy hover:underline">
                          View<span className="sr-only"> {m.full_name}</span>
                        </button>
                      </td>
                    </tr>
                  )
                })}
                {!visible.length ? (
                  <tr>
                    <td colSpan={7} className="text-muted">
                      No members match these filters.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <p className="text-[15px] text-muted">
            Showing {visible.length} of {filtered.length} {filtered.length === 1 ? 'member' : 'members'}.{' '}
            {filtered.length > shown ? (
              <button type="button" onClick={() => setShown(filtered.length)} className="cursor-pointer font-semibold text-blue hover:text-navy hover:underline">
                Load the rest
              </button>
            ) : null}
          </p>

          <div ref={profileRef} id="profile" className="grid scroll-mt-6 grid-cols-1 gap-4 xl:grid-cols-3">
            {selected ? (
              <ProfileDetail member={selected} photoUrl={selected.photo_path ? photos[selected.photo_path] : null} meetingsHeld={data.meetingsHeld} hubYear={me.hubYear} />
            ) : (
              <Card className="xl:col-span-2">
                <p className="text-[15px] text-muted">That member isn’t in the list.</p>
              </Card>
            )}
            {isCurrentShaper(me) && selected ? <Onboarding member={selected} /> : null}
          </div>

          <AddMemberModal
            open={adding}
            onClose={() => setAdding(false)}
            onAdded={(id) => {
              setAdding(false)
              void reload().then(() => view(id))
            }}
          />
        </>
      ) : null}
    </div>
  )
}

function StatusPill({ member }: { member: Profile }) {
  if (member.workspace_role === 'alumni') return <Pill tone="grey">Alumni</Pill>
  if (member.status === 'on_leave') return <Pill tone="amber">On leave</Pill>
  return <Pill tone="green">Active</Pill>
}

async function loadProfileDetail(profileId: string, hubYear: string | null) {
  const [memberOf, owned, hours] = await Promise.all([
    supabase.from('project_members').select('project:projects(id, title, deleted_at)').eq('profile_id', profileId),
    supabase.from('projects').select('id, title').eq('owner_id', profileId).is('deleted_at', null),
    supabase.from('volunteer_hours').select('hours').eq('profile_id', profileId).is('deleted_at', null).gte('worked_on', termStart(hubYear)),
  ])
  const projects = new Map<string, string>()
  for (const p of (owned.data ?? []) as { id: string; title: string }[]) projects.set(p.id, p.title)
  for (const row of (memberOf.data ?? []) as unknown as { project: { id: string; title: string; deleted_at: string | null } | null }[]) {
    if (row.project && !row.project.deleted_at) projects.set(row.project.id, row.project.title)
  }
  return {
    projects: [...projects.values()].sort(),
    hours: ((hours.data ?? []) as { hours: number }[]).reduce((n, r) => n + Number(r.hours), 0),
  }
}

function ProfileDetail({ member, photoUrl, meetingsHeld, hubYear }: { member: Member; photoUrl: string | null; meetingsHeld: number; hubYear: string | null }) {
  const me = useMe()
  const { data } = useAsync(() => loadProfileDetail(member.id, hubYear), [member.id, hubYear])
  const seesContacts = isCurrentShaper(me) || member.id === me.profileId
  const subtitle = [member.role, member.committee && member.committee !== member.role ? member.committee : null, member.joined_year ? `Shaper since ${member.joined_year}` : null]
    .filter(Boolean)
    .join(' · ')

  return (
    <Card className="xl:col-span-2">
      <div className="flex items-center gap-4">
        <Avatar name={member.full_name} url={photoUrl} size={72} />
        <div>
          <h2 className="text-[28px] leading-tight">{member.full_name}</h2>
          <div className="text-[15px] text-muted">{subtitle}</div>
        </div>
      </div>

      <dl className="grid grid-cols-1 gap-3 text-[15px] sm:grid-cols-2">
        <Detail label="Email">
          {seesContacts ? member.email ? <a href={`mailto:${member.email}`} className="break-all text-blue hover:text-navy">{member.email}</a> : 'Not added' : 'Visible to current Shapers only'}
        </Detail>
        <Detail label="Phone">
          {seesContacts ? member.phone ? <a href={`tel:${member.phone}`} className="text-blue hover:text-navy">{member.phone}</a> : 'Not added' : 'Visible to current Shapers only'}
        </Detail>
        <Detail label="Skills">{member.skills || 'Not added'}</Detail>
        <Detail label="Birthday">{member.birthday_month ? MONTHS[member.birthday_month - 1] : 'Not added'}</Detail>
      </dl>

      <div className="flex flex-col gap-2">
        <div className="text-[13px] text-muted">Projects</div>
        {data?.projects.length ? (
          <div className="flex flex-wrap gap-2">
            {data.projects.map((title) => (
              <Pill key={title} tone="blue">
                {title}
              </Pill>
            ))}
          </div>
        ) : (
          <div className="text-[15px]">{data ? 'Not on a project yet' : '…'}</div>
        )}
      </div>

      {member.workspace_role !== 'alumni' ? (
        <div className="flex flex-col gap-2">
          <div className="text-[13px] text-muted">Contribution this term</div>
          <div className="grid grid-cols-3 gap-2.5">
            <Stat value={data ? String(Math.round(data.hours * 10) / 10) : '…'} label="hours logged" />
            <Stat value={meetingsHeld ? `${member.attended}/${meetingsHeld}` : '—'} label="meetings" />
            <Stat value={data ? String(data.projects.length) : '…'} label="projects" />
          </div>
        </div>
      ) : null}
    </Card>
  )
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="m-0">{children}</dd>
    </div>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-[14px] bg-page p-3">
      <div className="font-heading text-[28px]">{value}</div>
      <div className="text-[13px] text-[#3C4C75]">{label}</div>
    </div>
  )
}

/** The onboarding checklist for the member shown above. You can tick your own; members managers and leads can tick others'. */
function Onboarding({ member }: { member: Member }) {
  const me = useMe()
  const { data, reload } = useAsync(async () => {
    const [items, progress] = await Promise.all([
      supabase.from('onboarding_items').select('id, title').eq('is_active', true).order('sort_order'),
      supabase.from('onboarding_progress').select('item_id').eq('profile_id', member.id),
    ])
    return {
      items: (must(items) ?? []) as { id: string; title: string }[],
      done: new Set(((progress.data ?? []) as { item_id: string }[]).map((p) => p.item_id)),
    }
  }, [member.id])
  const [error, setError] = useState<string | null>(null)
  const canTick =
    member.id === me.profileId || canUpdateAnyMember(me) || member.memberships.some((m) => isLeadOf(me, m.committee_id))
  const own = member.id === me.profileId

  async function toggle(itemId: string, isDone: boolean) {
    setError(null)
    const { error } = isDone
      ? await supabase.from('onboarding_progress').delete().eq('profile_id', member.id).eq('item_id', itemId)
      : await supabase.from('onboarding_progress').insert({ profile_id: member.id, item_id: itemId, marked_by: me.profileId })
    if (error) setError(friendlyError(error))
    void reload()
  }

  return (
    <Card>
      <h2 className="text-[26px]">New Shaper onboarding</h2>
      <p className="text-[15px] leading-normal text-[#3C4C75]">
        Every new member gets the same checklist on day one, so nobody depends on who happens to remember.
      </p>
      <p className="text-sm font-semibold text-muted">{own ? 'Your checklist' : `Checklist for ${member.full_name}`}</p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <ul className="flex flex-col">
        {(data?.items ?? []).map((item) => {
          const isDone = data!.done.has(item.id)
          const box = (
            <span className={`flex size-[22px] flex-none items-center justify-center rounded-md border-2 ${isDone ? 'border-[#0E6B3A] bg-[#DDF3E6]' : 'border-blue'}`} aria-hidden="true">
              {isDone ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0E6B3A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12l5 5 9-10" />
                </svg>
              ) : null}
            </span>
          )
          return (
            <li key={item.id} className="border-t border-[#E1E7EF]">
              {canTick ? (
                <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2.5 text-[15px]">
                  <input type="checkbox" checked={isDone} onChange={() => void toggle(item.id, isDone)} className="sr-only peer" />
                  <span className="rounded-md peer-focus-visible:ring-2 peer-focus-visible:ring-blue">{box}</span>
                  {item.title}
                </label>
              ) : (
                <div className="flex min-h-11 items-center gap-3 py-2.5 text-[15px]">
                  {box}
                  <span>
                    {item.title}
                    <span className="sr-only">{isDone ? ' (done)' : ' (not done)'}</span>
                  </span>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function AddMemberModal({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (id: string) => void }) {
  const me = useMe()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [joined, setJoined] = useState(String(new Date().getFullYear()))
  const [role, setRole] = useState<'shaper' | 'admin' | 'alumni'>('shaper')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error } = await supabase
      .from('profiles')
      .insert({
        full_name: fullName.trim(),
        joined_year: joined ? Number(joined) : null,
        // Only super admins assign roles other than Shaper (enforced by the database too)
        workspace_role: isSuperAdmin(me) ? role : 'shaper',
      })
      .select('id')
      .single()
    if (error || !data) {
      setBusy(false)
      return setError(friendlyError(error))
    }
    if (email.trim() || phone.trim()) {
      const { error: contactError } = await supabase
        .from('profile_contacts')
        .insert({ profile_id: data.id, email: email.trim() || null, phone: phone.trim() || null })
      if (contactError) {
        setBusy(false)
        return setError(
          /duplicate|unique/i.test(contactError.message)
            ? 'The member was added, but that email already belongs to someone else. Add a different email from their profile.'
            : `The member was added, but their contact details weren’t saved: ${friendlyError(contactError)}`,
        )
      }
    }
    setBusy(false)
    setFullName('')
    setEmail('')
    setPhone('')
    onAdded(data.id)
  }

  return (
    <Modal title="Add member" open={open} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Full name">
          {(id) => <input id={id} required maxLength={200} value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputClass} />}
        </Field>
        <Field label="Email" hint="When they sign up with this email and confirm it, their login is linked to this profile.">
          {(id) => <input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone">
            {(id) => <input id={id} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Joined">
            {(id) => <input id={id} type="number" min="2011" max="2100" value={joined} onChange={(e) => setJoined(e.target.value)} className={inputClass} />}
          </Field>
        </div>
        {isSuperAdmin(me) ? (
          <Field label="Workspace role" hint="Super admins are added through Roles & access, with the Curator’s and Technology lead’s approval.">
            {(id) => (
              <select id={id} value={role} onChange={(e) => setRole(e.target.value as typeof role)} className={inputClass}>
                <option value="shaper">Shaper</option>
                <option value="admin">Admin</option>
                <option value="alumni">Alumni</option>
              </select>
            )}
          </Field>
        ) : (
          <p className="text-sm text-muted">New members join as Shapers. A super admin assigns other roles and committees.</p>
        )}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy}>
            {busy ? 'Adding…' : 'Add member'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function exportCsv(members: Member[], meetingsHeld: number) {
  const cell = (v: string | number | null) => {
    const s = v === null ? '' : String(v)
    // Quote every cell, and stop spreadsheet apps from running a cell as a formula
    return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`
  }
  const header = ['Name', 'Role', 'Committee', 'Joined', 'Status', 'Email', 'Phone', 'Meetings attended']
  const rows = members.map((m) => [
    m.full_name,
    m.role,
    m.committee,
    m.joined_year,
    m.workspace_role === 'alumni' ? 'Alumni' : m.status === 'on_leave' ? 'On leave' : 'Active',
    m.email,
    m.phone,
    meetingsHeld ? `${m.attended}/${meetingsHeld}` : '',
  ])
  const csv = [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `ags-members-${todayIso()}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
