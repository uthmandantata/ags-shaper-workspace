import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMe } from '../../auth/AuthProvider'
import { Button, Card, ErrorNote, Pill, ProgressBar, Spinner } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import { ConfirmModal } from './ElectionDialogs'
import { ButtonLink, ReceiptCheckModal, RunoffModal } from './VotingParts'
import {
  ELECTION_COLUMNS,
  clock,
  dayAndTime,
  dayMonthOf,
  haveIVoted,
  loadBallotCandidates,
  loadPositions,
  loadTurnout,
  onEligibilityList,
  phaseOf,
  timeLeft,
  type Candidate,
  type Election,
  type Outcome,
  type Position,
  type ResultRow,
  type Turnout,
} from './shared'

// design/Results.dc.html: turnout during voting, results after close.
// During voting everyone sees turnout only (election_turnout() in 004); vote counts stay sealed for everyone, the
// Chair and super admins included, because election_results() and election_outcomes() refuse until voting closes.
// The Chair also sees who hasn't voted (names only, election_non_voters()), sends in-app reminders
// (send_voting_reminder() in 018) and can close voting early once everyone has voted (close_voting_early()).
// When voting closes, by the clock or early, results open for everyone at the same moment. The Chair and the observer
// each certify the count (certify_election()). A tie offers the Chair a run-off (start_runoff() in 018).

type Certification = { role: 'chair' | 'observer'; profile_id: string; confirmed_at: string }

type Loaded = {
  election: Election
  positions: Position[]
  candidates: Candidate[]
  turnout: Turnout | null
  voted: boolean
  eligible: boolean
  /** The Chair, during voting */
  nonVoters: { profile_id: string; full_name: string }[] | null
  lastReminder: { at: string; details: string | null } | null
  /** Once voting has closed */
  results: ResultRow[] | null
  outcomes: Outcome[] | null
  certifications: Certification[]
  runoffs: { id: string; title: string; runoff_position_id: string | null }[]
} | null

async function load(id: string, profileId: string): Promise<Loaded> {
  const e = must(await supabase.from('elections').select(ELECTION_COLUMNS).eq('id', id).maybeSingle()) as unknown as Election | null
  if (!e) return null
  const phase = phaseOf(e)
  const isChair = e.chair_id === profileId
  const live = phase === 'voting'
  const after = phase === 'closed' || phase === 'certified'
  const [positions, candidates, turnout, voted, eligible, nonVoters, lastReminder] = await Promise.all([
    loadPositions(id),
    loadBallotCandidates(id),
    live || after ? loadTurnout(id) : Promise.resolve(null),
    haveIVoted(id),
    e.eligibility_frozen_at ? onEligibilityList(id, profileId) : Promise.resolve(false),
    isChair && live ? supabase.rpc('election_non_voters', { p_election: id }) : null,
    isChair && live
      ? supabase.from('election_log').select('at, details').eq('election_id', id).eq('action', 'reminder_sent').order('at', { ascending: false }).limit(1)
      : null,
  ])
  let results: ResultRow[] | null = null
  let outcomes: Outcome[] | null = null
  let certifications: Certification[] = []
  let runoffs: NonNullable<Loaded>['runoffs'] = []
  if (after) {
    // election_results() first: it shuffles the ballots the first time anyone opens the results
    results = (must(await supabase.rpc('election_results', { p_election: id })) as ResultRow[]).map((r) => ({ ...r, votes: Number(r.votes) }))
    const [o, c, r] = await Promise.all([
      supabase.rpc('election_outcomes', { p_election: id }),
      supabase.from('election_certifications').select('role, profile_id, confirmed_at').eq('election_id', id),
      supabase.from('elections').select('id, title, runoff_position_id').eq('runoff_of', id),
    ])
    outcomes = (must(o) as Outcome[]).map((x) => ({ ...x, votes: Number(x.votes), blanks: Number(x.blanks) }))
    certifications = must(c) as Certification[]
    runoffs = must(r) as NonNullable<Loaded>['runoffs']
  }
  return {
    election: e,
    positions,
    candidates,
    turnout,
    voted,
    eligible,
    nonVoters: nonVoters ? (must(nonVoters) as { profile_id: string; full_name: string }[]) : null,
    lastReminder: lastReminder ? ((must(lastReminder) as { at: string; details: string | null }[])[0] ?? null) : null,
    results,
    outcomes,
    certifications,
    runoffs,
  }
}

type Dialog =
  | { kind: 'remind' }
  | { kind: 'close' }
  | { kind: 'certify' }
  | { kind: 'receipt' }
  | { kind: 'runoff'; position: Position; tied: Candidate[] }

export default function Results() {
  const { id = '' } = useParams()
  const me = useMe()
  const navigate = useNavigate()
  const { data, error, loading, reload } = useAsync(() => load(id, me.profileId), [id, me.profileId])
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const e = data?.election ?? null
  const phase = e ? phaseOf(e, now) : null

  // The clock: the countdown ticks, turnout refreshes, and the page reloads the moment voting opens or closes
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(t)
  }, [])
  const live = phase === 'voting'
  useEffect(() => {
    if (!live) return
    const t = window.setInterval(() => void reload(), 30_000)
    return () => window.clearInterval(t)
  }, [live, reload])
  // Results open for everyone at the same moment: reload as soon as the close time passes (or voting opens), and
  // again on each tick until they show, in case this device's clock is a little ahead of the database's
  const showsResults = !!data?.results
  const showsTurnout = !!data?.turnout
  useEffect(() => {
    if (!e || !phase) return
    if ((phase === 'closed' || phase === 'certified') && !showsResults) void reload()
    else if (phase === 'voting' && !showsTurnout) void reload()
  }, [e, phase, now, showsResults, showsTurnout, reload])

  const done = (message: string) => {
    setDialog(null)
    setNotice(message)
    void reload()
  }

  const header = (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex max-w-[760px] flex-col gap-1.5">
        <nav aria-label="Breadcrumb" className="text-[15px] text-muted">
          <Link to={e ? `/elections?election=${e.id}` : '/elections'} className="text-blue hover:text-navy hover:underline print:text-muted print:no-underline">
            Elections
          </Link>
          {e ? ` · ${e.title}` : ''}
          {e?.voting_close_at ? ` · ${dayMonthOf(e.closed_early_at ?? e.voting_close_at)}` : ''}
        </nav>
        <h1 className="text-[40px] leading-none sm:text-5xl">{phase === 'closed' || phase === 'certified' ? 'Results' : 'Turnout and results'}</h1>
        <p className="mt-1 text-[17px] leading-normal text-[#3C4C75] print:hidden">
          While voting is open, everyone sees turnout only. Results open for everyone at the same time when voting closes.
        </p>
      </div>
      {e && phase === 'voting' && data?.eligible && !data.voted ? <ButtonLink to={`/elections/ballot/${e.id}`}>Vote now</ButtonLink> : null}
    </header>
  )

  if (!data || !e || !phase) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {loading ? <Spinner /> : !error ? <ErrorNote>This election doesn’t exist, or you can’t see it.</ErrorNote> : null}
      </div>
    )
  }

  const isChair = e.chair_id === me.profileId
  const isObserver = e.observer_id === me.profileId
  const closeAt = e.closed_early_at ?? e.voting_close_at
  const original = e.runoff_of

  return (
    <div className="flex flex-col gap-6">
      {header}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? (
        <p role="status" className="flex items-start justify-between gap-3 rounded-2xl border border-[#BFE5CE] bg-[#DDF3E6] px-4 py-3 text-[15px] text-[#0E6B3A] print:hidden">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer font-semibold hover:underline">
            Dismiss
          </button>
        </p>
      ) : null}
      {original ? (
        <p className="rounded-2xl border border-line bg-white px-4 py-3 text-[15px] text-[#3C4C75]">
          This is a run-off between tied candidates.{' '}
          <Link to={`/elections/results/${original}`} className="font-semibold text-blue hover:text-navy hover:underline">
            See the original results
          </Link>
          .
        </p>
      ) : null}

      {phase === 'draft' || phase === 'nominations' || phase === 'campaign' ? (
        <Card>
          <h2 className="text-[26px]">Voting hasn’t opened yet</h2>
          <p className="text-[15px] leading-normal text-[#3C4C75]">
            {e.voting_open_at ? `Voting opens ${dayAndTime(e.voting_open_at)}. ` : ''}Live turnout shows here from then, and results the
            moment voting closes{e.voting_close_at ? ` (${dayAndTime(e.voting_close_at)})` : ''}.
          </p>
        </Card>
      ) : null}

      {phase === 'voting' && data.turnout ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <LiveTurnout election={e} turnout={data.turnout} now={now} />
          {isChair && data.nonVoters ? (
            <NonVoters
              rows={data.nonVoters}
              lastReminder={data.lastReminder}
              allVoted={data.turnout.voted >= data.turnout.eligible}
              onRemind={() => setDialog({ kind: 'remind' })}
              onClose={() => setDialog({ kind: 'close' })}
            />
          ) : (
            <YourVote election={e} voted={data.voted} eligible={data.eligible} />
          )}
        </div>
      ) : null}

      {(phase === 'closed' || phase === 'certified') && data.results && data.outcomes ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-[30px]">After voting closes</h2>
            {closeAt ? <Pill tone="grey">{`Open since ${clock(closeAt)}${e.closed_early_at ? ' (closed early)' : ''}`}</Pill> : null}
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 print:grid-cols-2">
            {data.positions.map((p) => (
              <PositionResult
                key={p.id}
                position={p}
                rows={data.results!.filter((r) => r.position_id === p.id)}
                outcome={data.outcomes!.find((o) => o.position_id === p.id) ?? null}
                eligible={data.turnout?.eligible ?? 0}
                candidates={data.candidates}
                isChair={isChair}
                runoff={data.runoffs.find((r) => r.runoff_position_id === p.id) ?? null}
                onRunoff={(tied) => setDialog({ kind: 'runoff', position: p, tied })}
              />
            ))}
          </div>
          <Certification
            election={e}
            certifications={data.certifications}
            turnout={data.turnout}
            canCertify={(isChair && !data.certifications.some((c) => c.role === 'chair')) || (isObserver && !data.certifications.some((c) => c.role === 'observer'))}
            onCertify={() => setDialog({ kind: 'certify' })}
            onReceipt={() => setDialog({ kind: 'receipt' })}
          />
          <p className="hidden text-sm text-muted print:block">Printed {dayAndTime(new Date(now).toISOString())} from the AGS Shaper Workspace.</p>
        </>
      ) : null}

      {dialog?.kind === 'remind' && data.nonVoters ? (
        <ConfirmModal
          title="Send a reminder"
          label={`Send to ${data.nonVoters.length} ${data.nonVoters.length === 1 ? 'Shaper' : 'Shapers'}`}
          busyLabel="Sending…"
          onClose={() => setDialog(null)}
          run={async () => {
            const { data: count, error } = await supabase.rpc('send_voting_reminder', { p_election: e.id })
            if (error) throw error
            done(`Reminder sent to ${count} ${count === 1 ? 'Shaper' : 'Shapers'}. They see it on their Home page until they vote.`)
          }}
        >
          <p>
            Everyone who hasn’t voted yet gets a notice on their Home page, with a link to the ballot. It says only that they
            haven’t voted and when voting closes. It goes away once they vote. No email is sent.
          </p>
          {data.lastReminder ? <p>The last reminder went out at {clock(data.lastReminder.at)}. This one replaces it.</p> : null}
        </ConfirmModal>
      ) : null}
      {dialog?.kind === 'close' ? (
        <ConfirmModal
          title="Close voting early"
          label="Close voting now"
          busyLabel="Closing…"
          onClose={() => setDialog(null)}
          run={async () => {
            const { error } = await supabase.rpc('close_voting_early', { p_election: e.id })
            if (error) throw error
            done('Voting is closed. Results are now open for everyone.')
          }}
        >
          <p>Every eligible Shaper has voted, so voting can close now instead of at {e.voting_close_at ? clock(e.voting_close_at) : 'the set time'}.</p>
          <p>Results open for everyone the moment you confirm. This can’t be undone.</p>
        </ConfirmModal>
      ) : null}
      {dialog?.kind === 'certify' ? (
        <ConfirmModal
          title="Certify the count"
          label="Certify"
          busyLabel="Certifying…"
          onClose={() => setDialog(null)}
          run={async () => {
            const { data: s, error } = await supabase.rpc('certify_election', { p_election: e.id })
            if (error) throw error
            done(s === 'certified' ? 'The results are certified.' : `You have certified the count. Now ${String(s)}.`)
          }}
        >
          <p>
            You confirm, as {isChair ? 'the Elections Chair' : 'the independent observer'}, that the count shown here is correct
            {data.turnout ? `: ${data.turnout.eligible} eligible, ${data.turnout.voted} voted` : ''}.
          </p>
          <p>The results show as certified once both the Elections Chair and the observer have done this. It can’t be undone.</p>
        </ConfirmModal>
      ) : null}
      {dialog?.kind === 'receipt' ? <ReceiptCheckModal election={e} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'runoff' ? (
        <RunoffModal
          election={e}
          position={dialog.position}
          tied={dialog.tied}
          eligible={data.turnout?.eligible ?? 0}
          onClose={() => setDialog(null)}
          onStarted={(newId) => navigate(`/elections?election=${newId}`)}
        />
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// During voting
// ---------------------------------------------------------------------------------------------------------------
function LiveTurnout({ election: e, turnout, now }: { election: Election; turnout: Turnout; now: number }) {
  const pct = turnout.eligible ? Math.round((turnout.voted / turnout.eligible) * 100) : 0
  return (
    <section className="flex flex-col gap-4 rounded-card bg-navy p-8 text-white xl:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[30px]">During voting</h2>
        <Pill tone="magenta">Live</Pill>
      </div>
      <div className="font-heading text-[88px] leading-[0.9] sm:text-[110px]">{pct}%</div>
      <ProgressBar percent={pct} tone="pink" height={16} track="#2B3B66" />
      <div className="flex flex-wrap gap-6 text-base text-[#C9D6EE]">
        <span>
          <strong className="text-white">{turnout.voted}</strong> of {turnout.eligible} Shapers have voted
        </span>
        {e.voting_close_at ? (
          <span>
            Closes in <strong className="text-white">{timeLeft(e.voting_close_at, now)}</strong>
          </span>
        ) : null}
      </div>
      <p className="text-[15px] text-[#C9D6EE]">
        Vote counts are sealed. Nobody, including admins and the Elections Chair, can see them until
        {e.voting_close_at ? ` ${clock(e.voting_close_at)}` : ' voting closes'}.
      </p>
    </section>
  )
}

function NonVoters({
  rows,
  lastReminder,
  allVoted,
  onRemind,
  onClose,
}: {
  rows: { profile_id: string; full_name: string }[]
  lastReminder: { at: string; details: string | null } | null
  allVoted: boolean
  onRemind: () => void
  onClose: () => void
}) {
  return (
    <Card>
      <h2 className="text-[26px]">Who hasn’t voted</h2>
      <p className="text-[15px] leading-normal text-[#3C4C75]">Only the Elections Chair sees this list, to send reminders. It shows names, never choices.</p>
      {rows.length ? (
        <ul className="flex max-h-[320px] flex-col overflow-y-auto">
          {rows.map((r) => (
            <li key={r.profile_id} className="flex items-center justify-between border-t border-[#E1E7EF] py-2.5 text-[15px]">
              <span>{r.full_name}</span>
              <span className="text-muted">Not yet</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-[#E1E7EF] pt-2.5 text-[15px] font-semibold text-[#0E6B3A]">Every eligible Shaper has voted.</p>
      )}
      {rows.length ? (
        <Button variant="secondary" onClick={onRemind}>
          Send reminder to {rows.length} {rows.length === 1 ? 'Shaper' : 'Shapers'}
        </Button>
      ) : null}
      {lastReminder ? (
        <p className="text-sm text-muted">
          Last reminder: {clock(lastReminder.at)}
          {lastReminder.details ? `, to ${lastReminder.details}` : ''}.
        </p>
      ) : null}
      <div className="flex flex-col gap-2 border-t border-[#E1E7EF] pt-3.5">
        <Button variant="secondary" onClick={onClose} disabled={!allVoted}>
          Close voting early
        </Button>
        {!allVoted ? <p className="text-sm text-muted">Available once every eligible Shaper has voted, so voting can’t be cut short.</p> : null}
      </div>
    </Card>
  )
}

function YourVote({ election: e, voted, eligible }: { election: Election; voted: boolean; eligible: boolean }) {
  return (
    <Card>
      <h2 className="text-[26px]">Your vote</h2>
      {voted ? (
        <>
          <Pill tone="green">You have voted</Pill>
          <p className="text-[15px] leading-normal text-[#3C4C75]">
            Your ballot is in. Your choices are secret and aren’t linked to you anywhere. Keep your receipt code to check your
            ballot was counted once results open.
          </p>
        </>
      ) : eligible ? (
        <>
          <p className="text-[15px] leading-normal text-[#3C4C75]">You haven’t voted yet. One choice per position, and you can leave any position blank.</p>
          <ButtonLink to={`/elections/ballot/${e.id}`} className="self-start">
            Vote now
          </ButtonLink>
        </>
      ) : (
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          You’re not on this election’s eligibility list. Only current Shapers when nominations closed can vote.
        </p>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// After voting closes
// ---------------------------------------------------------------------------------------------------------------
function PositionResult({
  position,
  rows,
  outcome,
  eligible,
  candidates,
  isChair,
  runoff,
  onRunoff,
}: {
  position: Position
  rows: ResultRow[]
  outcome: Outcome | null
  eligible: number
  candidates: Candidate[]
  isChair: boolean
  runoff: { id: string; title: string } | null
  onRunoff: (tied: Candidate[]) => void
}) {
  const people = rows.filter((r) => r.candidate_id).sort((a, b) => b.votes - a.votes || (a.candidate_name ?? '').localeCompare(b.candidate_name ?? ''))
  const winners = new Set(outcome?.candidate_ids ?? [])
  let body: ReactNode
  if (!outcome || outcome.outcome === 'no_candidates') {
    body = <p className="text-[15px] text-muted">Nobody stood for this position.</p>
  } else if (outcome.outcome === 'unopposed') {
    body = (
      <>
        <div className="flex justify-between gap-3 text-[15px]">
          <span className="font-bold">{people[0]?.candidate_name} · Elected</span>
          <Pill tone="blue">Unopposed</Pill>
        </div>
        <p className="text-sm text-muted">The only candidate, so there was no vote for this position.</p>
      </>
    )
  } else {
    const tied = outcome.outcome === 'tied'
    body = (
      <>
        {people.map((r) => {
          const top = winners.has(r.candidate_id!)
          const label = top ? (tied ? ' · Tied' : ' · Elected') : ''
          return (
            <div key={r.candidate_id} className="flex flex-col gap-1.5">
              <div className="flex justify-between gap-3 text-[15px]">
                <span className={top ? 'font-bold' : 'font-medium'}>
                  {r.candidate_name}
                  {label}
                </span>
                <strong className="whitespace-nowrap">
                  {r.votes} {r.votes === 1 ? 'vote' : 'votes'}
                </strong>
              </div>
              <ProgressBar percent={eligible ? (r.votes / eligible) * 100 : 0} tone={top && !tied ? 'magenta' : 'blue'} height={14} track="#E9EEF3" />
            </div>
          )
        })}
        <p className="text-sm text-muted">
          {outcome.votes} {outcome.votes === 1 ? 'vote' : 'votes'} · {outcome.blanks} left blank
        </p>
        {tied ? (
          <div className="flex flex-col gap-2.5 rounded-2xl bg-[#FDF0D5] px-4 py-3 text-[15px] text-[#8A5A00]">
            <span className="font-bold">Tied: run-off needed</span>
            <span className="text-sm leading-normal">Rule (placeholder until the Elections Chair confirms it): ties go to a run-off within 3 days.</span>
            {runoff ? (
              <Link to={`/elections?election=${runoff.id}`} className="font-semibold text-blue hover:text-navy hover:underline print:hidden">
                Run-off started: open it
              </Link>
            ) : isChair ? (
              <Button className="self-start print:hidden" onClick={() => onRunoff(candidates.filter((c) => winners.has(c.id)))}>
                Start a run-off
              </Button>
            ) : (
              <span className="text-sm">The Elections Chair will set up the run-off.</span>
            )}
          </div>
        ) : null}
      </>
    )
  }
  return (
    <Card className="break-inside-avoid">
      <h2 className="text-[26px]">{position.title}</h2>
      {body}
    </Card>
  )
}

function Certification({
  election: e,
  certifications,
  turnout,
  canCertify,
  onCertify,
  onReceipt,
}: {
  election: Election
  certifications: Certification[]
  turnout: Turnout | null
  canCertify: boolean
  onCertify: () => void
  onReceipt: () => void
}) {
  const chair = certifications.find((c) => c.role === 'chair')
  const observer = certifications.find((c) => c.role === 'observer')
  const certified = !!chair && !!observer
  const chairName = e.chair?.full_name ?? 'the Elections Chair'
  const observerName = e.observer?.full_name ?? 'the observer'
  const counts = turnout ? ` ${turnout.eligible} eligible, ${turnout.voted} voted.` : ''
  let text: string
  if (certified) {
    const last = [chair.confirmed_at, observer.confirmed_at].sort().at(-1)!
    text = `Count confirmed by the independent observer (${observerName}) and the Elections Chair (${chairName}) at ${clock(last)} on ${dayMonthOf(last)}.${counts}`
  } else {
    const so = [
      chair ? `${chairName} (Elections Chair) certified at ${clock(chair.confirmed_at)}.` : `Waiting for ${chairName} (Elections Chair).`,
      observer ? `${observerName} (observer) certified at ${clock(observer.confirmed_at)}.` : `Waiting for ${observerName} (observer).`,
    ]
    text = `The Elections Chair and the independent observer each confirm the count.${counts} ${so.join(' ')}`
  }
  return (
    <Card className="break-inside-avoid">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex max-w-[760px] flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-[26px]">{certified ? 'Certified' : 'Waiting for certification'}</h2>
            {certified ? <Pill tone="green">Certified</Pill> : <Pill tone="amber">{`${certifications.length} of 2 certified`}</Pill>}
          </div>
          <p className="text-[15px] leading-normal text-[#3C4C75]">{text}</p>
        </div>
        <div className="flex flex-wrap gap-2.5 print:hidden">
          {canCertify ? <Button onClick={onCertify}>Certify the count</Button> : null}
          <Button variant="secondary" onClick={onReceipt}>
            Check my receipt code
          </Button>
          <Button variant={canCertify ? 'secondary' : 'primary'} onClick={() => window.print()}>
            Download results PDF
          </Button>
        </div>
      </div>
    </Card>
  )
}
