import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useMe } from '../auth/AuthProvider'
import { Avatar, Button, Card, ErrorNote, Field, Modal, Pill, ProgressBar, Spinner, friendlyError, inputClass, textareaClass, type PillTone } from '../components/ui'
import { canManageHandover, canSeeAllHandover, firstName, isCurrentShaper } from '../lib/access'
import { dayMonth } from '../lib/dates'
import { usePhotoUrls } from '../lib/photos'
import { supabase } from '../lib/supabase'
import { must, useAsync } from '../lib/useAsync'
import { LinkButton, selectClass } from './projects/shared'

// design/Handover.dc.html
// The database decides who reads and changes what (handover_* and hub_account* policies in 003_modules.sql):
// admins, Secretariat and committee leads see every note; holders write their own; admins and the Curators
// assign holders and start handover season.

type Role = { id: string; title: string; sort_order: number }
type Status = 'not_started' | 'in_progress' | 'done'
type Note = {
  id: string
  role_id: string
  holder_id: string | null
  next_holder_id: string | null
  status: Status
  role_summary: string[]
  recurring_tasks: string[]
  open_items: string[]
  key_contacts: string[]
}
type Access = { id: string; profile_id: string | null; role_id: string | null }
type Account = { id: string; name: string; owner_role_id: string | null; notes: string | null; access: Access[] }
type Person = { id: string; full_name: string; photo_path: string | null; workspace_role: string | null }

const STATUS: Record<Status, { label: string; tone: PillTone }> = {
  done: { label: 'Done', tone: 'green' },
  in_progress: { label: 'In progress', tone: 'amber' },
  not_started: { label: 'Not started', tone: 'magenta' },
}

const SECTIONS = [
  { key: 'role_summary', title: 'What this role does' },
  { key: 'recurring_tasks', title: 'Recurring tasks' },
  { key: 'open_items', title: 'Open items to hand over' },
  { key: 'key_contacts', title: 'Key contacts' },
] as const
type SectionKey = (typeof SECTIONS)[number]['key']

async function loadHandover(hubYear: string) {
  const [roles, notes, accounts, people, settings] = await Promise.all([
    supabase.from('leadership_roles').select('id, title, sort_order').eq('is_active', true).order('sort_order'),
    supabase
      .from('handover_notes')
      .select('id, role_id, holder_id, next_holder_id, status, role_summary, recurring_tasks, open_items, key_contacts')
      .eq('hub_year', hubYear),
    supabase
      .from('hub_accounts')
      .select('id, name, owner_role_id, notes, access:hub_account_access(id, profile_id, role_id)')
      .is('deleted_at', null)
      .order('created_at'),
    supabase.from('profiles').select('id, full_name, photo_path, workspace_role').is('deleted_at', null).order('full_name'),
    // Only roles that can view settings read this; everyone else gets no row
    supabase.from('workspace_settings').select('handover_date').maybeSingle(),
  ])
  return {
    roles: must(roles) as Role[],
    notes: must(notes) as Note[],
    accounts: must(accounts) as Account[],
    people: must(people) as Person[],
    handoverDate: (settings.data as { handover_date: string | null } | null)?.handover_date ?? null,
  }
}

function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function Handover() {
  const me = useMe()
  const hubYear = me.hubYear ?? ''
  const { data, error, loading, reload } = useAsync(() => loadHandover(hubYear), [hubYear])
  const seesAll = canSeeAllHandover(me)
  const manages = canManageHandover(me)
  const [picked, setPicked] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const noteRef = useRef<HTMLDivElement>(null)

  const view = useMemo(() => {
    if (!data) return null
    const people = new Map(data.people.map((p) => [p.id, p]))
    const notes = new Map(data.notes.map((n) => [n.role_id, n]))
    // Admins, Secretariat and leads see every role. Holders and next holders see only their own notes.
    const rows = data.roles.filter((r) => seesAll || notes.has(r.id)).map((role) => ({ role, note: notes.get(role.id) ?? null }))
    const count = (s: Status) => rows.filter((r) => (r.note?.status ?? 'not_started') === s).length
    return { people, rows, done: count('done'), inProgress: count('in_progress'), notStarted: count('not_started') }
  }, [data, seesAll])

  const photos = usePhotoUrls(view ? view.rows.map((r) => (r.note?.holder_id ? view.people.get(r.note.holder_id)?.photo_path : null)) : [])

  // Open the signed-in person's own note first, otherwise the first note in the table
  const selectedId =
    picked ??
    view?.rows.find((r) => r.note?.holder_id === me.profileId)?.role.id ??
    view?.rows.find((r) => r.note)?.role.id ??
    view?.rows[0]?.role.id ??
    null
  const selected = view?.rows.find((r) => r.role.id === selectedId) ?? null

  function open(roleId: string) {
    setPicked(roleId)
    requestAnimationFrame(() => noteRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  async function startSeason() {
    setStarting(true)
    setNotice(null)
    setActionError(null)
    try {
      const { data: created, error: err } = await supabase.rpc('start_handover_season')
      if (err) throw err
      const n = Number(created ?? 0)
      setNotice(
        n
          ? `Handover season started: ${n} ${n === 1 ? 'note was' : 'notes were'} created and given to this year’s role holders.`
          : `Handover season is on. Every role already has a note for ${hubYear}.`,
      )
      await reload()
    } catch (e) {
      setActionError(friendlyError(e))
    } finally {
      setStarting(false)
    }
  }

  function exportNotes() {
    if (!data || !view) return
    const name = (id: string | null) => (id ? (view.people.get(id)?.full_name ?? 'Unknown') : 'Not assigned')
    const lines = [`# Handover notes, ${hubYear}`, '']
    for (const { role, note } of view.rows) {
      lines.push(`## ${role.title}`, '')
      if (!note) {
        lines.push('No note yet.', '')
        continue
      }
      lines.push(`- Held by: ${name(note.holder_id)}`, `- Next holder: ${note.next_holder_id ? name(note.next_holder_id) : 'Not chosen yet'}`)
      lines.push(`- Status: ${STATUS[note.status].label}`, '')
      for (const s of SECTIONS) {
        lines.push(`### ${s.title}`, '')
        const items = note[s.key]
        lines.push(...(items.length ? items.map((i) => `- ${i}`) : ['Nothing written yet.']), '')
      }
      const accounts = data.accounts.filter((a) => a.owner_role_id === role.id)
      if (accounts.length) {
        lines.push('### Hub-owned accounts this role controls', '')
        for (const a of accounts) lines.push(`- ${a.name}: ${accessText(a, view.people, data.roles) || 'nobody listed'}`)
        lines.push('')
      }
    }
    download(`handover-notes-${hubYear}.md`, lines.join('\n'))
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-[720px] flex-col gap-1.5">
          <span className="text-[15px] text-muted">Leadership & handover</span>
          <h1 className="text-[40px] leading-none sm:text-5xl">Nothing gets lost at handover</h1>
          <p className="mt-1 text-[17px] leading-normal text-[#3C4C75]">
            Every role keeps a living handover note, and every account is owned by the hub, not by a person.
          </p>
        </div>
        {manages ? (
          <div className="flex flex-wrap gap-2.5">
            <Button variant="secondary" onClick={exportNotes} disabled={!view}>
              Export all notes
            </Button>
            <Button onClick={() => void startSeason()} disabled={starting}>
              {starting ? 'Starting…' : 'Start handover season'}
            </Button>
          </div>
        ) : null}
      </header>

      {notice ? <p role="status" className="rounded-2xl border border-line bg-white px-4 py-3 text-[15px]">{notice}</p> : null}
      {actionError ? <ErrorNote>{actionError}</ErrorNote> : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {!view && loading ? <Spinner /> : null}

      {view && data ? (
        <>
          {view.rows.length ? (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
              <div className={seesAll ? 'min-w-0 xl:col-span-2' : 'min-w-0 xl:col-span-3'}>
                <div className="overflow-x-auto">
                  <table className="data-table min-w-[720px]">
                    <thead>
                      <tr>
                        <th scope="col" style={{ width: '28%' }}>Role</th>
                        <th scope="col" style={{ width: '26%' }}>Held by ({hubYear})</th>
                        <th scope="col" style={{ width: '16%' }}>Handover note</th>
                        <th scope="col" style={{ width: '20%' }}>Next holder</th>
                        <th scope="col" style={{ width: '10%' }}>
                          <span className="sr-only">Open</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.rows.map(({ role, note }) => {
                        const holder = note?.holder_id ? view.people.get(note.holder_id) : null
                        const next = note?.next_holder_id ? view.people.get(note.next_holder_id) : null
                        const st = note ? STATUS[note.status] : null
                        const photo = holder?.photo_path ? photos[holder.photo_path] : null
                        return (
                          <tr key={role.id} className={role.id === selectedId ? 'bg-[#F6F8FB]' : undefined}>
                            <th scope="row">{role.title}</th>
                            <td>
                              {holder ? (
                                photo ? (
                                  <span className="flex items-center gap-2.5">
                                    <Avatar name={holder.full_name} url={photo} size={32} />
                                    <span>{holder.full_name}</span>
                                  </span>
                                ) : (
                                  <span className="text-muted">{holder.full_name}</span>
                                )
                              ) : (
                                <span className="text-muted">Not assigned</span>
                              )}
                            </td>
                            <td>{st ? <Pill tone={st.tone}>{st.label}</Pill> : <Pill tone="grey">No note yet</Pill>}</td>
                            <td className="text-muted">{next ? next.full_name : 'Not chosen yet'}</td>
                            <td>
                              <button
                                type="button"
                                onClick={() => open(role.id)}
                                aria-label={`Open the ${role.title} handover note`}
                                className="cursor-pointer font-semibold text-blue hover:text-navy hover:underline"
                              >
                                Open
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {seesAll ? (
                <Card>
                  <h2 className="text-[26px]">Handover readiness</h2>
                  <div className="font-heading text-[56px] leading-none">
                    {view.done} of {view.rows.length}
                  </div>
                  <ProgressBar percent={view.rows.length ? (view.done / view.rows.length) * 100 : 0} height={10} />
                  <p className="text-[15px] leading-normal text-[#3C4C75]">
                    Roles with a finished handover note.
                    {data.handoverDate ? ` Handover day is ${dayMonth(data.handoverDate)} ${data.handoverDate.slice(0, 4)}.` : ''}
                  </p>
                  <div className="flex flex-col gap-2.5 text-[15px]">
                    <div className="flex justify-between">
                      <span>Notes finished</span>
                      <strong>{view.done}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>In progress</span>
                      <strong>{view.inProgress}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Not started</span>
                      <strong>{view.notStarted}</strong>
                    </div>
                  </div>
                </Card>
              ) : null}
            </div>
          ) : (
            <Card>
              <h2 className="text-[26px]">No handover notes for {hubYear} yet</h2>
              <p className="text-[15px] text-muted">
                {manages
                  ? 'Start handover season to create a note for every leadership role and give it to this year’s holder.'
                  : 'Notes appear here once the Curators start handover season.'}
              </p>
            </Card>
          )}

          {selected ? (
            <div ref={noteRef} className="scroll-mt-6">
              <NotePanel
                key={selected.role.id}
                role={selected.role}
                note={selected.note}
                roles={data.roles}
                accounts={data.accounts.filter((a) => a.owner_role_id === selected.role.id)}
                people={view.people}
                allPeople={data.people}
                manages={manages}
                onChanged={() => void reload()}
              />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

/** "Uthman, Curator": first names for people, role titles for "whoever holds it" */
function accessText(account: Account, people: Map<string, Person>, roles: Role[]): string {
  return account.access
    .map((a) =>
      a.profile_id ? firstName(people.get(a.profile_id)?.full_name ?? 'Unknown') : (roles.find((r) => r.id === a.role_id)?.title ?? 'A former role'),
    )
    .join(', ')
}

const currentShapers = (people: Person[]) => people.filter((p) => ['super_admin', 'admin', 'shaper'].includes(p.workspace_role ?? ''))

function NotePanel({
  role,
  note,
  roles,
  accounts,
  people,
  allPeople,
  manages,
  onChanged,
}: {
  role: Role
  note: Note | null
  roles: Role[]
  accounts: Account[]
  people: Map<string, Person>
  allPeople: Person[]
  manages: boolean
  onChanged: () => void
}) {
  const me = useMe()
  const isHolder = !!note && note.holder_id === me.profileId && isCurrentShaper(me)
  const canEdit = !!note && (manages || isHolder)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<Record<SectionKey, string>>(() => toDraft(note))
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [holdersOpen, setHoldersOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState<Account | 'new' | null>(null)

  async function save(status: Status | null) {
    if (!note) return
    setBusy(status === 'done' ? 'done' : status ? 'status' : 'draft')
    setError(null)
    try {
      const fields: Partial<Note> = {}
      if (editing) for (const s of SECTIONS) fields[s.key] = fromDraft(draft[s.key])
      // Saving a draft moves an untouched note to "in progress"; a finished note stays finished
      fields.status = status ?? (note.status === 'not_started' ? 'in_progress' : note.status)
      const { data, error: err } = await supabase.from('handover_notes').update(fields).eq('id', note.id).select('id')
      if (err) throw err
      if (!data?.length) throw new Error("You don't have permission to do that.")
      setEditing(false)
      onChanged()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(null)
    }
  }

  const holder = note?.holder_id ? people.get(note.holder_id) : null
  const next = note?.next_holder_id ? people.get(note.next_holder_id) : null

  return (
    <Card className="gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2 text-sm text-muted">
            Handover note
            {note ? <Pill tone={STATUS[note.status].tone}>{STATUS[note.status].label}</Pill> : null}
          </span>
          <h2 className="text-[30px] leading-tight">{role.title}</h2>
          {note ? (
            <span className="text-sm text-muted">
              Held by {holder?.full_name ?? 'nobody yet'} · Next holder: {next?.full_name ?? 'not chosen yet'}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2.5">
          {manages && note ? (
            <Button variant="secondary" onClick={() => setHoldersOpen(true)}>
              Change holders
            </Button>
          ) : null}
          {canEdit && note ? (
            editing ? (
              <>
                <Button variant="secondary" onClick={() => setEditing(false)} disabled={!!busy}>
                  Cancel
                </Button>
                <Button variant="secondary" onClick={() => void save(null)} disabled={!!busy}>
                  {busy === 'draft' ? 'Saving…' : 'Save draft'}
                </Button>
                <Button onClick={() => void save('done')} disabled={!!busy}>
                  {busy === 'done' ? 'Saving…' : 'Mark as done'}
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDraft(toDraft(note))
                    setEditing(true)
                  }}
                >
                  Edit note
                </Button>
                {note.status === 'done' ? (
                  <Button variant="secondary" onClick={() => void save('in_progress')} disabled={!!busy}>
                    {busy === 'status' ? 'Saving…' : 'Reopen note'}
                  </Button>
                ) : (
                  <Button onClick={() => void save('done')} disabled={!!busy}>
                    {busy === 'done' ? 'Saving…' : 'Mark as done'}
                  </Button>
                )}
              </>
            )
          ) : null}
        </div>
      </div>

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      {note ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {SECTIONS.map((s) => (
            <div key={s.key} className="flex flex-col gap-2">
              {editing ? (
                <Field label={s.title} hint="One point per line">
                  {(id) => (
                    <textarea
                      id={id}
                      rows={4}
                      className={textareaClass}
                      value={draft[s.key]}
                      onChange={(e) => setDraft((d) => ({ ...d, [s.key]: e.target.value }))}
                    />
                  )}
                </Field>
              ) : (
                <>
                  <h3 className="text-xl">{s.title}</h3>
                  {note[s.key].length ? (
                    <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-normal text-[#2B3B66]">
                      {note[s.key].map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[15px] text-muted">Nothing written yet.</p>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[15px] text-muted">
          This role has no note for this hub year yet.{manages ? ' Start handover season to create one.' : ''}
        </p>
      )}

      <AccountsSection
        role={role}
        roles={roles}
        accounts={accounts}
        people={people}
        canEdit={manages || isHolder}
        onEdit={(a) => setAccountOpen(a)}
      />

      {note && holdersOpen ? (
        <HoldersModal note={note} role={role} people={currentShapers(allPeople)} onClose={() => setHoldersOpen(false)} onSaved={onChanged} />
      ) : null}
      {accountOpen ? (
        <AccountModal
          account={accountOpen === 'new' ? null : accountOpen}
          role={role}
          roles={roles}
          people={currentShapers(allPeople)}
          canTrash={manages}
          onClose={() => setAccountOpen(null)}
          onSaved={onChanged}
        />
      ) : null}
    </Card>
  )
}

const toDraft = (note: Note | null): Record<SectionKey, string> => ({
  role_summary: note?.role_summary.join('\n') ?? '',
  recurring_tasks: note?.recurring_tasks.join('\n') ?? '',
  open_items: note?.open_items.join('\n') ?? '',
  key_contacts: note?.key_contacts.join('\n') ?? '',
})

const fromDraft = (text: string) =>
  text
    .split('\n')
    .map((l) => l.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean)

function AccountsSection({
  role,
  roles,
  accounts,
  people,
  canEdit,
  onEdit,
}: {
  role: Role
  roles: Role[]
  accounts: Account[]
  people: Map<string, Person>
  canEdit: boolean
  onEdit: (a: Account | 'new') => void
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xl">Hub-owned accounts this role controls</h3>
        {canEdit ? (
          <Button variant="secondary" onClick={() => onEdit('new')}>
            Add account
          </Button>
        ) : null}
      </div>
      <p className="text-[15px] text-[#3C4C75]">Passwords live in the hub password manager, never here. This list only shows who has access.</p>
      {accounts.length ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {accounts.map((a) => (
            <div key={a.id} className="flex flex-col gap-1 rounded-[14px] border border-line p-3.5">
              <div className="flex items-start justify-between gap-2">
                <strong className="text-[15px]">{a.name}</strong>
                {canEdit ? <LinkButton onClick={() => onEdit(a)} label={`Edit ${a.name}`}>Edit</LinkButton> : null}
              </div>
              <span className="text-sm text-muted">{accessText(a, people, roles) || 'Nobody listed yet'}</span>
              {a.notes ? <span className="text-sm text-[#3C4C75]">{a.notes}</span> : null}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[15px] text-muted">No accounts listed for {role.title} yet.</p>
      )}
    </div>
  )
}

function HoldersModal({
  note,
  role,
  people,
  onClose,
  onSaved,
}: {
  note: Note
  role: Role
  people: Person[]
  onClose: () => void
  onSaved: () => void
}) {
  const [holder, setHolder] = useState(note.holder_id ?? '')
  const [next, setNext] = useState(note.next_holder_id ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const { data, error: err } = await supabase
        .from('handover_notes')
        .update({ holder_id: holder || null, next_holder_id: next || null })
        .eq('id', note.id)
        .select('id')
      if (err) throw err
      if (!data?.length) throw new Error("You don't have permission to do that.")
      onSaved()
      onClose()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`Holders: ${role.title}`} open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Held by this hub year" hint="They write the handover note and look after this role’s accounts.">
          {(id) => (
            <select id={id} className={selectClass} value={holder} onChange={(e) => setHolder(e.target.value)}>
              <option value="">Nobody yet</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Next holder" hint="They can read this note before handover day.">
          {(id) => (
            <select id={id} className={selectClass} value={next} onChange={(e) => setNext(e.target.value)}>
              <option value="">Not chosen yet</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          )}
        </Field>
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

function AccountModal({
  account,
  role,
  roles,
  people,
  canTrash,
  onClose,
  onSaved,
}: {
  account: Account | null
  role: Role
  roles: Role[]
  people: Person[]
  canTrash: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(account?.name ?? '')
  const [notes, setNotes] = useState(account?.notes ?? '')
  const [personIds, setPersonIds] = useState<string[]>(() => account?.access.flatMap((a) => (a.profile_id ? [a.profile_id] : [])) ?? [])
  const [roleIds, setRoleIds] = useState<string[]>(() => account?.access.flatMap((a) => (a.role_id ? [a.role_id] : [])) ?? [])
  const [busy, setBusy] = useState<'save' | 'trash' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmTrash, setConfirmTrash] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) {
      setError('Give the account a name.')
      return
    }
    setBusy('save')
    setError(null)
    try {
      let id = account?.id
      const fields = { name: name.trim(), notes: notes.trim() || null }
      if (id) {
        const { data, error: err } = await supabase.from('hub_accounts').update(fields).eq('id', id).select('id')
        if (err) throw err
        if (!data?.length) throw new Error("You don't have permission to do that.")
      } else {
        const { data, error: err } = await supabase
          .from('hub_accounts')
          .insert({ ...fields, owner_role_id: role.id })
          .select('id')
          .single()
        if (err) throw err
        id = (data as { id: string }).id
      }

      // Access rows can't be updated, so remove the ones that went and add the new ones
      const old = account?.access ?? []
      const gone = old.filter((a) => (a.profile_id ? !personIds.includes(a.profile_id) : !roleIds.includes(a.role_id ?? ''))).map((a) => a.id)
      const added = [
        ...personIds.filter((p) => !old.some((a) => a.profile_id === p)).map((p) => ({ account_id: id, profile_id: p, role_id: null })),
        ...roleIds.filter((r) => !old.some((a) => a.role_id === r)).map((r) => ({ account_id: id, profile_id: null, role_id: r })),
      ]
      if (gone.length) {
        const { error: err } = await supabase.from('hub_account_access').delete().in('id', gone)
        if (err) throw err
      }
      if (added.length) {
        const { error: err } = await supabase.from('hub_account_access').insert(added)
        if (err) throw err
      }
      onSaved()
      onClose()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(null)
    }
  }

  async function trash() {
    if (!account) return
    setBusy('trash')
    setError(null)
    try {
      const { count, error: err } = await supabase
        .from('hub_accounts')
        .update({ deleted_at: new Date().toISOString() }, { count: 'exact' })
        .eq('id', account.id)
      if (err) throw err
      if (count === 0) throw new Error("You don't have permission to do that.")
      onSaved()
      onClose()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(null)
    }
  }

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

  return (
    <Modal title={account ? `Edit ${account.name}` : `Add an account for ${role.title}`} open onClose={onClose}>
      {confirmTrash ? (
        <div className="flex flex-col gap-4">
          <p className="text-[15px] leading-normal text-[#3C4C75]">
            {account?.name} goes to the trash for 30 days and can be restored from there. After that it is deleted for good.
          </p>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <div className="flex flex-wrap gap-2.5">
            <Button onClick={() => void trash()} disabled={!!busy}>
              {busy === 'trash' ? 'Deleting…' : 'Move to trash'}
            </Button>
            <Button variant="secondary" onClick={() => setConfirmTrash(false)}>
              Back
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Account" hint="For example: Website hosting, Hub email, Instagram">
            {(id) => <input id={id} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />}
          </Field>
          <Field label="Notes (optional)" hint="Never put passwords here. They live in the hub password manager.">
            {(id) => <textarea id={id} rows={2} className={textareaClass} value={notes} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-[15px] font-semibold">Roles with access (whoever holds them)</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {roles.map((r) => (
                <label key={r.id} className="flex min-h-8 cursor-pointer items-center gap-2 text-[15px]">
                  <input type="checkbox" className="size-4 accent-[#155597]" checked={roleIds.includes(r.id)} onChange={() => setRoleIds((l) => toggle(l, r.id))} />
                  {r.title}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-[15px] font-semibold">People with access</legend>
            <div className="grid max-h-56 grid-cols-1 gap-y-1 overflow-y-auto rounded-[14px] border border-line p-3 sm:grid-cols-2">
              {people.map((p) => (
                <label key={p.id} className="flex min-h-8 cursor-pointer items-center gap-2 text-[15px]">
                  <input type="checkbox" className="size-4 accent-[#155597]" checked={personIds.includes(p.id)} onChange={() => setPersonIds((l) => toggle(l, p.id))} />
                  {p.full_name}
                </label>
              ))}
            </div>
          </fieldset>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <div className="flex flex-wrap items-center gap-2.5">
            <Button type="submit" disabled={!!busy}>
              {busy === 'save' ? 'Saving…' : 'Save'}
            </Button>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            {account && canTrash ? (
              <span className="ml-auto">
                <LinkButton danger onClick={() => setConfirmTrash(true)}>
                  Delete account
                </LinkButton>
              </span>
            ) : null}
          </div>
        </form>
      )}
    </Modal>
  )
}
