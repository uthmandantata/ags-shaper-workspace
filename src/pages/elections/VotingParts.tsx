import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Button, ErrorNote, Field, Modal, friendlyError, inputClass } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { dayAndTime, fromInput, toInput, type Candidate, type Election, type Position } from './shared'

// Pieces shared by the ballot and the turnout and results page (design/Ballot.dc.html, design/Results.dc.html).

/** A link that looks like the 44px pill buttons */
export function ButtonLink({ to, children, variant = 'primary', className = '' }: { to: string; children: ReactNode; variant?: 'primary' | 'secondary'; className?: string }) {
  const look =
    variant === 'primary' ? 'bg-magenta px-[22px] text-white hover:bg-[#A30D4C]' : 'border border-[#B9C6D8] bg-white px-5 text-navy hover:bg-page'
  return (
    <Link to={to} className={`inline-flex min-h-11 items-center justify-center rounded-full text-[15px] font-semibold no-underline hover:no-underline ${look} ${className}`}>
      {children}
    </Link>
  )
}

/**
 * "Check my receipt code": check_receipt() in 004. It says only whether a ballot with that code was counted, never
 * what was on it, so a receipt can't be used to show anyone how its holder voted.
 */
export function ReceiptCheckModal({ election, onClose }: { election: Election; onClose: () => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [found, setFound] = useState<boolean | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!code.trim()) return
    setBusy(true)
    setError(null)
    setFound(null)
    const { data, error } = await supabase.rpc('check_receipt', { p_election: election.id, p_code: code })
    setBusy(false)
    if (error) setError(friendlyError(error))
    else setFound(data === true)
  }

  return (
    <Modal title="Check my receipt code" open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          Type the code you were shown when you voted, for example K7-2Q9-XM. This only tells you whether your ballot was
          counted. It never shows the choices on it.
        </p>
        <Field label="Receipt code">
          {(id) => (
            <input
              id={id}
              value={code}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase())
                setFound(null)
              }}
              autoComplete="off"
              spellCheck={false}
              maxLength={12}
              placeholder="K7-2Q9-XM"
              className={`${inputClass} font-mono tracking-widest`}
            />
          )}
        </Field>
        {found === true ? (
          <p role="status" className="rounded-2xl border border-[#BFE5CE] bg-[#DDF3E6] px-4 py-3 text-[15px] text-[#0E6B3A]">
            Your ballot was counted.
          </p>
        ) : null}
        {found === false ? (
          <p role="status" className="rounded-2xl bg-[#FDF0D5] px-4 py-3 text-[15px] text-[#8A5A00]">
            No ballot with that code was found. Check you typed it exactly as it was shown. If it still isn’t found, tell the
            Elections Chair or the observer.
          </p>
        ) : null}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy || !code.trim()}>
            {busy ? 'Checking…' : 'Check'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** Tomorrow at a given hour, Abuja time, as an <input type="datetime-local"> value */
function tomorrowAt(hour: number): string {
  const day = toInput(new Date(Date.now() + 86_400_000).toISOString()).slice(0, 10)
  return `${day}T${String(hour).padStart(2, '0')}:00`
}

const THREE_DAYS = 3 * 86_400_000

/**
 * The Chair starts a run-off between the candidates tied for a position (start_runoff() in 018). The rule ("Ties go to
 * a run-off within 3 days") is a placeholder until the Elections Chair confirms it, so it is shown, not enforced.
 */
export function RunoffModal({
  election: e,
  position,
  tied,
  eligible,
  onClose,
  onStarted,
}: {
  election: Election
  position: Position
  tied: Candidate[]
  eligible: number
  onClose: () => void
  onStarted: (id: string) => void
}) {
  const [opens, setOpens] = useState(tomorrowAt(9))
  const [closes, setCloses] = useState(tomorrowAt(18))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const closedIso = e.closed_early_at ?? e.voting_close_at
  const closedAt = closedIso ? Date.parse(closedIso) : NaN
  const closesIso = fromInput(closes)
  const late = !!closesIso && Date.parse(closesIso) > closedAt + THREE_DAYS

  async function submit(ev: FormEvent) {
    ev.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.rpc('start_runoff', {
      p_election: e.id,
      p_position: position.id,
      p_voting_open_at: fromInput(opens),
      p_voting_close_at: closesIso,
    })
    if (error) {
      setError(friendlyError(error))
      setBusy(false)
      return
    }
    onStarted(data as string)
  }

  return (
    <Modal title={`Start a run-off for ${position.title}`} open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          Between {tied.map((c) => c.full_name).join(' and ')}. Their campaign pages carry over as they were published, and
          the same {eligible} Shapers on this election’s frozen list can vote. The observer and the rules stay the same.
          Nothing else needs setting up.
        </p>
        <div className="rounded-2xl bg-[#FDF0D5] px-4 py-3 text-[15px] leading-normal text-[#8A5A00]">
          <strong>Placeholder rule:</strong> “Ties go to a run-off within 3 days.” Confirm this against the hub’s election
          rules before you rely on it. The app shows the rule but doesn’t enforce it.
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Voting opens" hint="Abuja time">
            {(id) => <input id={id} type="datetime-local" required value={opens} onChange={(ev) => setOpens(ev.target.value)} className={inputClass} />}
          </Field>
          <Field label="Voting closes" hint="Results open at this moment">
            {(id) => <input id={id} type="datetime-local" required value={closes} onChange={(ev) => setCloses(ev.target.value)} className={inputClass} />}
          </Field>
        </div>
        {late && closedIso ? (
          <p className="text-[15px] text-[#8A5A00]">This closes more than 3 days after voting closed ({dayAndTime(closedIso)}).</p>
        ) : null}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy || !opens || !closes}>
            {busy ? 'Starting…' : 'Start the run-off'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}
