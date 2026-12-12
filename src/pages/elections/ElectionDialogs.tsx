import { useState, type FormEvent, type ReactNode } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { Button, ErrorNote, Field, Modal, friendlyError, textareaClass } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { selectClass } from '../projects/shared'
import { dayAndTime, downloadCsv, type Candidate, type Election, type Position } from './shared'

// The small dialogs on the Elections pages: nominating yourself, withdrawing, the Chair's decisions, publishing,
// and the eligibility list.

/** Asks before doing something, and shows the database's answer if it refuses */
export function ConfirmModal({
  title,
  children,
  label,
  busyLabel,
  run,
  onClose,
}: {
  title: string
  children: ReactNode
  label: string
  busyLabel: string
  run: () => Promise<void>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await run()
    } catch (e) {
      setError(friendlyError(e))
      setBusy(false)
    }
  }
  return (
    <Modal title={title} open onClose={onClose}>
      <div className="flex flex-col gap-3 text-[15px] leading-normal text-[#3C4C75]">{children}</div>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={confirm} disabled={busy}>
          {busy ? busyLabel : label}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Modal>
  )
}

/** A required note: rejecting a nomination, or asking a candidate for changes */
export function NoteModal({
  title,
  intro,
  fieldLabel,
  label,
  run,
  onClose,
}: {
  title: string
  intro: string
  fieldLabel: string
  label: string
  run: (note: string) => Promise<void>
  onClose: () => void
}) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!note.trim()) return
    setBusy(true)
    setError(null)
    try {
      await run(note.trim())
    } catch (err) {
      setError(friendlyError(err))
      setBusy(false)
    }
  }
  return (
    <Modal title={title} open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-[15px] leading-normal text-[#3C4C75]">{intro}</p>
        <Field label={fieldLabel} hint="Up to 500 characters">
          {(id) => (
            <textarea id={id} required maxLength={500} rows={4} value={note} onChange={(e) => setNote(e.target.value)} className={textareaClass} />
          )}
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy || !note.trim()}>
            {busy ? 'Saving…' : label}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** A current Shaper nominates themself for one position (guard_candidate() in 017) */
export function NominateModal({
  election,
  positions,
  onClose,
  onDone,
}: {
  election: Election
  positions: Position[]
  onClose: () => void
  onDone: (message: string) => void
}) {
  const me = useMe()
  const [positionId, setPositionId] = useState(positions[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!positionId) return
    setBusy(true)
    setError(null)
    const { error } = await supabase
      .from('election_candidates')
      .insert({ election_id: election.id, position_id: positionId, profile_id: me.profileId })
    if (error) {
      setError(friendlyError(error))
      setBusy(false)
      return
    }
    onDone(`You nominated yourself for ${positions.find((p) => p.id === positionId)?.title}. The Elections Chair will accept or reject it.`)
  }
  return (
    <Modal title="Nominate yourself" open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          You can stand for one position. The Elections Chair accepts or rejects each nomination. Once yours is
          accepted, you write your campaign page, using the same template as every other candidate.
        </p>
        <Field label="Position">
          {(id) => (
            <select id={id} value={positionId} onChange={(e) => setPositionId(e.target.value)} className={selectClass}>
              {positions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          )}
        </Field>
        {election.nominations_close_at ? (
          <p className="text-sm text-muted">Nominations close on {dayAndTime(election.nominations_close_at)}.</p>
        ) : null}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy || !positionId}>
            {busy ? 'Sending…' : 'Nominate me'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export async function withdraw(candidate: Candidate) {
  const { error, count } = await supabase
    .from('election_candidates')
    .update({ status: 'withdrawn' }, { count: 'exact' })
    .eq('id', candidate.id)
  if (error) throw error
  if (count === 0) throw new Error("You don't have permission to do that.")
}

export async function decideNomination(candidate: Candidate, approve: boolean, note?: string) {
  const { error } = await supabase.rpc('decide_nomination', { p_candidate: candidate.id, p_approve: approve, p_note: note ?? null })
  if (error) throw error
}

export type EligibleRow = { profile_id: string; full_name: string; frozen: boolean }

export function eligibilityCsv(election: Election, rows: EligibleRow[]) {
  downloadCsv(`ags-${election.year}-eligibility.csv`, ['Name'], rows.map((r) => [r.full_name]))
}

/** "See the list": the frozen list, or before it freezes the Shapers who would be on it */
export function EligibilityModal({ election, rows, onClose }: { election: Election; rows: EligibleRow[]; onClose: () => void }) {
  const frozen = rows[0]?.frozen ?? !!election.eligibility_frozen_at
  return (
    <Modal title="Eligibility list" open onClose={onClose}>
      <p className="text-[15px] leading-normal text-[#3C4C75]">
        {frozen
          ? `${rows.length} Shapers can vote. The list was frozen when nominations closed, so later membership changes don't affect it.`
          : `${rows.length} current Shapers would be on the list today. It freezes when nominations close.`}
      </p>
      <ol className="flex max-h-[50vh] flex-col overflow-y-auto rounded-2xl border border-line">
        {rows.map((r, i) => (
          <li key={r.profile_id} className="flex gap-3 border-b border-[#E1E7EF] px-4 py-2.5 text-[15px] last:border-b-0">
            <span className="w-7 flex-none text-right text-muted">{i + 1}</span>
            <span>{r.full_name}</span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2.5">
        <Button variant="secondary" onClick={() => eligibilityCsv(election, rows)}>
          Download
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </Modal>
  )
}
