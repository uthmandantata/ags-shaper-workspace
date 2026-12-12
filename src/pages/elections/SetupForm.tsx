import { useEffect, useState, type FormEvent } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { Button, ErrorNote, Field, Modal, friendlyError, inputClass, textareaClass } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { selectClass } from '../projects/shared'
import { fromInput, phaseOf, toInput, type Candidate, type Election, type Position } from './shared'

// The Elections Chair's forms: starting an election, and its setup (observer, timeline, positions, rules).
// guard_election() and guard_election_position() in 004 / 017 decide what can still change in each step.

/** "Set up an election": the Chair names it; everything else goes in the setup form that opens next */
export function NewElectionModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const me = useMe()
  const next = new Date().getFullYear() + 1
  const [title, setTitle] = useState(`${next} leadership election`)
  const [year, setYear] = useState(String(next))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error } = await supabase
      .from('elections')
      .insert({ title: title.trim(), year: Number(year), chair_id: me.profileId })
      .select('id')
      .single()
    if (error || !data) {
      setError(friendlyError(error))
      setBusy(false)
      return
    }
    onCreated(data.id as string)
  }

  return (
    <Modal title="Set up an election" open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          You run this election as its Chair. Only you and the observer you name see it until nominations open.
        </p>
        <Field label="Name">
          {(id) => <input id={id} required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />}
        </Field>
        <Field label="Year">
          {(id) => (
            <input id={id} required type="number" min={2020} max={2100} value={year} onChange={(e) => setYear(e.target.value)} className={inputClass} />
          )}
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy || !title.trim()}>
            {busy ? 'Creating…' : 'Create and continue'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}

type ObserverOption = { id: string; full_name: string; workspace_role: string }

const DATE_FIELDS = [
  ['nominations_open_at', 'Nominations open'],
  ['nominations_close_at', 'Nominations close'],
  ['campaign_open_at', 'Campaign starts'],
  ['campaign_close_at', 'Campaign ends'],
  ['voting_open_at', 'Voting opens'],
  ['voting_close_at', 'Voting closes (results open)'],
] as const

type DateKey = (typeof DATE_FIELDS)[number][0]
type PositionRow = { key: string; id: string | null; title: string }

/** Plain-words version of the elections_timeline_order and 004 date checks */
function timelineProblem(d: Record<DateKey, string>): string | null {
  const t = (k: DateKey) => (d[k] ? Date.parse(fromInput(d[k])!) : null)
  const pairs: [DateKey, DateKey, boolean, string][] = [
    ['nominations_open_at', 'nominations_close_at', true, 'Nominations must close after they open.'],
    ['nominations_close_at', 'campaign_open_at', false, 'The campaign starts when nominations close, or later.'],
    ['campaign_open_at', 'campaign_close_at', true, 'The campaign must end after it starts.'],
    ['campaign_close_at', 'voting_open_at', false, 'Voting opens when the campaign ends, or later.'],
    ['nominations_close_at', 'voting_open_at', true, 'Voting opens after nominations close.'],
    ['voting_open_at', 'voting_close_at', true, 'Voting must close after it opens.'],
  ]
  for (const [a, b, strict, message] of pairs) {
    const x = t(a)
    const y = t(b)
    if (x !== null && y !== null && (strict ? y <= x : y < x)) return message
  }
  return null
}

/** The Chair's setup form. What's locked follows the step the election is in. */
export function SetupModal({
  election,
  positions,
  candidates,
  onClose,
  onSaved,
}: {
  election: Election
  positions: Position[]
  candidates: Candidate[]
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const me = useMe()
  const phase = phaseOf(election)
  const draft = phase === 'draft'
  const positionsOpen = phase === 'draft' || phase === 'nominations'
  const timelineOpen = phase === 'draft' || phase === 'nominations' || phase === 'campaign'
  const nominationsCloseOpen = draft || (phase === 'nominations' && !!election.nominations_close_at && Date.now() < Date.parse(election.nominations_close_at))

  const [title, setTitle] = useState(election.title)
  const [year, setYear] = useState(String(election.year))
  const [observerId, setObserverId] = useState(election.observer_id ?? '')
  const [observerLabel, setObserverLabel] = useState(election.observer_label ?? 'Alum')
  const [dates, setDates] = useState<Record<DateKey, string>>(
    () => Object.fromEntries(DATE_FIELDS.map(([k]) => [k, toInput(election[k])])) as Record<DateKey, string>,
  )
  const [rows, setRows] = useState<PositionRow[]>(() =>
    positions.length
      ? positions.map((p) => ({ key: p.id, id: p.id, title: p.title }))
      : ['Curator', 'Vice Curator', 'Hub Secretary'].map((t, i) => ({ key: `new-${i}`, id: null, title: t })),
  )
  const [rules, setRules] = useState(election.rules.join('\n'))
  const [people, setPeople] = useState<ObserverOption[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // The observer is an alum or a member of another hub, never a super admin, never the Chair
  useEffect(() => {
    void supabase
      .from('profiles')
      .select('id, full_name, workspace_role')
      .is('deleted_at', null)
      .in('workspace_role', ['admin', 'shaper', 'alumni'])
      .neq('id', me.profileId)
      .order('full_name')
      .then(({ data }) => setPeople((data ?? []) as ObserverOption[]))
  }, [me.profileId])

  const hasCandidates = (positionId: string | null) => !!positionId && candidates.some((c) => c.position_id === positionId)
  const dateLocked = (k: DateKey) => {
    if (!timelineOpen) return true
    if (draft) return false
    if (k === 'nominations_open_at') return true
    if (k === 'nominations_close_at') return !nominationsCloseOpen
    return false
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const problem = timelineProblem(dates)
    if (problem) return setError(problem)
    const titles = rows.map((r) => r.title.trim()).filter(Boolean)
    if (new Set(titles.map((t) => t.toLowerCase())).size !== titles.length) return setError('Each position needs a different name.')
    const ruleList = rules.split('\n').map((r) => r.trim()).filter(Boolean)
    if (ruleList.length > 12) return setError('Keep the rules to 12 lines or fewer.')

    setBusy(true)
    try {
      const update: Record<string, unknown> = { title: title.trim(), year: Number(year) }
      if (draft) {
        update.observer_id = observerId || null
        update.observer_label = observerId ? observerLabel.trim() || null : null
        update.rules = ruleList
      }
      for (const [k] of DATE_FIELDS) if (!dateLocked(k)) update[k] = fromInput(dates[k])
      const { error: upErr, count } = await supabase.from('elections').update(update, { count: 'exact' }).eq('id', election.id)
      if (upErr) throw upErr
      if (count === 0) throw new Error("You don't have permission to do that.")

      if (positionsOpen) {
        const keep = rows.filter((r) => r.title.trim())
        const removed = positions.filter((p) => !keep.some((r) => r.id === p.id))
        for (const p of removed) {
          const { error } = await supabase.from('election_positions').delete().eq('id', p.id)
          if (error) throw error
        }
        for (const [i, r] of keep.entries()) {
          const sort_order = (i + 1) * 10
          if (r.id) {
            const old = positions.find((p) => p.id === r.id)
            if (old && (old.title !== r.title.trim() || old.sort_order !== sort_order)) {
              const { error } = await supabase.from('election_positions').update({ title: r.title.trim(), sort_order }).eq('id', r.id)
              if (error) throw error
            }
          } else {
            const { error } = await supabase.from('election_positions').insert({ election_id: election.id, title: r.title.trim(), sort_order })
            if (error) throw error
          }
        }
      }
      onSaved('Election setup saved.')
    } catch (err) {
      setError(friendlyError(err))
      setBusy(false)
    }
  }

  const move = (i: number, by: number) =>
    setRows((rs) => {
      const next = [...rs]
      const [r] = next.splice(i, 1)
      next.splice(i + by, 0, r)
      return next
    })

  return (
    <Modal title="Election setup" open onClose={onClose} wide>
      <form onSubmit={submit} className="flex flex-col gap-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[2fr_1fr]">
          <Field label="Name">
            {(id) => <input id={id} required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Year">
            {(id) => (
              <input id={id} required type="number" min={2020} max={2100} value={year} onChange={(e) => setYear(e.target.value)} className={inputClass} />
            )}
          </Field>
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 font-heading text-[22px]">Independent observer</legend>
          <p className="text-sm text-muted">
            An alum or a member of another hub. They check the setup and confirm the count, and cannot stand.
            {draft ? '' : ' Fixed once nominations open.'}
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Observer">
              {(id) => (
                <select id={id} value={observerId} disabled={!draft} onChange={(e) => setObserverId(e.target.value)} className={selectClass}>
                  <option value="">Not named yet</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                      {p.workspace_role === 'alumni' ? ' (alum)' : ''}
                    </option>
                  ))}
                  {election.observer_id && !people.some((p) => p.id === election.observer_id) ? (
                    <option value={election.observer_id}>{election.observer?.full_name ?? 'Current observer'}</option>
                  ) : null}
                </select>
              )}
            </Field>
            <Field label="Shown as" hint="For example “Alum” or “Member, Lagos Hub”">
              {(id) => (
                <input id={id} maxLength={80} value={observerLabel} disabled={!draft || !observerId} onChange={(e) => setObserverLabel(e.target.value)} className={inputClass} />
              )}
            </Field>
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 font-heading text-[22px]">Timeline</legend>
          <p className="text-sm text-muted">
            Abuja time. Nominations close by the clock, and the eligibility list freezes at that moment. Voting runs on one day,
            and results open the moment it closes.
            {timelineOpen ? '' : ' The timeline is fixed once voting starts.'}
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {DATE_FIELDS.map(([k, label]) => (
              <Field key={k} label={label}>
                {(id) => (
                  <input
                    id={id}
                    type="datetime-local"
                    value={dates[k]}
                    disabled={dateLocked(k)}
                    onChange={(e) => setDates((d) => ({ ...d, [k]: e.target.value }))}
                    className={inputClass}
                  />
                )}
              </Field>
            ))}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 font-heading text-[22px]">Positions on the ballot</legend>
          <p className="text-sm text-muted">
            {positionsOpen ? 'In ballot order. A position someone has been nominated for can be renamed but not removed.' : 'Fixed once nominations close.'}
          </p>
          <ol className="flex flex-col gap-2">
            {rows.map((r, i) => (
              <li key={r.key} className="flex items-center gap-2">
                <span className="w-6 flex-none text-right text-sm text-muted">{i + 1}</span>
                <input
                  aria-label={`Position ${i + 1}`}
                  maxLength={80}
                  value={r.title}
                  disabled={!positionsOpen}
                  onChange={(e) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, title: e.target.value } : x)))}
                  className={inputClass}
                />
                {positionsOpen ? (
                  <div className="flex flex-none gap-1">
                    <IconButton label={`Move ${r.title || 'position'} up`} disabled={i === 0} onClick={() => move(i, -1)} path="M12 19V5M5 12l7-7 7 7" />
                    <IconButton label={`Move ${r.title || 'position'} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)} path="M12 5v14M19 12l-7 7-7-7" />
                    <IconButton
                      label={`Remove ${r.title || 'position'}`}
                      disabled={hasCandidates(r.id)}
                      onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                      path="M6 6l12 12M18 6L6 18"
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
          {positionsOpen ? (
            <Button variant="secondary" className="self-start" onClick={() => setRows((rs) => [...rs, { key: `new-${Date.now()}`, id: null, title: '' }])}>
              Add a position
            </Button>
          ) : null}
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 font-heading text-[22px]">Rules</legend>
          <Field label="One rule per line" hint={draft ? 'Shown to every Shaper. Fixed once nominations open. Up to 12 lines.' : 'Fixed once nominations open.'}>
            {(id) => <textarea id={id} rows={6} value={rules} disabled={!draft} onChange={(e) => setRules(e.target.value)} className={textareaClass} />}
          </Field>
        </fieldset>

        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy || !title.trim()}>
            {busy ? 'Saving…' : 'Save setup'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function IconButton({ label, path, disabled, onClick }: { label: string; path: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-11 cursor-pointer items-center justify-center rounded-full border border-line hover:bg-page disabled:cursor-not-allowed disabled:opacity-40"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={path} />
      </svg>
    </button>
  )
}
