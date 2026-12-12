import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useMe } from '../../auth/AuthProvider'
import { Button, Card, ErrorNote, Modal, Pill, Spinner, friendlyError } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import { ButtonLink } from './VotingParts'
import {
  ELECTION_COLUMNS,
  ballotLetter,
  clock,
  dayAndTime,
  dayMonthOf,
  haveIVoted,
  loadBallotCandidates,
  loadPositions,
  onEligibilityList,
  phaseOf,
  type Candidate,
  type Election,
  type Position,
} from './shared'

// design/Ballot.dc.html: one choice per position, blanks allowed, a review panel and "Submit my vote" with a final
// confirm. cast_vote() in 004 writes "who voted" and "the ballot" apart, in one transaction, and returns a receipt
// code that is shown here once and never stored. A Shaper who has voted sees "You have voted", never their choices:
// nothing in the database links them to their ballot, and this page forgets the choices once they are sent.

type Loaded = {
  election: Election
  positions: Position[]
  candidates: Candidate[]
  eligible: boolean
  voted: boolean
} | null

async function load(id: string, profileId: string): Promise<Loaded> {
  const e = must(await supabase.from('elections').select(ELECTION_COLUMNS).eq('id', id).maybeSingle()) as unknown as Election | null
  if (!e) return null
  const [positions, candidates, eligible, voted] = await Promise.all([
    loadPositions(id),
    loadBallotCandidates(id),
    e.eligibility_frozen_at ? onEligibilityList(id, profileId) : Promise.resolve(false),
    haveIVoted(id),
  ])
  return { election: e, positions, candidates, eligible, voted }
}

/** Position id -> candidate id. Only for this visit; never saved anywhere. */
type Choices = Record<string, string>

export default function Ballot() {
  const { id = '' } = useParams()
  const me = useMe()
  const { data, error, loading, reload } = useAsync(() => load(id, me.profileId), [id, me.profileId])
  const [choices, setChoices] = useState<Choices>({})
  const [confirming, setConfirming] = useState(false)
  const [receipt, setReceipt] = useState<string | null>(null)

  // The receipt is shown once: warn before leaving the page while it is on screen
  useEffect(() => {
    if (!receipt) return
    const warn = (ev: BeforeUnloadEvent) => ev.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [receipt])

  const e = data?.election ?? null
  const phase = e ? phaseOf(e) : null
  const header = (
    <header className="flex max-w-[760px] flex-col gap-1.5">
      <nav aria-label="Breadcrumb" className="text-[15px] text-muted">
        <Link to={e ? `/elections?election=${e.id}` : '/elections'} className="text-blue hover:text-navy hover:underline">
          Elections
        </Link>
        {e?.voting_close_at && phase === 'voting' ? ` · Voting closes ${closesLabel(e.voting_close_at)}` : ''}
      </nav>
      <h1 className="text-[40px] leading-none sm:text-5xl">Your ballot</h1>
      <p className="mt-1 text-[17px] leading-normal text-[#3C4C75]">Your vote is secret. The system records that you voted, but not who you chose.</p>
    </header>
  )

  if (!data) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {loading ? <Spinner /> : !error ? <ErrorNote>This election doesn’t exist, or you can’t see it.</ErrorNote> : null}
      </div>
    )
  }

  const { election, positions, candidates } = data
  const resultsLink = `/elections/results/${election.id}`

  // Just voted: the receipt, once
  if (receipt) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <ReceiptCard code={receipt} electionId={election.id} closes={election.voting_close_at} />
      </div>
    )
  }

  let stop: React.ReactNode = null
  if (data.voted) {
    stop = (
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-[26px]">You have voted</h2>
          <Pill tone="green">Vote counted</Pill>
        </div>
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          Your ballot is in, and it can’t be changed. Your choices are secret: they aren’t linked to you anywhere, so nobody
          can see them, including you. When results open, use your receipt code to check your ballot was counted.
        </p>
        <ButtonLink to={resultsLink} variant="secondary" className="self-start">
          {phase === 'voting' ? 'See live turnout' : 'See the results'}
        </ButtonLink>
      </Card>
    )
  } else if (phase === 'closed' || phase === 'certified') {
    stop = (
      <Card>
        <h2 className="text-[26px]">Voting has closed</h2>
        <p className="text-[15px] leading-normal text-[#3C4C75]">Results are open for everyone.</p>
        <ButtonLink to={resultsLink} className="self-start">
          See the results
        </ButtonLink>
      </Card>
    )
  } else if (phase !== 'voting') {
    stop = (
      <Card>
        <h2 className="text-[26px]">Voting hasn’t opened yet</h2>
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          {election.voting_open_at ? `Voting opens ${dayAndTime(election.voting_open_at)} and closes ${election.voting_close_at ? dayAndTime(election.voting_close_at) : 'the same day'}.` : 'The Elections Chair hasn’t set the voting time yet.'}{' '}
          Read the campaign pages on the Elections page in the meantime.
        </p>
      </Card>
    )
  } else if (!data.eligible) {
    stop = (
      <Card>
        <h2 className="text-[26px]">You’re not on the eligibility list</h2>
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          Only current Shapers can vote. The list was frozen when nominations closed
          {election.eligibility_frozen_at ? ` on ${dayMonthOf(election.eligibility_frozen_at)}` : ''}, so later membership changes
          don’t affect it. If you think you should be on it, ask the Elections Chair.
        </p>
        <ButtonLink to={resultsLink} variant="secondary" className="self-start">
          See live turnout
        </ButtonLink>
      </Card>
    )
  }

  if (stop) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        {stop}
      </div>
    )
  }

  const byPosition = (p: Position) => candidates.filter((c) => c.position_id === p.id)
  const contested = positions.filter((p) => byPosition(p).length >= 2)
  const blanks = contested.filter((p) => !choices[p.id])
  const nameOf = (cid: string) => candidates.find((c) => c.id === cid)?.full_name ?? ''

  return (
    <div className="flex flex-col gap-6">
      {header}
      {!contested.length ? (
        <Card>
          <p className="text-[15px] text-muted">There are no contested positions on this ballot. Every position is unopposed or has no candidates.</p>
        </Card>
      ) : null}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="flex flex-col gap-4 xl:col-span-2">
          {contested.map((p) => (
            <PositionChoice
              key={p.id}
              position={p}
              candidates={byPosition(p)}
              chosen={choices[p.id] ?? null}
              onChoose={(cid) => setChoices((c) => ({ ...c, [p.id]: cid }))}
              onClear={() =>
                setChoices((c) => {
                  const next = { ...c }
                  delete next[p.id]
                  return next
                })
              }
            />
          ))}
        </div>
        <Card className="h-fit xl:sticky xl:top-6">
          <h2 className="text-[26px]">Review</h2>
          <dl className="flex flex-col gap-2.5 text-[15px]">
            {positions.map((p) => {
              const here = byPosition(p)
              return (
                <div key={p.id} className="flex justify-between gap-3">
                  <dt>{p.title}</dt>
                  <dd className="text-right">
                    {here.length === 0 ? (
                      <span className="text-muted">No candidates</span>
                    ) : here.length === 1 ? (
                      <span className="text-muted">Unopposed</span>
                    ) : choices[p.id] ? (
                      <strong>{nameOf(choices[p.id])}</strong>
                    ) : (
                      <span className="font-semibold text-[#A30D4C]">Not chosen</span>
                    )}
                  </dd>
                </div>
              )
            })}
          </dl>
          <p className="text-sm leading-normal text-[#3C4C75]">You can leave a position blank. Once you submit, you cannot change your vote.</p>
          <Button onClick={() => setConfirming(true)}>Submit my vote</Button>
          <div className="rounded-[14px] bg-page p-3.5 text-sm leading-normal text-[#2B3B66]">
            After you submit you get a receipt code, for example <strong>K7-2Q9-XM</strong>. When results open, you can use it to
            check your ballot was counted, without anyone else learning your choices.
          </div>
        </Card>
      </div>

      {confirming ? (
        <ConfirmVote
          election={election}
          positions={contested}
          choices={choices}
          nameOf={nameOf}
          blanks={blanks.length}
          onClose={() => setConfirming(false)}
          onCast={(code) => {
            // Forget the choices as soon as the ballot is in
            setChoices({})
            setConfirming(false)
            setReceipt(code)
            void reload()
          }}
        />
      ) : null}
    </div>
  )
}

/** "today at 6:00 PM", or "30 April, 6 PM" */
function closesLabel(iso: string): string {
  const today = dayMonthOf(new Date().toISOString()) === dayMonthOf(iso)
  return today ? `today at ${clock(iso)}` : dayAndTime(iso)
}

function PositionChoice({
  position,
  candidates,
  chosen,
  onChoose,
  onClear,
}: {
  position: Position
  candidates: Candidate[]
  chosen: string | null
  onChoose: (candidateId: string) => void
  onClear: () => void
}) {
  const name = `position-${position.id}`
  return (
    <fieldset className="flex flex-col gap-3.5 rounded-card border border-line bg-white p-6">
      <legend className="contents">
        <span className="flex items-center justify-between gap-2">
          <span className="font-heading text-[26px] leading-tight">{position.title}</span>
          <span className="text-sm text-muted">Choose one</span>
        </span>
      </legend>
      {candidates.map((c, i) => {
        const on = chosen === c.id
        return (
          <label
            key={c.id}
            className={`flex min-h-11 cursor-pointer items-center gap-3.5 rounded-2xl bg-white px-4 py-3.5 ${on ? 'border-2 border-navy' : 'border border-line hover:border-[#B9C6D8]'}`}
          >
            <input type="radio" name={name} checked={on} onChange={() => onChoose(c.id)} className="size-[22px] flex-none accent-navy" />
            <span aria-hidden="true" className="flex size-11 flex-none items-center justify-center rounded-full bg-[#DCE8F7] font-bold text-[#124A85]">
              {ballotLetter(i)}
            </span>
            <span className="flex-1 text-base font-semibold">{c.full_name}</span>
            <a
              href={`/elections/candidate/${c.id}`}
              target="_blank"
              rel="noopener"
              onClick={(ev) => ev.stopPropagation()}
              className="text-sm font-semibold text-blue hover:text-navy hover:underline"
            >
              Campaign page<span className="sr-only"> for {c.full_name} (opens in a new tab)</span>
            </a>
          </label>
        )
      })}
      {chosen ? (
        <button type="button" onClick={onClear} className="cursor-pointer self-start text-sm font-semibold text-blue hover:text-navy hover:underline">
          Clear my choice (leave {position.title} blank)
        </button>
      ) : null}
    </fieldset>
  )
}

/** The final confirm before cast_vote() */
function ConfirmVote({
  election,
  positions,
  choices,
  nameOf,
  blanks,
  onClose,
  onCast,
}: {
  election: Election
  positions: Position[]
  choices: Choices
  nameOf: (candidateId: string) => string
  blanks: number
  onClose: () => void
  onCast: (receipt: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function cast() {
    setBusy(true)
    setError(null)
    const picked = Object.fromEntries(positions.filter((p) => choices[p.id]).map((p) => [p.id, choices[p.id]]))
    const { data, error } = await supabase.rpc('cast_vote', { p_election: election.id, p_choices: picked })
    if (error) {
      setError(friendlyError(error))
      setBusy(false)
      return
    }
    onCast(data as string)
  }

  return (
    <Modal title="Submit your vote?" open onClose={busy ? () => {} : onClose}>
      <dl className="flex flex-col gap-2 rounded-2xl border border-line p-4 text-[15px]">
        {positions.map((p) => (
          <div key={p.id} className="flex justify-between gap-3">
            <dt>{p.title}</dt>
            <dd className="text-right">{choices[p.id] ? <strong>{nameOf(choices[p.id])}</strong> : <span className="text-muted">Left blank</span>}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[15px] leading-normal text-[#3C4C75]">
        {blanks ? `You left ${blanks} ${blanks === 1 ? 'position' : 'positions'} blank. ` : ''}Once you submit, you cannot change your vote.
      </p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={cast} disabled={busy}>
          {busy ? 'Submitting…' : 'Submit my vote'}
        </Button>
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Go back
        </Button>
      </div>
    </Modal>
  )
}

/** The receipt code, shown once */
function ReceiptCard({ code, electionId, closes }: { code: string; electionId: string; closes: string | null }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <section className="flex max-w-[760px] flex-col gap-4 rounded-card bg-navy p-8 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[30px]">Your vote is in</h2>
        <Pill tone="green">Vote counted</Pill>
      </div>
      <p className="text-[15px] text-[#C9D6EE]">Your receipt code</p>
      <div className="font-mono text-[44px] font-bold leading-none tracking-[0.12em] sm:text-[56px]" aria-live="polite">
        {code}
      </div>
      <div className="flex flex-wrap gap-2.5">
        <Button variant="secondary" onClick={copy}>
          {copied ? 'Copied' : 'Copy code'}
        </Button>
      </div>
      <div className="flex flex-col gap-2 rounded-2xl bg-[#13265F] p-4 text-[15px] leading-normal text-[#DCE5F5]">
        <p>
          <strong className="text-white">This code is shown only once.</strong> Write it down or copy it somewhere safe now. It
          isn’t stored anywhere it can be shown again, not even for you.
        </p>
        <p>
          When results open{closes ? ` (${dayAndTime(closes)})` : ''}, use “Check my receipt code” on the results page to confirm your
          ballot was counted.
        </p>
        <p>
          The code proves only that your ballot was counted, never who you chose, so nobody can use it to see or prove how you
          voted. Don’t share it.
        </p>
      </div>
      <ButtonLink to={`/elections/results/${electionId}`} variant="secondary" className="self-start">
        I’ve saved it: see live turnout
      </ButtonLink>
    </section>
  )
}
