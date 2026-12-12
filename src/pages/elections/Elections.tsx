import { useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useMe } from '../../auth/AuthProvider'
import { Avatar, Button, Card, ErrorNote, Pill, ProgressBar, Spinner } from '../../components/ui'
import { canSetUpElection, isCurrentShaper } from '../../lib/access'
import { usePhotoUrls } from '../../lib/photos'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import { LinkButton, selectClass } from '../projects/shared'
import {
  ConfirmModal,
  EligibilityModal,
  NominateModal,
  NoteModal,
  decideNomination,
  eligibilityCsv,
  withdraw,
  type EligibleRow,
} from './ElectionDialogs'
import { NewElectionModal, SetupModal } from './SetupForm'
import { ButtonLink } from './VotingParts'
import {
  CANDIDATE_COLUMNS,
  ELECTION_COLUMNS,
  NOMINATION_LABEL,
  PAGE_LABEL,
  PHASE_LABEL,
  clock,
  dayAndTime,
  dayMonthOf,
  dayRange,
  daysUntil,
  haveIVoted,
  isActive,
  loadPositions,
  nominationsOpen,
  phaseOf,
  timeRange,
  type Candidate,
  type Election,
  type ElectionStatus,
  type Position,
} from './shared'

// design/Elections.dc.html: setup, nominations and campaign pages, with "Vote now" and links to the ballot
// (Ballot.tsx) and to turnout and results (Results.tsx) from voting on. The database decides who sees what
// (004_elections.sql, 017_elections.sql, 018_elections_voting.sql): the Chair and the observer see the whole setup;
// every other member, super admins included, sees the Shaper view once nominations open.

type Loaded = {
  elections: Election[]
  election: Election | null
  positions: Position[]
  candidates: Candidate[]
  eligibility: EligibleRow[] | null
  turnout: { voted: number; eligible: number } | null
  /** Once the list is frozen: whether the signed-in person is on it */
  onList: boolean | null
  /** From voting on: whether the signed-in person has voted (have_i_voted() in 004) */
  voted: boolean
}

async function loadElections() {
  const r = await supabase.from('elections').select(ELECTION_COLUMNS).order('year', { ascending: false }).order('created_at', { ascending: false })
  return must(r) as unknown as Election[]
}

async function load(wanted: string | null, profileId: string): Promise<Loaded> {
  let elections = await loadElections()
  let election = elections.find((e) => e.id === wanted) ?? elections[0] ?? null
  if (!election) return { elections, election, positions: [], candidates: [], eligibility: null, turnout: null, onList: null, voted: false }

  // Nominations close by the clock: freeze the list and move on if the close date has passed (election_sync() in 017)
  if (election.status === 'nominations' && election.nominations_close_at && Date.now() >= Date.parse(election.nominations_close_at)) {
    const { error } = await supabase.rpc('election_sync', { p_election: election.id })
    if (error) throw error
    elections = await loadElections()
    election = elections.find((e) => e.id === election!.id) ?? election
  }

  const runs = election.chair_id === profileId || election.observer_id === profileId
  const phase = phaseOf(election)
  const fromVoting = ['voting', 'closed', 'certified'].includes(phase)
  const [positions, candidates, eligibility, turnout, mine, voted] = await Promise.all([
    loadPositions(election.id),
    supabase.from('election_candidates').select(CANDIDATE_COLUMNS).eq('election_id', election.id).order('sort_order').order('created_at'),
    runs ? supabase.rpc('election_eligibility', { p_election: election.id }) : null,
    fromVoting ? supabase.rpc('election_turnout', { p_election: election.id }) : null,
    election.eligibility_frozen_at
      ? supabase.from('election_eligible_voters').select('profile_id').eq('election_id', election.id).eq('profile_id', profileId)
      : null,
    fromVoting ? haveIVoted(election.id) : Promise.resolve(false),
  ])
  const t = turnout ? (must(turnout) as { voted: number; eligible: number }[])[0] : null
  return {
    elections,
    election,
    positions,
    candidates: must(candidates) as unknown as Candidate[],
    eligibility: eligibility ? (must(eligibility) as EligibleRow[]) : null,
    turnout: t ? { voted: Number(t.voted), eligible: Number(t.eligible) } : null,
    onList: mine ? (must(mine) as unknown[]).length > 0 : null,
    voted,
  }
}

type Dialog =
  | { kind: 'new' }
  /** `id`: wait for a just-created election to load before opening its setup */
  | { kind: 'setup'; id?: string }
  | { kind: 'open' }
  | { kind: 'close-nominations' }
  | { kind: 'publish' }
  | { kind: 'nominate' }
  | { kind: 'eligibility' }
  | { kind: 'accept'; candidate: Candidate }
  | { kind: 'reject'; candidate: Candidate }
  | { kind: 'withdraw'; candidate: Candidate }

export default function Elections() {
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const wanted = params.get('election')
  const { data, error, loading, reload } = useAsync(() => load(wanted, me.profileId), [wanted, me.profileId])
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const photos = usePhotoUrls((data?.candidates ?? []).map((c) => c.photo_path), 'elections')

  const done = (message: string, id?: string) => {
    setDialog(null)
    setNotice(message)
    if (id) setParams({ election: id }, { replace: true })
    void reload()
  }

  const e = data?.election ?? null
  const isChair = !!e && e.chair_id === me.profileId
  const isObserver = !!e && e.observer_id === me.profileId
  const runs = isChair || isObserver
  const phase: ElectionStatus | null = e ? phaseOf(e) : null
  const published = !!e?.pages_published_at
  const candidates = data?.candidates ?? []
  const myRace = candidates.find((c) => c.profile_id === me.profileId && isActive(c)) ?? null
  const myOther = candidates.filter((c) => c.profile_id === me.profileId && c.id !== myRace?.id)
  const latestDone = !data?.elections.length || ['closed', 'certified'].includes(phaseOf(data.elections[0]))
  const nominationsPast = !!e?.nominations_close_at && Date.now() >= Date.parse(e.nominations_close_at)

  let primary: ReactNode = null
  if (e && isChair && phase === 'draft') primary = <Button onClick={() => setDialog({ kind: 'open' })}>Open nominations</Button>
  else if (e && isChair && phase === 'nominations' && nominationsPast)
    primary = <Button onClick={() => setDialog({ kind: 'close-nominations' })}>Close nominations</Button>
  else if (e && isChair && phase === 'campaign' && !published) primary = <Button onClick={() => setDialog({ kind: 'publish' })}>Publish campaign pages</Button>
  else if (e && !runs && isCurrentShaper(me) && nominationsOpen(e) && !myRace && data?.positions.length)
    primary = <Button onClick={() => setDialog({ kind: 'nominate' })}>Nominate yourself</Button>
  else if (e && phase === 'voting' && data?.onList && !data.voted) primary = <ButtonLink to={`/elections/ballot/${e.id}`}>Vote now</ButtonLink>
  else if (canSetUpElection(me) && latestDone) primary = <Button onClick={() => setDialog({ kind: 'new' })}>Set up an election</Button>
  const resultsLink =
    e && phase && ['voting', 'closed', 'certified'].includes(phase) ? (
      <ButtonLink to={`/elections/results/${e.id}`} variant={primary ? 'secondary' : 'primary'}>
        {phase === 'voting' ? 'Live turnout' : 'See the results'}
      </ButtonLink>
    ) : null
  const original = e?.runoff_of ? data?.elections.find((x) => x.id === e.runoff_of) ?? null : null

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-[720px] flex-col gap-1.5">
          <span className="text-[15px] text-muted">Elections</span>
          <h1 className="text-[40px] leading-none sm:text-5xl">{e?.title ?? 'Leadership election'}</h1>
          <p className="mt-1 text-[17px] leading-normal text-[#3C4C75]">
            Run by the Elections committee. Every Shaper votes once, in secret, and results open for everyone at the same moment.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {e && runs && data?.eligibility ? (
            <Button variant="secondary" onClick={() => eligibilityCsv(e, data.eligibility!)}>
              Download eligibility list
            </Button>
          ) : null}
          {e && isChair && phase && ['draft', 'nominations', 'campaign'].includes(phase) ? (
            <Button variant="secondary" onClick={() => setDialog({ kind: 'setup' })}>
              Edit setup
            </Button>
          ) : null}
          {resultsLink}
          {primary}
        </div>
      </header>

      {data && data.elections.length > 1 ? (
        <label className="flex items-center gap-3 text-[15px]">
          <span className="font-semibold">Election</span>
          <select
            value={e?.id ?? ''}
            onChange={(ev) => setParams({ election: ev.target.value }, { replace: true })}
            className={`${selectClass} max-w-xs`}
          >
            {data.elections.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? (
        <p role="status" className="flex items-start justify-between gap-3 rounded-2xl border border-[#BFE5CE] bg-[#DDF3E6] px-4 py-3 text-[15px] text-[#0E6B3A]">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer font-semibold hover:underline">
            Dismiss
          </button>
        </p>
      ) : null}
      {!data && loading ? <Spinner /> : null}

      {data && !e ? (
        <Card>
          <h2 className="text-[26px]">No election yet</h2>
          <p className="text-[15px] leading-normal text-muted">
            {canSetUpElection(me)
              ? 'Set up the next leadership election. Only you and the observer see it until nominations open.'
              : 'The Elections Chair sets up each election. You will see it here, with its timeline and positions, once nominations open.'}
          </p>
        </Card>
      ) : null}

      {data && e && phase ? (
        <>
          {isChair && phase === 'draft' ? <SetupChecklist election={e} positions={data.positions} /> : null}
          {e.runoff_of ? (
            <p className="rounded-2xl bg-[#FDF0D5] px-4 py-3 text-[15px] leading-normal text-[#8A5A00]">
              <strong>Run-off.</strong> The candidates below tied in{' '}
              <Link to={`/elections/results/${e.runoff_of}`} className="font-semibold text-blue hover:text-navy hover:underline">
                {original?.title ?? 'the main election'}
              </Link>
              . Their campaign pages and the eligibility list carry over. The run-off rule (“within 3 days”) is a placeholder
              until the Elections Chair confirms it.
            </p>
          ) : null}
          {isObserver ? (
            <p className="rounded-2xl border border-line bg-white px-4 py-3 text-[15px] text-[#3C4C75]">
              You are the independent observer. You see the whole setup, the nominations and the eligibility list. Only the
              Chair changes them.
            </p>
          ) : null}

          <Timeline election={e} phase={phase} />

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="flex flex-col gap-3 xl:col-span-2">
              <h2 className="text-[26px]">Positions and candidates</h2>
              <PositionsTable
                election={e}
                positions={data.positions}
                candidates={candidates}
                runs={runs}
                myId={me.profileId}
                photos={photos}
              />
            </div>
            <PhaseCard
              election={e}
              phase={phase}
              candidates={candidates}
              runs={runs}
              turnout={data.turnout}
              canVote={!!data.onList && !data.voted}
              voted={data.voted}
            />
          </div>

          {myRace || myOther.length ? (
            <MyNomination
              election={e}
              phase={phase}
              race={myRace}
              others={myOther}
              positions={data.positions}
              onWithdraw={(c) => setDialog({ kind: 'withdraw', candidate: c })}
            />
          ) : null}

          {runs && phase !== 'draft' ? (
            <Nominations
              election={e}
              phase={phase}
              positions={data.positions}
              candidates={candidates}
              isChair={isChair}
              onDialog={setDialog}
            />
          ) : null}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <WhoSeesWhat election={e} />
            <Eligibility
              election={e}
              runs={runs}
              rows={data.eligibility}
              onList={data.onList}
              onOpen={() => setDialog({ kind: 'eligibility' })}
            />
            <Card>
              <h2 className="text-[26px]">Rules</h2>
              {e.rules.length ? (
                <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-normal text-nav">
                  {e.rules.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-[15px] text-muted">No rules written yet.</p>
              )}
            </Card>
          </div>
        </>
      ) : null}

      {dialog?.kind === 'new' ? (
        <NewElectionModal
          onClose={() => setDialog(null)}
          onCreated={(id) => {
            setParams({ election: id }, { replace: true })
            setNotice('Election created. Name the observer, set the timeline and the positions, then open nominations.')
            setDialog({ kind: 'setup', id })
          }}
        />
      ) : null}
      {dialog?.kind === 'setup' && e && (!dialog.id || dialog.id === e.id) ? (
        <SetupModal election={e} positions={data!.positions} candidates={candidates} onClose={() => setDialog(null)} onSaved={(m) => done(m)} />
      ) : null}
      {dialog?.kind === 'open' && e ? (
        <ConfirmModal
          title="Open nominations"
          label="Open nominations"
          busyLabel="Opening…"
          onClose={() => setDialog(null)}
          run={async () => {
            const { error } = await supabase.rpc('advance_election', { p_election: e.id })
            if (error) throw error
            done('Nominations are open. Every member now sees the election, and current Shapers can nominate themselves.')
          }}
        >
          <p>Every member will see this election, its timeline, positions and rules. Current Shapers can nominate themselves until {e.nominations_close_at ? dayAndTime(e.nominations_close_at) : 'nominations close'}.</p>
          <p>The observer and the rules are fixed from now on. You can still move the closing date and change the positions until nominations close.</p>
        </ConfirmModal>
      ) : null}
      {dialog?.kind === 'close-nominations' && e ? (
        <ConfirmModal
          title="Close nominations"
          label="Close nominations"
          busyLabel="Closing…"
          onClose={() => setDialog(null)}
          run={async () => {
            const { error } = await supabase.rpc('advance_election', { p_election: e.id })
            if (error) throw error
            done('Nominations are closed and the eligibility list is frozen.')
          }}
        >
          <p>This freezes the eligibility list: the current Shapers at this moment. Later membership changes won’t affect it.</p>
        </ConfirmModal>
      ) : null}
      {dialog?.kind === 'publish' && e ? (
        <PublishModal election={e} positions={data!.positions} candidates={candidates} onClose={() => setDialog(null)} onDone={(m) => done(m)} />
      ) : null}
      {dialog?.kind === 'nominate' && e ? (
        <NominateModal election={e} positions={data!.positions} onClose={() => setDialog(null)} onDone={(m) => done(m)} />
      ) : null}
      {dialog?.kind === 'eligibility' && e && data?.eligibility ? (
        <EligibilityModal election={e} rows={data.eligibility} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'accept' ? (
        <ConfirmModal
          title="Accept nomination"
          label="Accept"
          busyLabel="Accepting…"
          onClose={() => setDialog(null)}
          run={async () => {
            await decideNomination(dialog.candidate, true)
            done(`Accepted ${dialog.candidate.full_name}. They can now submit their campaign page.`)
          }}
        >
          <p>
            Accept {dialog.candidate.full_name}’s nomination for {positionTitle(data?.positions, dialog.candidate.position_id)}? They can
            then submit their campaign page for your approval.
          </p>
        </ConfirmModal>
      ) : null}
      {dialog?.kind === 'reject' ? (
        <NoteModal
          title="Reject nomination"
          intro={`${dialog.candidate.full_name} sees your reason. They can still stand for another position while nominations are open.`}
          fieldLabel="Reason"
          label="Reject nomination"
          onClose={() => setDialog(null)}
          run={async (note) => {
            await decideNomination(dialog.candidate, false, note)
            done(`Rejected ${dialog.candidate.full_name}’s nomination.`)
          }}
        />
      ) : null}
      {dialog?.kind === 'withdraw' ? (
        <ConfirmModal
          title="Withdraw candidacy"
          label="Withdraw"
          busyLabel="Withdrawing…"
          onClose={() => setDialog(null)}
          run={async () => {
            await withdraw(dialog.candidate)
            done(
              dialog.candidate.profile_id === me.profileId
                ? 'You have withdrawn.'
                : `${dialog.candidate.full_name} has been withdrawn.`,
            )
          }}
        >
          <p>
            {dialog.candidate.profile_id === me.profileId ? 'You' : dialog.candidate.full_name} will no longer stand for{' '}
            {positionTitle(data?.positions, dialog.candidate.position_id)}. This can’t be undone
            {nominationsOpen(e!) ? ', though a new nomination is possible while nominations are open' : ''}.
          </p>
        </ConfirmModal>
      ) : null}
    </div>
  )
}

const positionTitle = (positions: Position[] | undefined, id: string) => positions?.find((p) => p.id === id)?.title ?? 'this position'

// ---------------------------------------------------------------------------------------------------------------
// The four steps
// ---------------------------------------------------------------------------------------------------------------
const STEP_OF: Record<ElectionStatus, number> = { draft: -1, nominations: 0, campaign: 1, voting: 2, closed: 3, certified: 3 }

function Timeline({ election: e, phase }: { election: Election; phase: ElectionStatus }) {
  const now = STEP_OF[phase]
  // A run-off carries over its candidates and pages, so its first two steps are already done
  const steps = [
    { name: 'Nominations', when: e.runoff_of ? 'Carried over from the main election' : dayRange(e.nominations_open_at, e.nominations_close_at) },
    { name: 'Campaign', when: e.runoff_of ? 'Pages carried over' : dayRange(e.campaign_open_at, e.campaign_close_at) },
    { name: 'Voting', when: timeRange(e.voting_open_at, e.voting_close_at) },
    { name: 'Results', when: e.voting_close_at ? dayAndTime(e.closed_early_at ?? e.voting_close_at) : 'Dates not set' },
  ]
  return (
    <ol aria-label="Election timeline" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {steps.map((s, i) => {
        const state = i < now ? 'DONE' : i === now ? 'NOW' : 'NEXT'
        const look = state === 'DONE' ? 'bg-navy text-white' : state === 'NOW' ? 'bg-magenta text-white' : 'border border-line bg-white text-navy'
        return (
          <li key={s.name} aria-current={state === 'NOW' ? 'step' : undefined} className={`flex flex-col gap-1.5 rounded-[18px] p-[18px] ${look}`}>
            <span className="text-[13px] font-bold opacity-85">
              STEP {i + 1} · {state}
            </span>
            <span className="font-heading text-2xl">{s.name}</span>
            <span className="text-sm opacity-85">{s.when}</span>
          </li>
        )
      })}
    </ol>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// Positions and candidates
// ---------------------------------------------------------------------------------------------------------------
function PositionsTable({
  election: e,
  positions,
  candidates,
  runs,
  myId,
  photos,
}: {
  election: Election
  positions: Position[]
  candidates: Candidate[]
  runs: boolean
  myId: string
  photos: Record<string, string>
}) {
  const published = !!e.pages_published_at
  if (!positions.length) {
    return (
      <Card>
        <p className="text-[15px] text-muted">{runs ? 'No positions yet. Add them in Edit setup.' : 'No positions yet.'}</p>
      </Card>
    )
  }
  return (
    <div className="overflow-x-auto">
      <table className="data-table min-w-[700px]">
        <thead>
          <tr>
            <th scope="col" className="w-[26%]">Position</th>
            <th scope="col" className="w-[34%]">Candidates</th>
            <th scope="col" className="w-[18%]">Campaign pages</th>
            <th scope="col" className="w-[22%]">
              <span className="sr-only">Open</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => {
            const here = candidates.filter((c) => c.position_id === p.id && isActive(c))
            // What everyone sees once pages are live: the approved, published candidates
            const shown = published ? here.filter((c) => c.status === 'approved' && c.nomination_status === 'approved') : here
            const accepted = here.filter((c) => c.nomination_status === 'approved')
            const pending = here.filter((c) => c.nomination_status === 'pending')
            const mine = here.find((c) => c.profile_id === myId)
            const seesCandidates = runs || published
            const unopposed = seesCandidates && (published ? shown.length === 1 : accepted.length === 1 && !pending.length && e.status !== 'nominations' && e.status !== 'draft')

            let pill: ReactNode
            if (unopposed) pill = <Pill tone="blue">Unopposed</Pill>
            else if (published) pill = shown.length ? <Pill tone="green">Published</Pill> : <Pill tone="grey">No candidates</Pill>
            else if (runs && here.length) {
              const ready = accepted.filter((c) => c.status === 'approved').length
              pill = <Pill tone={ready && ready === accepted.length && !pending.length ? 'green' : 'amber'}>{`${ready} of ${accepted.length} approved`}</Pill>
            } else if (runs) pill = <Pill tone="grey">No nominations</Pill>
            else pill = <Pill tone="grey">Not live yet</Pill>

            const linkTo = mine ?? shown[0]
            return (
              <tr key={p.id}>
                <th scope="row" className="font-bold">
                  {p.title}
                </th>
                <td>
                  {seesCandidates ? (
                    shown.length ? (
                      <div className="flex items-center gap-2.5">
                        <div className="flex pl-2">
                          {shown.slice(0, 5).map((c) => (
                            <span key={c.id} className="-ml-2 rounded-full border-2 border-white" title={c.full_name}>
                              <Avatar name={c.full_name} url={c.photo_path ? photos[c.photo_path] : null} size={32} />
                            </span>
                          ))}
                        </div>
                        <span>
                          {shown.length} {shown.length === 1 ? 'candidate' : 'candidates'}
                          {!published && pending.length ? <span className="text-muted"> · {pending.length} waiting</span> : null}
                        </span>
                      </div>
                    ) : (
                      <span className="text-muted">None yet</span>
                    )
                  ) : (
                    <span className="text-muted">{mine ? 'You, and others once pages go live' : 'Shown when pages go live'}</span>
                  )}
                </td>
                <td>{pill}</td>
                <td>
                  {linkTo ? (
                    <Link to={`/elections/candidate/${linkTo.id}`} className="font-semibold text-blue hover:text-navy hover:underline">
                      {mine && !published ? 'Your campaign page' : 'Campaign pages'}
                    </Link>
                  ) : null}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// The navy card beside the table: what this step means right now
// ---------------------------------------------------------------------------------------------------------------
function PhaseCard({
  election: e,
  phase,
  candidates,
  runs,
  turnout,
  canVote,
  voted,
}: {
  election: Election
  phase: ElectionStatus
  candidates: Candidate[]
  runs: boolean
  turnout: Loaded['turnout']
  canVote: boolean
  voted: boolean
}) {
  const active = candidates.filter(isActive)
  let title = PHASE_LABEL[phase]
  let big: ReactNode = null
  let body: ReactNode = null
  let bar: number | null = null

  if (phase === 'draft') {
    body = 'Only you and the observer see this election. Every member sees it once you open nominations.'
  } else if (phase === 'nominations') {
    const days = daysUntil(e.nominations_close_at)
    big = (
      <>
        {days} <span className="text-[28px] text-[#C9D6EE]">{days === 1 ? 'day left' : 'days left'}</span>
      </>
    )
    body = (
      <>
        Current Shapers nominate themselves for one position, until {e.nominations_close_at ? dayAndTime(e.nominations_close_at) : 'nominations close'}.
        {runs ? ` ${active.length} so far, ${active.filter((c) => c.nomination_status === 'pending').length} waiting for a decision.` : ''}
      </>
    )
  } else if (phase === 'campaign' && !e.pages_published_at) {
    title = 'Campaign pages'
    const accepted = active.filter((c) => c.nomination_status === 'approved')
    if (runs) {
      big = (
        <>
          {accepted.filter((c) => c.status === 'approved').length} <span className="text-[28px] text-[#C9D6EE]">of {accepted.length}</span>
        </>
      )
      bar = accepted.length ? (accepted.filter((c) => c.status === 'approved').length / accepted.length) * 100 : 0
    }
    body = (
      <>
        {runs ? 'Pages approved. ' : ''}Every candidate gets the same page template. The Elections Chair approves each one, and all
        pages go live together{e.campaign_open_at ? `, from ${dayMonthOf(e.campaign_open_at)}` : ''}.
      </>
    )
  } else if (phase === 'campaign') {
    title = 'Campaign'
    const days = daysUntil(e.voting_open_at)
    big = (
      <>
        {days} <span className="text-[28px] text-[#C9D6EE]">{days === 1 ? 'day to go' : 'days to go'}</span>
      </>
    )
    body = (
      <>
        Campaign pages are live. Read them and ask the candidates questions. Voting opens {e.voting_open_at ? dayAndTime(e.voting_open_at) : 'soon'}.
      </>
    )
  } else if (turnout) {
    title = phase === 'voting' ? 'Live turnout' : 'Turnout'
    big = (
      <>
        {turnout.voted} <span className="text-[28px] text-[#C9D6EE]">of {turnout.eligible}</span>
      </>
    )
    bar = turnout.eligible ? (turnout.voted / turnout.eligible) * 100 : 0
    body =
      phase === 'voting'
        ? `Shapers who have voted. Vote counts stay sealed until ${e.voting_close_at ? clock(e.voting_close_at) : 'voting closes'}, even for the Elections Chair.`
        : phase === 'certified'
          ? 'Shapers who voted. The results are certified.'
          : 'Shapers who voted. Voting has closed and the results are open.'
  }
  const links =
    phase === 'voting' ? (
      <div className="flex flex-wrap items-center gap-2.5">
        {canVote ? <ButtonLink to={`/elections/ballot/${e.id}`}>Vote now</ButtonLink> : null}
        {voted ? <Pill tone="green">You have voted</Pill> : null}
        <ButtonLink to={`/elections/results/${e.id}`} variant="secondary">
          Live turnout
        </ButtonLink>
      </div>
    ) : phase === 'closed' || phase === 'certified' ? (
      <ButtonLink to={`/elections/results/${e.id}`} variant="secondary" className="self-start">
        See the results
      </ButtonLink>
    ) : null

  return (
    <section className="flex h-fit flex-col gap-3 rounded-card bg-navy p-6 text-white xl:mt-[46px]">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[26px]">{title}</h2>
        <Pill tone={phase === 'voting' ? 'magenta' : 'blue'}>{PHASE_LABEL[phase]}</Pill>
      </div>
      {big ? <div className="font-heading text-[64px] leading-none">{big}</div> : null}
      {bar !== null ? <ProgressBar percent={bar} tone="pink" height={12} track="#2B3B66" /> : null}
      {body ? <p className="text-[15px] leading-normal text-[#C9D6EE]">{body}</p> : null}
      {links}
    </section>
  )
}

/** Before nominations open: what the Chair still has to do */
function SetupChecklist({ election: e, positions }: { election: Election; positions: Position[] }) {
  const items = [
    { done: positions.length > 0, label: positions.length ? `${positions.length} positions on the ballot` : 'Add the positions on the ballot' },
    { done: !!e.observer_id, label: e.observer ? `Observer: ${e.observer.full_name}` : 'Name the independent observer' },
    {
      done: !!(e.nominations_open_at && e.nominations_close_at && e.campaign_open_at && e.campaign_close_at && e.voting_open_at && e.voting_close_at),
      label: 'Set every date in the timeline',
    },
  ]
  return (
    <Card>
      <h2 className="text-[22px]">Before you open nominations</h2>
      <ul className="flex flex-col gap-2 text-[15px]">
        {items.map((i) => (
          <li key={i.label} className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className={`flex size-6 flex-none items-center justify-center rounded-full text-[13px] font-bold ${i.done ? 'bg-[#DDF3E6] text-[#0E6B3A]' : 'bg-page text-muted'}`}
            >
              {i.done ? '✓' : ''}
            </span>
            <span>
              <span className="sr-only">{i.done ? 'Done: ' : 'To do: '}</span>
              {i.label}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// The signed-in Shaper's own nomination
// ---------------------------------------------------------------------------------------------------------------
function MyNomination({
  election: e,
  phase,
  race,
  others,
  positions,
  onWithdraw,
}: {
  election: Election
  phase: ElectionStatus
  race: Candidate | null
  others: Candidate[]
  positions: Position[]
  onWithdraw: (c: Candidate) => void
}) {
  const lastRejected = others.filter((c) => c.nomination_status === 'rejected').at(-1)
  return (
    <Card>
      <h2 className="text-[26px]">Your nomination</h2>
      {race ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="blue">{`Running for ${positionTitle(positions, race.position_id)}`}</Pill>
            <Pill tone={NOMINATION_LABEL[race.nomination_status].tone}>{NOMINATION_LABEL[race.nomination_status].label}</Pill>
            {race.nomination_status === 'approved' ? <Pill tone={PAGE_LABEL[race.status].tone}>{PAGE_LABEL[race.status].label}</Pill> : null}
          </div>
          <p className="text-[15px] leading-normal text-[#3C4C75]">
            {race.nomination_status === 'pending'
              ? 'The Elections Chair will accept or reject your nomination. You can start writing your campaign page now.'
              : race.status === 'changes_requested'
                ? 'The Chair asked for changes to your page.'
                : race.status === 'submitted'
                  ? 'Your page is waiting for the Chair’s approval.'
                  : race.status === 'approved'
                    ? e.pages_published_at
                      ? 'Your page is live.'
                      : 'Your page is approved. All pages go live together when the Chair publishes them.'
                    : 'Write your campaign page and submit it for approval.'}
          </p>
          {race.status === 'changes_requested' && race.chair_note ? (
            <blockquote className="rounded-2xl bg-page px-4 py-3 text-[15px]">
              <span className="font-semibold">The Chair’s note: </span>
              {race.chair_note}
            </blockquote>
          ) : null}
          <div className="flex flex-wrap items-center gap-4">
            <Link
              to={`/elections/candidate/${race.id}`}
              className="inline-flex min-h-11 items-center rounded-full bg-magenta px-[22px] text-[15px] font-semibold text-white hover:bg-[#A30D4C]"
            >
              {e.pages_published_at ? 'Open your campaign page' : 'Write your campaign page'}
            </Link>
            {['nominations', 'campaign'].includes(phase) ? (
              <LinkButton danger onClick={() => onWithdraw(race)}>
                Withdraw
              </LinkButton>
            ) : null}
          </div>
        </>
      ) : lastRejected ? (
        <>
          <Pill tone="magenta">{`Not accepted for ${positionTitle(positions, lastRejected.position_id)}`}</Pill>
          {lastRejected.nomination_note ? (
            <blockquote className="rounded-2xl bg-page px-4 py-3 text-[15px]">
              <span className="font-semibold">The Chair’s reason: </span>
              {lastRejected.nomination_note}
            </blockquote>
          ) : null}
          {nominationsOpen(e) ? <p className="text-[15px] text-muted">You can still stand for another position while nominations are open.</p> : null}
        </>
      ) : (
        <p className="text-[15px] text-muted">You withdrew your candidacy.</p>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// The Chair's (and the observer's) list of every nomination
// ---------------------------------------------------------------------------------------------------------------
function Nominations({
  election: e,
  phase,
  positions,
  candidates,
  isChair,
  onDialog,
}: {
  election: Election
  phase: ElectionStatus
  positions: Position[]
  candidates: Candidate[]
  isChair: boolean
  onDialog: (d: Dialog) => void
}) {
  const decidable = !e.pages_published_at && (phase === 'nominations' || phase === 'campaign')
  const order = new Map(positions.map((p, i) => [p.id, i]))
  const rows = [...candidates].sort(
    (a, b) => (order.get(a.position_id) ?? 0) - (order.get(b.position_id) ?? 0) || Number(!isActive(a)) - Number(!isActive(b)) || a.created_at.localeCompare(b.created_at),
  )
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-[26px]">Nominations</h2>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="data-table min-w-[860px]">
            <thead>
              <tr>
                <th scope="col" className="w-[22%]">Shaper</th>
                <th scope="col" className="w-[18%]">Position</th>
                <th scope="col" className="w-[22%]">Nomination</th>
                <th scope="col" className="w-[18%]">Campaign page</th>
                <th scope="col" className="w-[20%]">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => {
                const withdrawn = c.status === 'withdrawn'
                const n = NOMINATION_LABEL[c.nomination_status]
                return (
                  <tr key={c.id} className={withdrawn || c.nomination_status === 'rejected' ? 'text-muted' : undefined}>
                    <th scope="row">
                      <Link to={`/elections/candidate/${c.id}`} className="font-semibold text-navy hover:text-blue hover:underline">
                        {c.full_name}
                      </Link>
                    </th>
                    <td>{positionTitle(positions, c.position_id)}</td>
                    <td>
                      {withdrawn ? (
                        <Pill tone="grey">Withdrawn</Pill>
                      ) : (
                        <div className="flex flex-col gap-1">
                          <Pill tone={n.tone}>{n.label}</Pill>
                          {c.nomination_status === 'rejected' && c.nomination_note ? <span className="text-sm">{c.nomination_note}</span> : null}
                        </div>
                      )}
                    </td>
                    <td>{withdrawn || c.nomination_status === 'rejected' ? '—' : <Pill tone={PAGE_LABEL[c.status].tone}>{PAGE_LABEL[c.status].label}</Pill>}</td>
                    <td>
                      {isChair && !withdrawn ? (
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {decidable && c.nomination_status !== 'approved' ? (
                            <LinkButton onClick={() => onDialog({ kind: 'accept', candidate: c })} label={`Accept ${c.full_name}`}>
                              Accept
                            </LinkButton>
                          ) : null}
                          {decidable && c.nomination_status !== 'rejected' ? (
                            <LinkButton danger onClick={() => onDialog({ kind: 'reject', candidate: c })} label={`Reject ${c.full_name}`}>
                              Reject
                            </LinkButton>
                          ) : null}
                          {c.status === 'submitted' && c.nomination_status === 'approved' ? (
                            <Link to={`/elections/candidate/${c.id}`} className="text-[15px] font-semibold text-blue hover:text-navy hover:underline">
                              Review page
                            </Link>
                          ) : null}
                          {['nominations', 'campaign'].includes(phase) && c.nomination_status !== 'rejected' ? (
                            <LinkButton danger onClick={() => onDialog({ kind: 'withdraw', candidate: c })} label={`Withdraw ${c.full_name}`}>
                              Withdraw
                            </LinkButton>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Card>
          <p className="text-[15px] text-muted">No nominations yet.</p>
        </Card>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// Publishing every approved page at once (publish_campaign_pages() in 017)
// ---------------------------------------------------------------------------------------------------------------
function PublishModal({
  election: e,
  positions,
  candidates,
  onClose,
  onDone,
}: {
  election: Election
  positions: Position[]
  candidates: Candidate[]
  onClose: () => void
  onDone: (message: string) => void
}) {
  const active = candidates.filter(isActive)
  const pending = active.filter((c) => c.nomination_status === 'pending')
  const notReady = active.filter((c) => c.nomination_status === 'approved' && c.status !== 'approved')
  const ready = active.filter((c) => c.nomination_status === 'approved' && c.status === 'approved')
  return (
    <ConfirmModal
      title="Publish campaign pages"
      label={`Publish ${ready.length} ${ready.length === 1 ? 'page' : 'pages'}`}
      busyLabel="Publishing…"
      onClose={onClose}
      run={async () => {
        const { data, error } = await supabase.rpc('publish_campaign_pages', { p_election: e.id })
        if (error) throw error
        onDone(`${data} campaign pages are live. Every member can now read them and ask questions.`)
      }}
    >
      <p>All approved pages go live together, for every member. After this, pages can’t change and nominations can’t be decided.</p>
      {pending.length || notReady.length ? (
        <div className="rounded-2xl bg-[#FDF0D5] px-4 py-3 text-[#8A5A00]">
          <p className="font-semibold">Not ready yet:</p>
          <ul className="list-disc pl-5">
            {pending.map((c) => (
              <li key={c.id}>
                {c.full_name} ({positionTitle(positions, c.position_id)}): nomination not decided
              </li>
            ))}
            {notReady.map((c) => (
              <li key={c.id}>
                {c.full_name} ({positionTitle(positions, c.position_id)}): {PAGE_LABEL[c.status].label.toLowerCase()}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <ul className="list-disc pl-5">
          {positions.map((p) => {
            const n = ready.filter((c) => c.position_id === p.id).length
            return (
              <li key={p.id}>
                {p.title}: {n === 1 ? '1 candidate (unopposed)' : `${n} candidates`}
              </li>
            )
          })}
        </ul>
      )}
    </ConfirmModal>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// The bottom row
// ---------------------------------------------------------------------------------------------------------------
function Shield() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#155597" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 flex-none">
      <path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" />
    </svg>
  )
}

function WhoSeesWhat({ election: e }: { election: Election }) {
  const lines: [string, string][] = [
    [`Elections Chair${e.chair ? ` (${e.chair.full_name})` : ''}`, 'runs nominations, campaign pages and the timeline. Cannot see votes before close.'],
    [
      `Independent observer${e.observer ? ` (${e.observer.full_name}${e.observer_label ? `, ${e.observer_label}` : ''})` : ''}`,
      e.observer ? 'checks the setup and confirms the count.' : 'an alum or another hub’s member, who checks the setup and confirms the count.',
    ],
    ['Super admins', 'locked out of all election data from nominations to results.'],
    ['Secret ballot', 'who voted and how they voted are stored apart. No one can match a voter to a ballot.'],
    ['Candidates', 'cannot change any election setting.'],
  ]
  return (
    <Card>
      <h2 className="text-[26px]">Who can see what</h2>
      {lines.map(([who, what]) => (
        <div key={who} className="flex gap-3 border-t border-[#E1E7EF] py-2.5 text-[15px] leading-normal">
          <Shield />
          <span>
            <strong>{who}:</strong> {what}
          </span>
        </div>
      ))}
    </Card>
  )
}

function Eligibility({
  election: e,
  runs,
  rows,
  onList,
  onOpen,
}: {
  election: Election
  runs: boolean
  rows: EligibleRow[] | null
  onList: boolean | null
  onOpen: () => void
}) {
  const frozen = !!e.eligibility_frozen_at
  const when = frozen
    ? `The list was frozen when nominations closed on ${dayMonthOf(e.eligibility_frozen_at!)}.`
    : `The list freezes when nominations close${e.nominations_close_at ? ` on ${dayMonthOf(e.nominations_close_at)}` : ''}.`
  return (
    <Card>
      <h2 className="text-[26px]">Eligibility</h2>
      {runs && rows ? (
        <div className="font-heading text-5xl leading-none">{rows.length}</div>
      ) : frozen && onList !== null ? (
        <Pill tone={onList ? 'green' : 'grey'}>{onList ? 'You are on the list' : 'You are not on the list'}</Pill>
      ) : null}
      <p className="text-[15px] leading-normal text-[#3C4C75]">
        {runs && rows && !frozen ? 'Current Shapers would be on the list today. ' : 'Current Shapers can vote. '}
        Alumni and applicants cannot. {when}
      </p>
      {runs && rows ? (
        <Button variant="secondary" className="self-start" onClick={onOpen}>
          See the list
        </Button>
      ) : null}
    </Card>
  )
}
