import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useMe } from '../../auth/AuthProvider'
import { Button, Card, ErrorNote, Spinner } from '../../components/ui'
import { inCommittee, isTheCurator, type Me } from '../../lib/access'
import { dayMonthYear, shortDayMonth } from '../../lib/dates'
import { usePhotoUrls } from '../../lib/photos'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import { selectClass } from '../projects/shared'
import AssignRoles from './AssignRoles'
import { ResultBox } from './ResultBox'
import { LEVEL_STYLE, accessError, approverNames, loadAccess, rowPeople, type AccessData, type RequestRow } from './shared'

// design/Access.dc.html: "Super admins only" (canSeeNav() in src/lib/access.ts; the database keeps access_matrix,
// its labels, the requests and the access log to super admins). The permissions table and its legend are read from
// access_matrix (002, 007) and the labels in 015. Roles change through assign_roles() (015); a new super admin goes
// through request_super_admin() and needs approve_super_admin() from both the Curator and the Technology lead (002, 015).

export default function Access() {
  const me = useMe()
  const { data, error, loading, reload } = useAsync(() => loadAccess(me.hubYear), [me.hubYear])
  const [assigning, setAssigning] = useState<{ personId: string | null } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [shownId, setShownId] = useState<string | null>(null)
  const [logVersion, setLogVersion] = useState(0)

  const changed = (message: string, personId?: string) => {
    setAssigning(null)
    setNotice(message)
    if (personId) setShownId(personId)
    setLogVersion((v) => v + 1)
    void reload()
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-[720px] flex-col gap-1.5">
          <span className="text-[15px] text-muted">Roles &amp; access</span>
          <h1 className="text-[40px] leading-none sm:text-5xl">Who can see and do what</h1>
          <p className="mt-1 text-[17px] leading-normal text-[#3C4C75]">
            Two admin levels sit above the hub’s {data?.committees.length ?? 19} committees. Every committee can edit its own area,
            and every Shaper can edit their own work. Super admins only.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5 print:hidden">
          <Button variant="secondary" onClick={() => window.print()}>
            Export as PDF
          </Button>
          <Button onClick={() => setAssigning({ personId: null })} disabled={!data}>
            Assign roles
          </Button>
        </div>
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? (
        <p role="status" className="flex items-start justify-between gap-3 rounded-2xl border border-[#BFE5CE] bg-[#DDF3E6] px-4 py-3 text-[15px] text-[#0E6B3A]">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer font-semibold hover:underline print:hidden">
            Dismiss
          </button>
        </p>
      ) : null}
      {!data && loading ? <Spinner /> : null}

      {data ? (
        <>
          {data.requests.length ? <PendingRequests data={data} me={me} onChanged={changed} /> : null}
          <Tiers data={data} />
          <Legend data={data} />
          <PermissionsTable data={data} />
          <WebsiteResources />

          <div className="grid gap-4 lg:grid-cols-3">
            <Rules />
            <AddsUp
              data={data}
              hubYear={me.hubYear}
              shownId={shownId}
              onShow={setShownId}
              onAssign={(personId) => setAssigning({ personId })}
            />
            <AccessLog version={logVersion} />
          </div>
        </>
      ) : null}

      {assigning && data ? (
        <AssignRoles
          data={data}
          hubYear={me.hubYear}
          initialPersonId={assigning.personId}
          onClose={() => setAssigning(null)}
          onSaved={changed}
        />
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------
// Pending super admin requests
// ---------------------------------------------------------------------

function PendingRequests({ data, me, onChanged }: { data: AccessData; me: Me; onChanged: (message: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const name = (id: string | null) => data.people.find((p) => p.id === id)?.full_name ?? 'someone'
  const approvers = approverNames(data)
  const curator = isTheCurator(me)
  const tech = inCommittee(me, 'technology-website', ['lead'])

  // approve_super_admin(): the Curator and the Technology lead, two different people, never for themselves
  const canApprove = (r: RequestRow) =>
    r.target_profile_id !== me.profileId &&
    ((curator && !r.curator_approved_by && r.tech_lead_approved_by !== me.profileId) ||
      (tech && !r.tech_lead_approved_by && r.curator_approved_by !== me.profileId))

  const act = async (r: RequestRow, action: 'approve' | 'reject') => {
    setBusy(r.id + action)
    setError(null)
    const res =
      action === 'approve'
        ? await supabase.rpc('approve_super_admin', { p_request: r.id })
        : await supabase.rpc('reject_super_admin', { p_request: r.id })
    setBusy(null)
    if (res.error) {
      setError(accessError(res.error))
      return
    }
    const who = name(r.target_profile_id)
    onChanged(
      action === 'reject'
        ? `Rejected the request to make ${who} a super admin.`
        : res.data === 'approved'
          ? `${who} is now a super admin.`
          : `Approved. ${who} becomes a super admin once the second approver agrees.`,
    )
  }

  return (
    <Card className="border-magenta print:hidden">
      <h2 className="text-[26px] leading-tight">Waiting for approval</h2>
      <p className="text-[15px] leading-normal text-[#3C4C75]">
        A new super admin needs both the Curator ({approvers.curator}) and the Technology lead ({approvers.tech}).
      </p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <ul className="flex flex-col">
        {data.requests.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E1E7EF] py-3">
            <div className="flex flex-col gap-1">
              <span className="text-[17px] font-bold">Make {name(r.target_profile_id)} a super admin</span>
              <span className="text-sm text-muted">
                Proposed by {name(r.requested_by)} on {dayMonthYear(r.created_at)}
              </span>
              <span className="flex flex-wrap gap-2 text-sm">
                <Step done={!!r.curator_approved_by} label={r.curator_approved_by ? `Curator: approved by ${name(r.curator_approved_by)}` : 'Curator: waiting'} />
                <Step
                  done={!!r.tech_lead_approved_by}
                  label={r.tech_lead_approved_by ? `Technology lead: approved by ${name(r.tech_lead_approved_by)}` : 'Technology lead: waiting'}
                />
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {canApprove(r) ? (
                <Button onClick={() => void act(r, 'approve')} disabled={!!busy}>
                  {busy === r.id + 'approve' ? 'Approving…' : 'Approve'}
                </Button>
              ) : null}
              <Button variant="secondary" onClick={() => void act(r, 'reject')} disabled={!!busy}>
                {busy === r.id + 'reject' ? 'Rejecting…' : 'Reject'}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Step({ done, label }: { done: boolean; label: string }) {
  return (
    <span className={`rounded-full px-2.5 py-[3px] text-[13px] font-bold ${done ? 'bg-[#DDF3E6] text-[#0E6B3A]' : 'bg-[#FDF0D5] text-[#7A4E00]'}`}>
      {label}
    </span>
  )
}

// ---------------------------------------------------------------------
// The three tiers
// ---------------------------------------------------------------------

function Tiers({ data }: { data: AccessData }) {
  const count = (role: string) => data.people.filter((p) => p.workspace_role === role).length
  const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
  const tiers = [
    {
      title: 'Super admin',
      count: people(count('super_admin')),
      look: 'bg-navy text-white',
      soft: 'text-[#C9D6EE]',
      items: [
        'Everything admins can do',
        'Assign roles and committees',
        'Change workspace settings',
        'Delete for good and empty the trash',
        'Export all data and see the access log',
      ],
    },
    {
      title: 'Admin',
      count: people(count('admin')),
      look: 'bg-blue text-white',
      soft: 'text-[#DCE8F7]',
      items: [
        'Add, update and delete across the workspace and website resources',
        'Deleted items go to the trash for 30 days',
        'Approve uploads and website changes',
        'Verify impact results',
        'Cannot change roles or settings, or delete for good',
      ],
    },
    {
      title: 'Editors',
      count: 'Everyone else',
      look: 'border border-line bg-white text-navy',
      soft: 'text-[#3C4C75]',
      items: [
        'Communications and Impact Office publish website resources',
        'Committees manage their own area',
        'Leads add, update and delete their committee’s items',
        'Shapers update or delete their own updates and tasks',
        'Alumni read only',
      ],
    },
  ]
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {tiers.map((t) => (
        <section key={t.title} className={`flex flex-col gap-3 rounded-card p-6 ${t.look}`}>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[30px]">{t.title}</h2>
            <span className={`text-sm font-semibold ${t.soft}`}>{t.count}</span>
          </div>
          <ul className={`flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-[1.45] ${t.soft}`}>
            {t.items.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------
// The legend and the permissions table, from the database
// ---------------------------------------------------------------------

function Badge({ level, label }: { level: string | null; label: string }) {
  if (!level) {
    return <span className="inline-block min-w-[52px] rounded-lg px-2 py-[5px] text-center text-[13px] font-bold text-[#8C9BB5]">—</span>
  }
  return (
    <span className={`inline-block min-w-[52px] rounded-lg px-2 py-[5px] text-center text-[13px] font-bold ${LEVEL_STYLE[level] ?? 'bg-page text-[#3C4C75]'}`}>
      {label}
    </span>
  )
}

function Legend({ data }: { data: AccessData }) {
  return (
    <ul aria-label="What each level means" className="flex flex-wrap gap-x-5 gap-y-2.5">
      {data.levels.map((l) => (
        <li key={l.level} className="flex items-center gap-2 text-sm text-nav">
          <Badge level={l.level} label={l.label} />
          {l.description}
        </li>
      ))}
      <li className="flex items-center gap-2 text-sm text-nav">
        <span className="inline-block min-w-[52px] rounded-lg border border-line px-2 py-1 text-center text-[13px] font-bold text-[#8C9BB5]">—</span>
        hidden
      </li>
    </ul>
  )
}

function PermissionsTable({ data }: { data: AccessData }) {
  const levelLabel = (level: string) => data.levels.find((l) => l.level === level)?.label ?? level
  // Rows: every role in access_roles, plus any role in the permissions table that has no label yet
  const keys = [
    ...data.roles.map((r) => r.role_key),
    ...[...new Set(data.matrix.map((m) => m.role_key))].filter((k) => !data.roles.some((r) => r.role_key === k)),
  ]
  const label = (key: string) => data.roles.find((r) => r.role_key === key)?.label ?? key
  return (
    <div className="overflow-x-auto print:overflow-visible">
      <table className="data-table min-w-[1180px] print:min-w-0 print:text-[11px]">
        <thead>
          <tr>
            <th scope="col" className="w-[23%]">
              User type
            </th>
            {data.areas.map((a) => (
              <th key={a.area} scope="col" className="w-[7%] !text-center">
                {a.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {keys.map((key) => (
            <tr key={key}>
              <th scope="row">
                <div className="text-[15px] font-bold">{label(key)}</div>
                <div className="text-[13px] font-normal text-muted">{rowPeople(key, data)}</div>
              </th>
              {data.areas.map((a) => {
                // Super admins have no rows in the table: can() in 002 gives them everything
                const level = key === 'super_admin' ? 'full' : (data.matrix.find((m) => m.role_key === key && m.area === a.area)?.level ?? null)
                return (
                  <td key={a.area} className="!text-center">
                    <Badge level={level} label={level ? levelLabel(level) : ''} />
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------
// Website resources, per type. resource_can() in 010_website_resources.sql decides this; admins and super admins
// can do everything with every type there (supabase/README.md, "Other choices").
// ---------------------------------------------------------------------

function WebsiteResources() {
  const rows = [
    ['Newsletters', 'Communications', 'Communications', 'Communications, Admin', 'Communications'],
    ['Project reports', 'Impact Office; committee leads as a draft', 'Impact Office', 'Impact Office, Admin', 'Impact Office, Communications'],
    ['Annual impact report', 'Impact Office', 'Impact Office', 'Admin', 'Admin'],
    ['Other resources: guides, toolkits, press kit', 'Communications', 'Communications', 'Communications, Admin', 'Communications'],
  ]
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-[26px]">Website resources: who can add, update, delete and publish</h2>
        <Link to="/website" className="font-bold text-blue no-underline hover:text-navy hover:underline print:hidden">
          Open website resources
        </Link>
      </div>
      <p className="max-w-[820px] text-[15px] leading-normal text-[#3C4C75]">
        The workspace only changes the Resources page of the public website. Anything added or updated is saved as a draft and
        goes live only when someone with publish rights approves it. The rest of the site is not edited from here.
      </p>
      <div className="overflow-x-auto print:overflow-visible">
        <table className="data-table min-w-[1000px] print:min-w-0">
          <thead>
            <tr>
              <th scope="col" className="w-[20%]">Resource type</th>
              <th scope="col" className="w-[20%]">Add</th>
              <th scope="col" className="w-[22%]">Update</th>
              <th scope="col" className="w-[20%]">Delete</th>
              <th scope="col" className="w-[18%]">Publish</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([type, ...cells]) => (
              <tr key={type}>
                <th scope="row" className="!font-bold">
                  {type}
                </th>
                {cells.map((c, i) => (
                  <td key={i}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-muted">Super admins and admins can do everything in every row.</p>
    </section>
  )
}

// ---------------------------------------------------------------------
// The rules box. Where the hub settled a rule more precisely, the wording follows supabase/README.md
// ("Decisions from the hub": the Curator alone, not the Vice Curator, for applicant data and money).
// ---------------------------------------------------------------------

const RULES: [string, string][] = [
  ['Applicant data', 'only Recruitment and the Curator. Reviewers see just the applicants assigned to them, with names hidden.'],
  ['Contact details', 'visible to current Shapers only. Never to alumni or the public.'],
  ['Money', 'Finance, the Curator and super admins see everything. Everyone else sees only their own requests.'],
  ['Role changes', 'only super admins assign roles. Making someone a super admin needs both the Curator and the Technology lead.'],
  ['Admins', 'see recruitment numbers, but not applicant details or scores.'],
  ['Elections', 'super admins lose access to election data from nominations to results. The Elections Chair runs the vote.'],
  ['Deleting', 'anything deleted goes to the trash for 30 days and can be restored. Only super admins delete for good.'],
  ['End of term', 'leadership rights end automatically at handover, so access never outlives a role.'],
]

function Rules() {
  return (
    <Card>
      <h2 className="text-[26px]">Rules that protect people</h2>
      <ul className="flex flex-col">
        {RULES.map(([title, text]) => (
          <li key={title} className="flex gap-3 border-t border-[#E1E7EF] py-2.5 text-[15px] leading-normal">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#155597" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 flex-none">
              <path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" />
            </svg>
            <span>
              <strong>{title}:</strong> {text}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

// ---------------------------------------------------------------------
// Access adds up: one member's combined rights
// ---------------------------------------------------------------------

function AddsUp({
  data,
  hubYear,
  shownId,
  onShow,
  onAssign,
}: {
  data: AccessData
  hubYear: string | null
  shownId: string | null
  onShow: (id: string) => void
  onAssign: (personId: string | null) => void
}) {
  // Start with whoever holds the most committee roles this year: the clearest example of rights adding up
  const busiest = [...data.people].sort(
    (a, b) =>
      data.memberships.filter((m) => m.profile_id === b.id).length - data.memberships.filter((m) => m.profile_id === a.id).length ||
      a.full_name.localeCompare(b.full_name),
  )[0]
  const person = data.people.find((p) => p.id === shownId) ?? busiest ?? null
  const photos = usePhotoUrls([person?.photo_path])
  const theirs = person
    ? data.memberships.filter((m) => m.profile_id === person.id).sort((a, b) => a.committee.sort_order - b.committee.sort_order)
    : []
  const current = person?.workspace_role === 'super_admin' || person?.workspace_role === 'admin' || person?.workspace_role === 'shaper'

  return (
    <Card>
      <h2 className="text-[26px]">Access adds up</h2>
      <p className="text-[15px] leading-normal text-[#3C4C75]">
        Many Shapers sit on more than one committee. They get the combined rights of every role they hold, for this hub year only.
      </p>
      <label className="flex flex-col gap-1.5 text-sm font-semibold print:hidden">
        Show for
        <select value={person?.id ?? ''} onChange={(e) => onShow(e.target.value)} className={selectClass}>
          {data.people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.full_name}
            </option>
          ))}
        </select>
      </label>
      {person ? (
        <ResultBox
          name={person.full_name}
          photoUrl={person.photo_path ? photos[person.photo_path] : null}
          role={person.workspace_role}
          held={current ? theirs.map((m) => ({ slug: m.committee.slug, role: m.role })) : []}
          committees={theirs.map((m) => ({ name: m.committee.name, role: m.role }))}
          data={data}
          hubYear={hubYear}
        />
      ) : null}
      <div className="flex flex-wrap gap-2.5 print:hidden">
        <Button onClick={() => onAssign(person?.id ?? null)}>Assign roles</Button>
        <Link
          to="/access/view-as-shaper"
          className="inline-flex min-h-11 items-center rounded-full border border-[#B9C6D8] bg-white px-5 text-[15px] font-semibold text-navy no-underline hover:bg-page"
        >
          View as a Shaper
        </Link>
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------------
// The access log, with a search (access_log_search() in 015)
// ---------------------------------------------------------------------

type LogEntry = { id: number; at: string; action: string; details: string; actor_name: string | null; subject_name: string | null }
const PAGE = 20

function AccessLog({ version }: { version: number }) {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [more, setMore] = useState<LogEntry[]>([])
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState<string | null>(null)
  const [olderDone, setOlderDone] = useState(false)

  // Search a moment after typing stops
  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 300)
    return () => clearTimeout(t)
  }, [query])

  const { data, error, loading } = useAsync(async () => {
    setMore([])
    setOlderDone(false)
    return must(await supabase.rpc('access_log_search', { p_query: search || null, p_before: null, p_limit: PAGE })) as LogEntry[]
  }, [search, version])

  const entries = [...(data ?? []), ...more]
  const lastPage = olderDone || (data?.length ?? 0) < PAGE

  const loadMore = async () => {
    const last = entries[entries.length - 1]
    if (!last) return
    setLoadingMore(true)
    setMoreError(null)
    const { data: next, error: err } = await supabase.rpc('access_log_search', { p_query: search || null, p_before: last.id, p_limit: PAGE })
    setLoadingMore(false)
    if (err) setMoreError(err.message)
    else {
      const page = (next ?? []) as LogEntry[]
      setMore((m) => [...m, ...page])
      if (page.length < PAGE) setOlderDone(true)
    }
  }

  const thisYear = new Date().getFullYear()
  const when = (at: string) => (new Date(at).getFullYear() === thisYear ? shortDayMonth(at) : dayMonthYear(at))

  return (
    <Card>
      <h2 className="text-[26px]">Access log</h2>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search names or changes"
        aria-label="Search the access log"
        className="min-h-11 w-full rounded-[14px] border border-[#B9C6D8] bg-white px-3.5 text-[15px] text-navy outline-none focus:border-blue focus:ring-2 focus:ring-blue/20 print:hidden"
      />
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {!data && loading ? <Spinner label="Loading the log" /> : null}
      {data && !entries.length ? (
        <p className="text-[15px] text-muted">{search ? `Nothing in the log matches “${search}”.` : 'Nothing in the log yet.'}</p>
      ) : null}
      <ul className="flex flex-col" aria-busy={loading}>
        {entries.map((e) => (
          <li key={e.id} className="flex gap-3 border-t border-[#E1E7EF] py-2.5 text-[15px] leading-[1.45]">
            <span className="w-24 flex-none text-muted">{when(e.at)}</span>
            <span className="flex flex-col gap-0.5">
              <span>{e.details}</span>
              {e.actor_name && !e.details.includes(e.actor_name) ? <span className="text-[13px] text-muted">By {e.actor_name}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      {moreError ? <ErrorNote>{moreError}</ErrorNote> : null}
      {entries.length && !lastPage ? (
        <Button variant="secondary" className="self-start print:hidden" onClick={() => void loadMore()} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Show older'}
        </Button>
      ) : null}
    </Card>
  )
}
