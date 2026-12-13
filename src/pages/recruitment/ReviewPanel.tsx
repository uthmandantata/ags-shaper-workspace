import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Avatar, Button, ErrorNote, Field, Modal, Pill, friendlyError, textareaClass } from '../../components/ui'
import type { Me } from '../../lib/access'
import { dayMonthYear } from '../../lib/dates'
import { usePhotoUrls } from '../../lib/photos'
import { supabase } from '../../lib/supabase'
import { ConfirmTrash, LinkButton, selectClass } from '../projects/shared'
import {
  IDENTITY_STAGES,
  RECOMMENDATIONS,
  STAGES,
  averageScore,
  canMarkIneligible,
  canReview,
  eligibility,
  isRecruiter,
  movesFrom,
  openApplicationFile,
  reviewMean,
  type Applicant,
  type Assignment,
  type Criterion,
  type Identity,
  type Intake,
  type Move,
  type PoolMember,
  type Recommendation,
  type Review,
  type Stage,
} from './shared'

// The "#review" section of design/Recruitment.dc.html: the application, blind until the interview stage, the
// signed-in reviewer's scores and recommendation, and for Recruitment and the Curator the panel's reviews, the
// reviewers and the next step in the pipeline.

type Props = {
  me: Me
  intake: Intake
  applicant: Applicant
  criteria: Criterion[]
  assignments: Assignment[]
  reviews: Review[]
  pool: PoolMember[]
  onDone: (message: string) => void
  onTrashed: (message: string) => void
}

export default function ReviewPanel({ me, intake, applicant: a, criteria, assignments, reviews, pool, onDone, onTrashed }: Props) {
  const recruiter = isRecruiter(me)
  const reviewing = canReview(me, assignments, a.id)
  const named = IDENTITY_STAGES.includes(a.stage)
  const [revealed, setRevealed] = useState(false)
  const reveal = named || revealed
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [identityError, setIdentityError] = useState<string | null>(null)
  const elig = eligibility(a, intake)

  useEffect(() => {
    if (!reveal) return
    let live = true
    supabase
      .from('applicant_identities')
      .select('applicant_id, full_name, email, phone, city, attachments')
      .eq('applicant_id', a.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!live) return
        if (error) setIdentityError(friendlyError(error))
        else setIdentity(data as Identity | null)
      })
    return () => {
      live = false
    }
  }, [reveal, a.id])

  const askedKeys = new Set(intake.form_questions.map((q) => q.key))
  const earlier = Object.entries(a.answers ?? {}).filter(([k, v]) => !askedKeys.has(k) && v)

  return (
    <div id="review" className="scroll-mt-6">
      <section className="flex flex-col gap-3.5 rounded-card border border-line bg-white p-6" aria-labelledby="applicant-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-sm text-muted">
              {identity ? `${STAGES[a.stage].label} stage · name and contact details shown` : 'Blind review · names hidden until the interview stage'}
            </span>
            <h2 id="applicant-title" className="text-[30px]">
              Applicant {a.code}
              {identity ? <span className="text-[#3C4C75]"> · {identity.full_name}</span> : null}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={STAGES[a.stage].tone}>{STAGES[a.stage].label}</Pill>
            <Pill tone={elig.ok ? 'green' : 'magenta'}>{elig.text}</Pill>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-3.5">
            {identityError ? <ErrorNote>{identityError}</ErrorNote> : null}
            {identity ? (
              <div className="grid grid-cols-1 gap-3 rounded-[14px] bg-page p-3.5 text-[15px] sm:grid-cols-2">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-muted">Email</div>
                  <a href={`mailto:${identity.email}`} className="block truncate">
                    {identity.email}
                  </a>
                </div>
                <div>
                  <div className="text-[13px] font-semibold text-muted">Phone</div>
                  {identity.phone ? <a href={`tel:${identity.phone.replace(/\s+/g, '')}`}>{identity.phone}</a> : <span className="text-muted">Not given</span>}
                </div>
                {identity.city ? (
                  <div>
                    <div className="text-[13px] font-semibold text-muted">City</div>
                    <div>{identity.city}</div>
                  </div>
                ) : null}
              </div>
            ) : null}

            <p className="text-[15px] text-[#3C4C75]">
              {[a.focus_areas, a.age !== null ? `${a.age} on the closing date` : null, `applied ${dayMonthYear(a.submitted_at)}`].filter(Boolean).join(' · ')}
            </p>

            {intake.form_questions.map((q) => (
              <Answer key={q.key} label={q.label} text={a.answers?.[q.key]} />
            ))}
            {earlier.map(([k, v]) => (
              <Answer key={k} label={`Earlier question (${k.replace(/_/g, ' ')})`} text={v} />
            ))}

            <div>
              <div className="text-[13px] font-semibold text-muted">Attachments</div>
              {identity ? (
                identity.attachments.length ? (
                  <ul className="flex flex-col gap-1">
                    {identity.attachments.map((f) => (
                      <li key={f.path}>
                        <button type="button" onClick={() => void openApplicationFile(f.path)} className="cursor-pointer text-[15px] font-semibold text-blue hover:text-navy hover:underline">
                          {f.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[15px] text-muted">None sent</p>
                )
              ) : (
                <p className="text-[15px] text-muted">The CV is hidden until the interview stage, because it shows who the applicant is.</p>
              )}
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-5">
            {reviewing ? (
              <MyReview
                applicant={a}
                criteria={criteria}
                own={reviews.find((r) => r.reviewer_id === me.profileId) ?? null}
                onDone={onDone}
              />
            ) : null}
            {recruiter ? (
              <PanelAndDecision
                me={me}
                intake={intake}
                applicant={a}
                assignments={assignments}
                reviews={reviews}
                pool={pool}
                identity={identity}
                canReveal={!reveal}
                onReveal={() => setRevealed(true)}
                onDone={onDone}
                onTrashed={onTrashed}
              />
            ) : null}
            {!reviewing && !recruiter ? <p className="text-[15px] text-muted">You aren’t assigned to review this applicant.</p> : null}
          </div>
        </div>
      </section>
    </div>
  )
}

function Answer({ label, text }: { label: string; text?: string }) {
  return (
    <div>
      <div className="text-[13px] font-semibold text-muted">{label}</div>
      <p className={`mt-1.5 whitespace-pre-line text-[15px] leading-[1.55] ${text ? 'text-[#2B3B66]' : 'text-muted'}`}>{text || 'No answer'}</p>
    </div>
  )
}

/** One criterion's 1-5 score: the squares fill up to the chosen score (design) */
function ScoreRow({ label, value, onChange }: { label: string; value: number | null; onChange?: (n: number) => void }) {
  return (
    <div className="flex flex-col gap-2" role="group" aria-label={label}>
      <span className="text-[15px] font-semibold">{label}</span>
      <div className="flex gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => {
          const filled = value !== null && n <= value
          const cls = `flex size-8 items-center justify-center rounded-lg text-[13px] font-bold ${filled ? 'bg-navy text-white' : 'bg-page text-[#3C4C75]'}`
          return onChange ? (
            <button
              key={n}
              type="button"
              aria-pressed={value === n}
              aria-label={`${n} of 5`}
              onClick={() => onChange(n)}
              className={`${cls} cursor-pointer hover:ring-2 hover:ring-blue/30`}
            >
              {n}
            </button>
          ) : (
            <span key={n} className={cls} aria-hidden={value !== n}>
              {n}
            </span>
          )
        })}
        {!onChange ? <span className="sr-only">{value ?? 'No'} of 5</span> : null}
      </div>
    </div>
  )
}

const RECOMMEND_BUTTONS: { rec: Recommendation; label: string }[] = [
  { rec: 'interview', label: 'Recommend interview' },
  { rec: 'hold', label: 'Hold' },
  { rec: 'decline', label: 'Decline' },
]

/** The signed-in reviewer's own review: a draft they can keep changing, then submitted once */
function MyReview({ applicant, criteria, own, onDone }: { applicant: Applicant; criteria: Criterion[]; own: Review | null; onDone: (m: string) => void }) {
  const [scores, setScores] = useState<Record<string, number>>(() => Object.fromEntries((own?.scores ?? []).map((s) => [s.criterion_id, s.score])))
  const [comment, setComment] = useState(own?.comment ?? '')
  const [confirm, setConfirm] = useState<Recommendation | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (own?.submitted_at) {
    const byCriterion = new Map(own.scores.map((s) => [s.criterion_id, s.score]))
    const mean = reviewMean(own)
    return (
      <div className="flex flex-col gap-3.5">
        <h3 className="text-xl">Your review</h3>
        {criteria.map((c) => (
          <ScoreRow key={c.id} label={c.label} value={byCriterion.get(c.id) ?? null} />
        ))}
        {own.comment ? <p className="text-[15px] leading-normal text-[#2B3B66]">“{own.comment}”</p> : null}
        <p className="text-[15px] text-muted">
          You recommended <strong className="text-navy">{RECOMMENDATIONS[own.recommendation ?? 'hold'].toLowerCase()}</strong>
          {mean !== null ? ` (average ${mean.toFixed(1)})` : ''} on {dayMonthYear(own.submitted_at)}. A submitted review can’t be changed.
        </p>
      </div>
    )
  }

  const missing = criteria.filter((c) => !scores[c.id])

  async function save(rec: Recommendation | null, submit: boolean) {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('save_review', {
      p_applicant: applicant.id,
      p_scores: scores,
      p_comment: comment,
      p_recommendation: rec ?? own?.recommendation ?? null,
      p_submit: submit,
    })
    setBusy(false)
    if (error) {
      setError(friendlyError(error))
      setConfirm(null)
      return
    }
    setConfirm(null)
    onDone(submit ? `Your review of ${applicant.code} is in. Thank you.` : `Saved your draft review of ${applicant.code}.`)
  }

  return (
    <div className="flex flex-col gap-3.5">
      {criteria.length ? (
        criteria.map((c) => <ScoreRow key={c.id} label={c.label} value={scores[c.id] ?? null} onChange={(n) => setScores((s) => ({ ...s, [c.id]: n }))} />)
      ) : (
        <p className="text-[15px] text-muted">No scoring criteria have been set for this intake yet.</p>
      )}
      <Field label="Comment for the panel">
        {(id) => <textarea id={id} rows={3} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={4000} className={textareaClass} />}
      </Field>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div className="flex flex-wrap items-center gap-2.5">
        {RECOMMEND_BUTTONS.map((b, i) => (
          <Button
            key={b.rec}
            variant={i === 0 ? 'primary' : 'secondary'}
            disabled={busy}
            onClick={() => {
              if (missing.length) setError(`Score every criterion first: ${missing.map((c) => c.label).join(', ')}.`)
              else setConfirm(b.rec)
            }}
          >
            {b.label}
          </Button>
        ))}
        <LinkButton onClick={() => void save(null, false)}>{busy ? 'Saving…' : 'Save draft'}</LinkButton>
      </div>
      <p className="text-[13px] text-muted">Only Recruitment and the Curator see your scores. Other reviewers don’t.</p>

      <Modal title="Submit your review?" open={confirm !== null} onClose={() => setConfirm(null)}>
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          You’re recommending <strong>{confirm ? RECOMMENDATIONS[confirm].toLowerCase() : ''}</strong> for {applicant.code}. Once submitted,
          your scores and comment can’t be changed.
        </p>
        <div className="flex flex-wrap gap-2.5">
          <Button disabled={busy} onClick={() => void save(confirm, true)}>
            {busy ? 'Submitting…' : 'Submit review'}
          </Button>
          <Button variant="secondary" onClick={() => setConfirm(null)}>
            Keep editing
          </Button>
        </div>
      </Modal>
    </div>
  )
}

/** Recruitment and the Curator: every review, who is assigned, and the next step */
function PanelAndDecision({
  me,
  intake,
  applicant: a,
  assignments,
  reviews,
  pool,
  identity,
  canReveal,
  onReveal,
  onDone,
  onTrashed,
}: {
  me: Me
  intake: Intake
  applicant: Applicant
  assignments: Assignment[]
  reviews: Review[]
  pool: PoolMember[]
  identity: Identity | null
  canReveal: boolean
  onReveal: () => void
  onDone: (m: string) => void
  onTrashed: (m: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState('')
  const [admitOpen, setAdmitOpen] = useState(false)
  const [trashOpen, setTrashOpen] = useState(false)
  const photos = usePhotoUrls(assignments.map((x) => x.reviewer?.photo_path))
  const avg = averageScore(reviews)
  const assignedIds = new Set(assignments.map((x) => x.reviewer_id))
  const free = pool.filter((p) => !assignedIds.has(p.profile_id) && p.profile)
  const open = a.stage !== 'not_eligible' && a.stage !== 'joined'
  // Reviews by people no longer assigned still count
  const formerReviews = reviews.filter((r) => !assignedIds.has(r.reviewer_id) && r.submitted_at)
  const who = identity?.full_name ?? a.code

  async function run(fn: () => PromiseLike<{ error: unknown; count?: number | null }>, message: string) {
    setBusy(true)
    setError(null)
    const { error, count } = await fn()
    setBusy(false)
    if (error) return setError(friendlyError(error))
    if (count === 0) return setError("You don't have permission to do that.")
    onDone(message)
  }

  const moveTo = (stage: Stage) =>
    run(
      () => supabase.from('applicants').update({ stage }, { count: 'exact' }).eq('id', a.id),
      `${a.code} moved to ${STAGES[stage].label.toLowerCase()}.${stage === 'interview' ? ' Their reviewers can now see the name and CV.' : ''}`,
    )

  const pressMove = (m: Move) => (m.to === 'admit' ? setAdmitOpen(true) : void moveTo(m.to))

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xl">Panel</h3>
        <span className="text-[15px] text-muted">
          Average score <strong className="text-navy">{avg === null ? '—' : avg.toFixed(1)}</strong> · {reviews.filter((r) => r.submitted_at).length} of{' '}
          {intake.reviewers_per_applicant} reviews in
        </span>
      </div>

      {assignments.length || formerReviews.length ? (
        <ul className="flex flex-col">
          {assignments.map((x) => {
            const r = reviews.find((rv) => rv.reviewer_id === x.reviewer_id)
            const name = x.reviewer?.full_name ?? 'A reviewer'
            return (
              <li key={x.reviewer_id} className="flex flex-col gap-1 border-t border-[#E1E7EF] py-2.5 text-[15px]">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Avatar name={name} url={x.reviewer?.photo_path ? photos[x.reviewer.photo_path] : null} size={28} />
                  <span className="font-semibold">{x.reviewer_id === me.profileId ? `${name} (you)` : name}</span>
                  <span className="ml-auto flex items-center gap-2">
                    {r?.submitted_at ? (
                      <>
                        <strong>{reviewMean(r)?.toFixed(1) ?? '—'}</strong>
                        <Pill tone={r.recommendation === 'interview' ? 'green' : r.recommendation === 'decline' ? 'magenta' : 'amber'}>
                          {RECOMMENDATIONS[r.recommendation ?? 'hold']}
                        </Pill>
                      </>
                    ) : (
                      <span className="text-muted">{r ? 'Draft' : 'Not started'}</span>
                    )}
                    {!r?.submitted_at ? (
                      <LinkButton
                        danger
                        label={`Remove ${name} from ${a.code}`}
                        onClick={() =>
                          void run(
                            () => supabase.from('applicant_assignments').delete({ count: 'exact' }).eq('applicant_id', a.id).eq('reviewer_id', x.reviewer_id),
                            `${name} no longer reviews ${a.code}.`,
                          )
                        }
                      >
                        Remove
                      </LinkButton>
                    ) : null}
                  </span>
                </div>
                {r?.submitted_at && r.comment ? <p className="text-sm leading-normal text-[#3C4C75]">“{r.comment}”</p> : null}
              </li>
            )
          })}
          {formerReviews.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2.5 border-t border-[#E1E7EF] py-2.5 text-[15px] text-muted">
              Earlier reviewer
              <span className="ml-auto">
                <strong className="text-navy">{reviewMean(r)?.toFixed(1) ?? '—'}</strong> · {RECOMMENDATIONS[r.recommendation ?? 'hold']}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-[#E1E7EF] pt-2.5 text-[15px] text-muted">{open ? 'No reviewers assigned yet.' : 'No reviewers.'}</p>
      )}

      {open ? (
        free.length ? (
          <div className="flex flex-wrap items-end gap-2.5">
            <label className="flex min-w-[200px] flex-1 flex-col gap-1.5">
              <span className="text-sm font-semibold">Add a reviewer</span>
              <select value={adding} onChange={(e) => setAdding(e.target.value)} className={selectClass}>
                <option value="">Choose from the intake’s reviewers</option>
                {free.map((p) => (
                  <option key={p.profile_id} value={p.profile_id}>
                    {p.profile!.full_name}
                  </option>
                ))}
              </select>
            </label>
            <Button
              variant="secondary"
              disabled={!adding || busy}
              onClick={() => {
                const name = free.find((p) => p.profile_id === adding)?.profile?.full_name ?? 'The reviewer'
                setAdding('')
                void run(() => supabase.from('applicant_assignments').insert({ applicant_id: a.id, reviewer_id: adding }), `${name} now reviews ${a.code}.`)
              }}
            >
              Add
            </Button>
          </div>
        ) : !pool.length ? (
          <p className="text-sm text-muted">Pick the intake’s reviewers first, with “Assign reviewers”.</p>
        ) : null
      ) : null}

      <h3 className="mt-1 text-xl">Decision</h3>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {a.stage === 'joined' ? (
        <p className="text-[15px] text-[#3C4C75]">
          Joined. Their profile is in <Link to="/members">Members</Link> and the onboarding checklist has started.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2.5">
          {movesFrom(a.stage).map((m) => (
            <Button key={m.label} variant={m.primary ? 'primary' : 'secondary'} disabled={busy} onClick={() => pressMove(m)}>
              {m.label}
            </Button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {canReveal ? (
          <LinkButton onClick={onReveal} label={`Show ${a.code}'s name and contact details`}>
            Show name and contact details
          </LinkButton>
        ) : null}
        {canMarkIneligible(a.stage) ? <LinkButton onClick={() => void moveTo('not_eligible')}>Mark not eligible</LinkButton> : null}
        {a.stage !== 'joined' ? (
          <LinkButton danger onClick={() => setTrashOpen(true)} label={`Delete ${a.code}'s application`}>
            Delete application
          </LinkButton>
        ) : null}
      </div>
      {canReveal ? (
        <p className="text-[13px] text-muted">If you’re also reviewing this applicant, keep the name hidden until you’ve sent your scores.</p>
      ) : null}

      <Modal title={`Mark ${who} as joined?`} open={admitOpen} onClose={() => setAdmitOpen(false)}>
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          This creates their Shaper profile in Members, with the email address and phone number from their application, and starts the
          onboarding checklist. It can’t be undone from here.
        </p>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button
            disabled={busy}
            onClick={() =>
              void run(
                () => supabase.rpc('admit_applicant', { p_applicant: a.id }),
                `${who} joined. Their profile is in Members and the onboarding checklist has started.`,
              ).then(() => setAdmitOpen(false))
            }
          >
            {busy ? 'Saving…' : 'Mark as joined'}
          </Button>
          <Button variant="secondary" onClick={() => setAdmitOpen(false)}>
            Cancel
          </Button>
        </div>
      </Modal>
      <ConfirmTrash
        open={trashOpen}
        what={`${a.code}'s application`}
        table="applicants"
        id={a.id}
        onClose={() => setTrashOpen(false)}
        onDone={() => onTrashed(`Deleted: ${a.code}'s application is in the trash.`)}
      />
    </div>
  )
}
