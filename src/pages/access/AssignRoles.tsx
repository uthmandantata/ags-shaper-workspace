import { useMemo, useState } from 'react'
import { Button, ErrorNote, Field, Modal, inputClass } from '../../components/ui'
import type { CommitteeRole, WorkspaceRole } from '../../lib/access'
import { supabase } from '../../lib/supabase'
import { selectClass } from '../projects/shared'
import { ResultBox } from './ResultBox'
import { COMMITTEE_ROLES, WORKSPACE_ROLES, accessError, approverNames, workspaceRoleLabel, type AccessData } from './shared'

// "Assign roles" (design/Access.dc.html): one member's workspace role and committee roles for the current hub year,
// saved in one go through assign_roles() in 015_roles_access.sql. Picking "Super admin" files a request that the
// Curator and the Technology lead must both approve; the role itself doesn't change until they do.

type Row = { key: number; committee_id: string; role: CommitteeRole; title: string }

const ROLE_PHRASE: Record<WorkspaceRole | 'none', string> = {
  super_admin: 'is a super admin',
  admin: 'is an admin',
  shaper: 'is a Shaper',
  alumni: 'is now alumni',
  none: 'has no access',
}

let nextKey = 1

export default function AssignRoles({
  data,
  hubYear,
  initialPersonId,
  onClose,
  onSaved,
}: {
  data: AccessData
  hubYear: string | null
  initialPersonId: string | null
  onClose: () => void
  onSaved: (message: string, personId: string) => void
}) {
  const [personId, setPersonId] = useState<string>(initialPersonId ?? '')
  const person = data.people.find((p) => p.id === personId) ?? null
  const [role, setRole] = useState<WorkspaceRole | null>(person?.workspace_role ?? null)
  const [rows, setRows] = useState<Row[]>(() => rowsFor(data, initialPersonId))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pending = data.requests.find((r) => r.target_profile_id === personId) ?? null
  const approvers = approverNames(data)
  const currentRole = person?.workspace_role ?? null
  const canHoldCommittees = role === 'super_admin' || role === 'admin' || role === 'shaper'
  const asksForSuperAdmin = role === 'super_admin' && currentRole !== 'super_admin'
  const committeeName = (id: string) => data.committees.find((c) => c.id === id)?.name ?? ''

  const pick = (id: string) => {
    setPersonId(id)
    setRole(data.people.find((p) => p.id === id)?.workspace_role ?? null)
    setRows(rowsFor(data, id))
    setError(null)
  }

  const held = useMemo(
    () =>
      canHoldCommittees
        ? rows.filter((r) => r.committee_id).map((r) => ({ slug: data.committees.find((c) => c.id === r.committee_id)?.slug ?? '', role: r.role }))
        : [],
    [rows, canHoldCommittees, data.committees],
  )

  const used = new Set(rows.map((r) => r.committee_id))
  const firstFree = data.committees.find((c) => !used.has(c.id))?.id ?? ''

  const save = async () => {
    if (!person) return
    setSaving(true)
    setError(null)
    const list = canHoldCommittees
      ? rows.filter((r) => r.committee_id).map((r) => ({ committee_id: r.committee_id, role: r.role, title: r.title.trim() || null }))
      : []
    const { data: result, error: err } = await supabase.rpc('assign_roles', { p_profile: person.id, p_role: role, p_committees: list })
    setSaving(false)
    if (err) {
      setError(accessError(err))
      return
    }
    onSaved(
      result === 'requested'
        ? `Saved ${person.full_name}'s committee roles, and asked for them to be made a super admin. ${approvers.curator} (Curator) and ${approvers.tech} (Technology lead) must both approve.`
        : `Saved. ${person.full_name} ${ROLE_PHRASE[role ?? 'none']}${
            list.length ? `, with ${list.length} committee role${list.length === 1 ? '' : 's'} for ${hubYear ?? 'this hub year'}` : ''
          }.`,
      person.id,
    )
  }

  return (
    <Modal title="Assign roles" open onClose={onClose} wide>
      <div className="flex flex-col gap-5">
        <Field label="Member">
          {(id) => (
            <select id={id} value={personId} onChange={(e) => pick(e.target.value)} className={selectClass}>
              <option value="" disabled>
                Pick a member
              </option>
              {data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} ({workspaceRoleLabel(p.workspace_role)})
                </option>
              ))}
            </select>
          )}
        </Field>

        {person ? (
          <>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-[15px] font-semibold">Workspace role</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {WORKSPACE_ROLES.map((r) => {
                  const isSuper = r.value === 'super_admin'
                  const blocked =
                    isSuper && currentRole !== 'super_admin' && (!!pending || (currentRole !== 'admin' && currentRole !== 'shaper'))
                  const hint = isSuper && currentRole !== 'super_admin'
                    ? pending
                      ? 'A request is already waiting for approval (see the top of the page).'
                      : currentRole !== 'admin' && currentRole !== 'shaper'
                        ? 'Make them a Shaper or admin first.'
                        : r.hint
                    : r.hint
                  return (
                    <label
                      key={r.label}
                      className={`flex gap-3 rounded-2xl border p-3 ${role === r.value ? 'border-blue bg-[#F6F8FB]' : 'border-line'} ${blocked ? 'opacity-60' : 'cursor-pointer'}`}
                    >
                      <input
                        type="radio"
                        name="workspace-role"
                        checked={role === r.value}
                        disabled={blocked}
                        onChange={() => setRole(r.value)}
                        className="mt-1 size-5 flex-none accent-[#155597]"
                      />
                      <span className="flex flex-col gap-0.5">
                        <span className="text-[15px] font-semibold">
                          {r.label}
                          {currentRole === r.value ? <span className="font-normal text-muted"> (now)</span> : null}
                        </span>
                        <span className="text-[13px] leading-snug text-muted">{hint}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
              {asksForSuperAdmin ? (
                <p className="rounded-2xl bg-[#FDF0D5] px-4 py-3 text-[14px] leading-normal text-[#7A4E00]">
                  This sends a request. {person.full_name} stays {workspaceRoleLabel(currentRole) === 'Admin' ? 'an admin' : 'a Shaper'} until{' '}
                  {approvers.curator} (Curator) and {approvers.tech} (Technology lead) both approve.
                </p>
              ) : null}
            </fieldset>

            <fieldset className="flex flex-col gap-3">
              <legend className="mb-1 text-[15px] font-semibold">Committee roles for {hubYear ?? 'this hub year'}</legend>
              {canHoldCommittees ? (
                <>
                  {rows.length ? (
                    <ul className="flex flex-col gap-2">
                      {rows.map((r) => (
                        <li key={r.key} className="grid grid-cols-1 gap-2 rounded-2xl border border-line p-3 sm:grid-cols-[1.6fr_1fr_1.4fr_auto] sm:items-center sm:border-0 sm:p-0">
                          <select
                            aria-label="Committee"
                            value={r.committee_id}
                            onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, committee_id: e.target.value } : x)))}
                            className={selectClass}
                          >
                            {data.committees
                              .filter((c) => c.id === r.committee_id || !used.has(c.id))
                              .map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                          </select>
                          <select
                            aria-label={`Role in ${committeeName(r.committee_id)}`}
                            value={r.role}
                            onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, role: e.target.value as CommitteeRole } : x)))}
                            className={selectClass}
                          >
                            {COMMITTEE_ROLES.map((c) => (
                              <option key={c.value} value={c.value}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                          <input
                            aria-label={`Title in ${committeeName(r.committee_id)} (optional)`}
                            placeholder="Title, e.g. Curator (optional)"
                            value={r.title}
                            maxLength={80}
                            onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, title: e.target.value } : x)))}
                            className={inputClass}
                          />
                          <button
                            type="button"
                            onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
                            aria-label={`Remove ${committeeName(r.committee_id)}`}
                            className="min-h-11 cursor-pointer px-2 text-sm font-semibold text-[#A30D4C] hover:underline"
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[15px] text-muted">No committee roles this hub year.</p>
                  )}
                  {firstFree ? (
                    <Button
                      variant="secondary"
                      className="self-start"
                      onClick={() => setRows([...rows, { key: nextKey++, committee_id: firstFree, role: 'member', title: '' }])}
                    >
                      Add a committee
                    </Button>
                  ) : null}
                  <p className="text-[13px] text-muted">Lead, co-lead and chair all count as committee leads. Rights end automatically at handover.</p>
                </>
              ) : (
                <p className="text-[15px] text-muted">
                  {role === 'alumni' ? 'Alumni' : 'People without access'} don’t hold committee roles.
                  {rows.length ? ` Saving removes ${person.full_name}'s ${rows.length} committee role${rows.length === 1 ? '' : 's'} for ${hubYear ?? 'this hub year'}.` : ''}
                </p>
              )}
            </fieldset>

            <ResultBox
              name={person.full_name}
              role={role}
              held={held}
              data={data}
              prefix={asksForSuperAdmin ? 'Once approved' : 'Result'}
              committees={canHoldCommittees ? rows.filter((r) => r.committee_id).map((r) => ({ name: committeeName(r.committee_id), role: r.role })) : []}
            />
          </>
        ) : null}

        {error ? <ErrorNote>{error}</ErrorNote> : null}

        <div className="flex flex-wrap justify-end gap-2.5">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={!person || saving}>
            {saving ? 'Saving…' : asksForSuperAdmin ? 'Save and send request' : 'Save roles'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function rowsFor(data: AccessData, personId: string | null): Row[] {
  if (!personId) return []
  return data.memberships
    .filter((m) => m.profile_id === personId)
    .sort((a, b) => a.committee.sort_order - b.committee.sort_order)
    .map((m) => ({ key: nextKey++, committee_id: m.committee_id, role: m.role, title: m.title ?? '' }))
}
