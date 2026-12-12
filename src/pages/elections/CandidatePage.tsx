import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { useMe } from '../../auth/AuthProvider'
import { Button, Card, ErrorNote, Pill, Spinner, friendlyError, inputClass, textareaClass } from '../../components/ui'
import { isCurrentShaper } from '../../lib/access'
import { timeAgo } from '../../lib/dates'
import { usePhotoUrls } from '../../lib/photos'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import { LinkButton } from '../projects/shared'
import { CampaignForm } from './CampaignForm'
import { ConfirmModal, NoteModal, decideNomination, withdraw } from './ElectionDialogs'
import {
  CANDIDATE_COLUMNS,
  ELECTION_COLUMNS,
  NOMINATION_LABEL,
  PAGE_LABEL,
  dayMonthOf,
  isActive,
  phaseOf,
  type Candidate,
  type Election,
  type Position,
  type Question,
} from './shared'

// design/Candidate.dc.html: one candidate's campaign page, the same template for everyone.
// Who sees it is decided by candidates_select in 004: the candidate, the Chair and the observer always; every other
// member once the Chair has approved it and published all pages together. Questions follow questions_select.

type Loaded = {
  candidate: Candidate
  election: Election
  position: Position | null
  /** The other candidates for this position that this person can see */
  siblings: Candidate[]
  questions: Question[]
} | null

async function load(id: string): Promise<Loaded> {
  const c = must(await supabase.from('election_candidates').select(CANDIDATE_COLUMNS).eq('id', id).maybeSingle()) as unknown as Candidate | null
  if (!c) return null
  const [election, position, siblings, questions] = await Promise.all([
    supabase.from('elections').select(ELECTION_COLUMNS).eq('id', c.election_id).single(),
    supabase.from('election_positions').select('id, election_id, title, sort_order').eq('id', c.position_id).maybeSingle(),
    supabase.from('election_candidates').select('id, full_name, status, nomination_status, sort_order, created_at').eq('position_id', c.position_id).order('sort_order').order('created_at'),
    supabase.from('election_questions').select('id, candidate_id, question, answer, answered_at, is_hidden, created_at').eq('candidate_id', id).order('created_at'),
  ])
  return {
    candidate: c,
    election: must(election) as unknown as Election,
    position: must(position) as Position | null,
    siblings: must(siblings) as unknown as Candidate[],
    questions: must(questions) as Question[],
  }
}

type Dialog = 'accept' | 'reject' | 'approve' | 'changes' | 'withdraw'

export default function CandidatePage() {
  const { id = '' } = useParams()
  const me = useMe()
  const { data, error, loading, reload } = useAsync(() => load(id), [id])
  const [editing, setEditing] = useState(false)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const photos = usePhotoUrls([data?.candidate.photo_path], 'elections')

  const done = (message: string) => {
    setDialog(null)
    setEditing(false)
    setNotice(message)
    void reload()
  }

  if (!data) {
    return (
      <div className="flex flex-col gap-6">
        <Breadcrumb />
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {loading ? (
          <Spinner />
        ) : !error ? (
          <Card>
            <h1 className="text-[32px]">Not open to you yet</h1>
            <p className="text-[15px] text-muted">Campaign pages go live together once the Elections Chair publishes them.</p>
          </Card>
        ) : null}
      </div>
    )
  }

  const { candidate: c, election: e, position, siblings, questions } = data
  const phase = phaseOf(e)
  const published = !!e.pages_published_at
  const mine = c.profile_id === me.profileId
  const isChair = e.chair_id === me.profileId
  const runs = isChair || e.observer_id === me.profileId
  const withdrawn = c.status === 'withdrawn'
  const rejected = c.nomination_status === 'rejected'
  const canEdit = mine && !published && !withdrawn && !rejected
  const decidable = isChair && !published && (phase === 'nominations' || phase === 'campaign') && !withdrawn
  const live = published && c.status === 'approved' && !rejected && !withdrawn
  const photoUrl = c.photo_path ? photos[c.photo_path] ?? null : null
  const others = siblings.filter((s) => s.id !== c.id && isActive(s) && (runs || (s.status === 'approved' && published)))

  return (
    <div className="flex flex-col gap-6">
      <Breadcrumb position={position?.title} name={c.full_name} />

      {notice ? (
        <p role="status" className="flex items-start justify-between gap-3 rounded-2xl border border-[#BFE5CE] bg-[#DDF3E6] px-4 py-3 text-[15px] text-[#0E6B3A]">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer font-semibold hover:underline">
            Dismiss
          </button>
        </p>
      ) : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}

      {others.length ? (
        <nav aria-label={`Candidates for ${position?.title ?? 'this position'}`} className="flex flex-wrap items-center gap-2">
          <span className="text-[15px] text-muted">Also running:</span>
          {others.map((s) => (
            <Link key={s.id} to={`/elections/candidate/${s.id}`} className="rounded-full border border-line bg-white px-4 py-2 text-[15px] font-semibold hover:border-blue">
              {s.full_name}
            </Link>
          ))}
        </nav>
      ) : null}

      {(mine || runs) && !live ? (
        <StatusCard
          candidate={c}
          mine={mine}
          isChair={isChair}
          decidable={decidable}
          canEdit={canEdit && !editing}
          withdrawable={(mine || isChair) && !withdrawn && !rejected && (phase === 'nominations' || phase === 'campaign')}
          published={published}
          onEdit={() => setEditing(true)}
          onDialog={setDialog}
        />
      ) : null}

      {editing ? (
        <CampaignForm
          candidate={c}
          photoUrl={photoUrl}
          canSubmit={c.nomination_status === 'approved'}
          onCancel={() => setEditing(false)}
          onSaved={done}
        />
      ) : (
        <PageView election={e} candidate={c} position={position} photoUrl={photoUrl} live={live} />
      )}

      {!editing ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Video candidate={c} />
          <Questions
            candidate={c}
            election={e}
            questions={questions}
            mine={mine}
            isChair={isChair}
            canAsk={live && isCurrentShaper(me) && (phase === 'campaign' || phase === 'voting')}
            onChanged={(m) => {
              if (m) setNotice(m)
              void reload()
            }}
          />
        </div>
      ) : null}

      {dialog === 'accept' ? (
        <ConfirmModal
          title="Accept nomination"
          label="Accept"
          busyLabel="Accepting…"
          onClose={() => setDialog(null)}
          run={async () => {
            await decideNomination(c, true)
            done(`Accepted ${c.full_name}’s nomination.`)
          }}
        >
          <p>Accept {c.full_name}’s nomination for {position?.title ?? 'this position'}? They can then submit their page for your approval.</p>
        </ConfirmModal>
      ) : null}
      {dialog === 'reject' ? (
        <NoteModal
          title="Reject nomination"
          intro={`${c.full_name} sees your reason. They can still stand for another position while nominations are open.`}
          fieldLabel="Reason"
          label="Reject nomination"
          onClose={() => setDialog(null)}
          run={async (note) => {
            await decideNomination(c, false, note)
            done(`Rejected ${c.full_name}’s nomination.`)
          }}
        />
      ) : null}
      {dialog === 'approve' ? (
        <ConfirmModal
          title="Approve this page"
          label="Approve"
          busyLabel="Approving…"
          onClose={() => setDialog(null)}
          run={async () => {
            await setPageStatus(c, 'approved')
            done(`Approved ${c.full_name}’s page. It goes live with the others when you publish.`)
          }}
        >
          <p>The page goes live with every other approved page when you press Publish on the Elections page. If {c.full_name} edits it before then, it comes back to you.</p>
        </ConfirmModal>
      ) : null}
      {dialog === 'changes' ? (
        <NoteModal
          title="Ask for changes"
          intro={`${c.full_name} sees your note, makes the changes and submits again. You don’t edit the page yourself.`}
          fieldLabel="What needs to change"
          label="Send back"
          onClose={() => setDialog(null)}
          run={async (note) => {
            await setPageStatus(c, 'changes_requested', note)
            done(`Sent ${c.full_name}’s page back with your note.`)
          }}
        />
      ) : null}
      {dialog === 'withdraw' ? (
        <ConfirmModal
          title="Withdraw candidacy"
          label="Withdraw"
          busyLabel="Withdrawing…"
          onClose={() => setDialog(null)}
          run={async () => {
            await withdraw(c)
            done(mine ? 'You have withdrawn.' : `${c.full_name} has been withdrawn.`)
          }}
        >
          <p>
            {mine ? 'You' : c.full_name} will no longer stand for {position?.title ?? 'this position'}. This can’t be undone.
          </p>
        </ConfirmModal>
      ) : null}
    </div>
  )
}

async function setPageStatus(c: Candidate, status: 'approved' | 'changes_requested', note?: string) {
  const { error, count } = await supabase
    .from('election_candidates')
    .update(status === 'approved' ? { status } : { status, chair_note: note }, { count: 'exact' })
    .eq('id', c.id)
  if (error) throw error
  if (count === 0) throw new Error("You don't have permission to do that.")
}

function Breadcrumb({ position, name }: { position?: string; name?: string }) {
  return (
    <nav aria-label="Breadcrumb" className="text-[15px] text-muted">
      <Link to="/elections" className="text-blue hover:text-navy hover:underline">
        Elections
      </Link>
      {position ? ` / ${position}` : ''}
      {name ? ` / ${name}` : ''}
    </nav>
  )
}

/** For the candidate, the Chair and the observer, until the page is live */
function StatusCard({
  candidate: c,
  mine,
  isChair,
  decidable,
  canEdit,
  withdrawable,
  published,
  onEdit,
  onDialog,
}: {
  candidate: Candidate
  mine: boolean
  isChair: boolean
  decidable: boolean
  canEdit: boolean
  withdrawable: boolean
  published: boolean
  onEdit: () => void
  onDialog: (d: Dialog) => void
}) {
  const withdrawn = c.status === 'withdrawn'
  const n = NOMINATION_LABEL[c.nomination_status]
  const p = PAGE_LABEL[c.status]
  const chairCanReview = isChair && !published && c.nomination_status === 'approved'
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        {withdrawn ? <Pill tone="grey">Withdrawn</Pill> : <Pill tone={n.tone}>{n.label}</Pill>}
        {!withdrawn && c.nomination_status !== 'rejected' ? <Pill tone={p.tone}>{p.label}</Pill> : null}
        {published && !withdrawn ? <Pill tone="grey">Pages published</Pill> : null}
      </div>
      {c.nomination_status === 'rejected' && c.nomination_note ? (
        <p className="text-[15px]">
          <span className="font-semibold">The Chair’s reason: </span>
          {c.nomination_note}
        </p>
      ) : null}
      {c.status === 'changes_requested' && c.chair_note ? (
        <p className="text-[15px]">
          <span className="font-semibold">What to change: </span>
          {c.chair_note}
        </p>
      ) : null}
      {mine && !withdrawn && c.nomination_status === 'pending' ? (
        <p className="text-[15px] text-[#3C4C75]">You can write your page now. You can submit it once the Chair accepts your nomination.</p>
      ) : null}
      {mine && published && !withdrawn && c.status !== 'approved' ? (
        <p className="text-[15px] text-[#3C4C75]">Pages have been published without yours, so it can no longer change.</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        {canEdit ? <Button onClick={onEdit}>{c.pitch || c.why_running ? 'Edit your page' : 'Write your page'}</Button> : null}
        {decidable && c.nomination_status !== 'approved' ? <Button onClick={() => onDialog('accept')}>Accept nomination</Button> : null}
        {chairCanReview && c.status === 'submitted' ? <Button onClick={() => onDialog('approve')}>Approve page</Button> : null}
        {chairCanReview && (c.status === 'submitted' || c.status === 'approved') ? (
          <Button variant="secondary" onClick={() => onDialog('changes')}>
            Ask for changes
          </Button>
        ) : null}
        {decidable && c.nomination_status !== 'rejected' ? (
          <LinkButton danger onClick={() => onDialog('reject')}>
            Reject nomination
          </LinkButton>
        ) : null}
        {withdrawable ? (
          <LinkButton danger onClick={() => onDialog('withdraw')}>
            Withdraw
          </LinkButton>
        ) : null}
      </div>
    </Card>
  )
}

function Placeholder({ children }: { children: string }) {
  return <span className="text-muted italic">{children}</span>
}

function PageView({
  election: e,
  candidate: c,
  position,
  photoUrl,
  live,
}: {
  election: Election
  candidate: Candidate
  position: Position | null
  photoUrl: string | null
  live: boolean
}) {
  const goLive = e.pages_published_at
    ? `Pages went live together on ${dayMonthOf(e.pages_published_at)}.`
    : `Pages go live together${e.campaign_open_at ? ` on ${dayMonthOf(e.campaign_open_at)}` : ''}.`
  return (
    <>
      <section className="grid grid-cols-1 overflow-hidden rounded-card border border-line bg-white md:grid-cols-3">
        <div className="flex min-h-[320px] items-center justify-center bg-[#DCE8F7] text-[15px] font-semibold text-[#124A85]">
          {photoUrl ? <img src={photoUrl} alt={c.full_name} className="size-full object-cover" /> : c.photo_path ? 'Loading photo…' : 'Candidate photo'}
        </div>
        <div className="flex flex-col gap-3.5 p-8 md:col-span-2">
          <div className="flex flex-wrap gap-2">
            <span className="inline-block whitespace-nowrap rounded-full bg-navy px-2.5 py-[3px] text-[13px] font-bold text-white">
              Running for {position?.title ?? 'a position'}
            </span>
            {live ? <Pill tone="green">Approved by Elections Chair</Pill> : null}
          </div>
          <h1 className="text-[40px] leading-none sm:text-[52px]">{c.full_name}</h1>
          <p className="text-[17px] leading-normal text-[#3C4C75]">
            {c.hub_role || 'Shaper'}
            {c.shaper_since ? ` · Shaper since ${c.shaper_since}` : ''}
          </p>
          <blockquote className="rounded-2xl bg-page p-5 font-heading text-[26px] font-bold leading-tight">
            {c.pitch || <Placeholder>No pitch yet.</Placeholder>}
          </blockquote>
          <p className="text-sm text-muted">Every candidate gets this same page. {goLive}</p>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h2 className="text-[26px]">Why I’m running</h2>
          <p className="whitespace-pre-line text-base leading-relaxed text-nav">{c.why_running || <Placeholder>Not written yet.</Placeholder>}</p>
        </Card>
        <Card>
          <h2 className="text-[26px]">Track record</h2>
          {c.track_record.length ? (
            c.track_record.map((t, i) => (
              <div key={i} className="border-t border-[#E1E7EF] py-2.5 text-[15px] leading-normal">
                <strong>{t.title}</strong>
                {t.change ? <div className="text-muted">{t.change}</div> : null}
              </div>
            ))
          ) : (
            <p className="text-[15px]">
              <Placeholder>Not added yet.</Placeholder>
            </p>
          )}
        </Card>
      </div>

      <Card>
        <h2 className="text-[26px]">Three priorities</h2>
        {c.priorities.length ? (
          <div className="grid grid-cols-1 gap-x-6 md:grid-cols-3">
            {c.priorities.map((p, i) => (
              <div key={i} className="flex gap-3.5 border-t border-[#E1E7EF] py-3">
                <span className="font-heading text-[32px] leading-none text-magenta">{i + 1}</span>
                <div>
                  <div className="text-base font-bold">{p.title}</div>
                  {p.how ? <div className="text-[15px] leading-normal text-[#3C4C75]">{p.how}</div> : null}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[15px]">
            <Placeholder>Not added yet.</Placeholder>
          </p>
        )}
      </Card>
    </>
  )
}

function Video({ candidate: c }: { candidate: Candidate }) {
  return (
    <Card>
      <h2 className="text-[26px]">1-minute video</h2>
      {c.video_url ? (
        <a
          href={c.video_url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex aspect-video flex-col items-center justify-center gap-3 rounded-[14px] bg-navy text-[15px] font-semibold text-white hover:bg-[#13286B]"
        >
          <svg width="44" height="44" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
          Watch the video{c.video_seconds ? ` (${c.video_seconds} seconds)` : ''}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : (
        <div className="flex aspect-video items-center justify-center rounded-[14px] bg-page text-[15px] text-muted">No video</div>
      )}
      <p className="text-sm text-muted">Optional. Up to 60 seconds.</p>
    </Card>
  )
}

function Questions({
  candidate: c,
  election: e,
  questions,
  mine,
  isChair,
  canAsk,
  onChanged,
}: {
  candidate: Candidate
  election: Election
  questions: Question[]
  mine: boolean
  isChair: boolean
  canAsk: boolean
  onChanged: (message?: string) => void
}) {
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function ask(ev: FormEvent) {
    ev.preventDefault()
    const q = question.trim()
    if (q.length < 3) return
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.rpc('ask_election_question', { p_candidate: c.id, p_question: q })
    setBusy(false)
    if (error) return setError(friendlyError(error))
    setQuestion('')
    onChanged(data === 1 ? 'Your question went to the candidate.' : `Your question went to all ${data} candidates for this role.`)
  }

  async function toggleHidden(q: Question) {
    setError(null)
    const { error } = await supabase.from('election_questions').update({ is_hidden: !q.is_hidden }).eq('id', q.id)
    if (error) return setError(friendlyError(error))
    onChanged()
  }

  return (
    <Card className="lg:col-span-2">
      <h2 className="text-[26px]">Questions from Shapers</h2>
      {!e.pages_published_at ? (
        <p className="text-[15px] text-muted">Shapers can ask questions once the pages go live.</p>
      ) : questions.length ? (
        questions.map((q) => (
          <div key={q.id} className="flex flex-col gap-1 border-t border-[#E1E7EF] py-2.5 text-[15px] leading-normal">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="font-semibold">{q.question}</div>
              <div className="flex items-center gap-3">
                {q.is_hidden ? <Pill tone="grey">Hidden by the Chair</Pill> : null}
                {isChair ? (
                  <LinkButton onClick={() => void toggleHidden(q)} danger={!q.is_hidden}>
                    {q.is_hidden ? 'Show' : 'Hide'}
                  </LinkButton>
                ) : null}
              </div>
            </div>
            {mine && !q.is_hidden ? (
              <AnswerBox question={q} onSaved={() => onChanged('Answer saved.')} />
            ) : q.answer ? (
              <div className="whitespace-pre-line text-[#3C4C75]">{q.answer}</div>
            ) : (
              <div className="text-muted">Not answered yet.</div>
            )}
          </div>
        ))
      ) : (
        <p className="text-[15px] text-muted">No questions yet.</p>
      )}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {canAsk && !mine ? (
        <form onSubmit={ask} className="flex flex-col gap-1.5">
          <label htmlFor="ask-question" className="text-sm font-semibold">
            Ask a question
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id="ask-question"
              type="text"
              minLength={3}
              maxLength={500}
              placeholder="Shown to all candidates for this role"
              value={question}
              onChange={(ev) => setQuestion(ev.target.value)}
              className={`${inputClass} min-w-0 flex-1`}
            />
            <Button type="submit" disabled={busy || question.trim().length < 3}>
              {busy ? 'Sending…' : 'Ask'}
            </Button>
          </div>
        </form>
      ) : null}
    </Card>
  )
}

function AnswerBox({ question: q, onSaved }: { question: Question; onSaved: () => void }) {
  const [answer, setAnswer] = useState(q.answer ?? '')
  const [open, setOpen] = useState(!q.answer)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(ev: FormEvent) {
    ev.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('election_questions').update({ answer: answer.trim() || null }).eq('id', q.id)
    setBusy(false)
    if (error) return setError(friendlyError(error))
    setOpen(false)
    onSaved()
  }

  if (!open) {
    return (
      <div className="flex flex-col gap-1">
        <div className="whitespace-pre-line text-[#3C4C75]">{q.answer}</div>
        <span className="text-[13px] text-muted">
          You answered {q.answered_at ? timeAgo(q.answered_at) : ''} ·{' '}
          <button type="button" onClick={() => setOpen(true)} className="cursor-pointer font-semibold text-blue hover:underline">
            Edit answer
          </button>
        </span>
      </div>
    )
  }
  return (
    <form onSubmit={save} className="flex flex-col gap-2">
      <label className="sr-only" htmlFor={`answer-${q.id}`}>
        Your answer
      </label>
      <textarea id={`answer-${q.id}`} rows={3} maxLength={2000} value={answer} onChange={(ev) => setAnswer(ev.target.value)} className={textareaClass} />
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <Button type="submit" variant="secondary" className="self-start" disabled={busy || !answer.trim()}>
        {busy ? 'Saving…' : 'Save answer'}
      </Button>
    </form>
  )
}
