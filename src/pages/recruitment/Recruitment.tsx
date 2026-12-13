import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useMe } from '../../auth/AuthProvider'
import { Button, Card, ErrorNote, Pill, ProgressBar, Spinner } from '../../components/ui'
import { type Me } from '../../lib/access'
import { dayMonthYear, todayIso } from '../../lib/dates'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import { chipClass } from '../projects/shared'
import { AssignModal, IntakeModal, PurgeModal } from './RecruitmentForms'
import ReviewPanel from './ReviewPanel'
import {
  APPLICANT_COLUMNS,
  APPLY_URL,
  ASSIGNMENT_COLUMNS,
  INTAKE_COLUMNS,
  RECOMMENDATIONS,
  REVIEW_COLUMNS,
  STAGES,
  UNSUCCESSFUL,
  averageScore,
  canEditIntake,
  funnel,
  isRecruiter,
  reviewMean,
  seesCounts,
  type Applicant,
  type Assignment,
  type Criterion,
  type Intake,
  type PoolMember,
  type Review,
  type Stage,
} from './shared'

// design/Recruitment.dc.html
// One pipeline from application to first day. Who sees what is decided by the database (recruitment policies in
// 003_modules.sql, guards in 012_recruitment.sql): Recruitment and the Curator see every applicant and move them
// along; picked reviewers see only the applicants assigned to them, blind until the interview stage, and only their
// own review; admins and super admins see the numbers; super admins can also edit the intake and its form.

export type RecruitmentData = {
  intakes: Intake[]
  intake: Intake | null
  criteria: Criterion[]
  counts: Partial<Record<Stage, number>>
  applicants: Applicant[]
  assignments: Assignment[]
  reviews: Review[]
  pool: PoolMember[]
}

async function loadRecruitment(me: Me, wanted: string | null): Promise<RecruitmentData> {
  const intakes = must(await supabase.from('recruitment_intakes').select(INTAKE_COLUMNS).order('opens_on', { ascending: false })) as unknown as Intake[]
  const today = todayIso()
  const intake =
    intakes.find((i) => i.id === wanted) ?? intakes.find((i) => i.opens_on <= today && today <= i.closes_on) ?? intakes[0] ?? null
  const empty = { intakes, intake, criteria: [], counts: {}, applicants: [], assignments: [], reviews: [], pool: [] }
  if (!intake) return empty

  const recruiter = isRecruiter(me)
  const [criteria, counts, applicants, assignments, reviews, pool] = await Promise.all([
    supabase.from('recruitment_criteria').select('id, intake_id, label, sort_order').eq('intake_id', intake.id).order('sort_order').order('created_at'),
    seesCounts(me) ? supabase.rpc('recruitment_counts', { p_intake: intake.id }) : Promise.resolve({ data: [], error: null }),
    supabase.from('applicants').select(APPLICANT_COLUMNS).eq('intake_id', intake.id).is('deleted_at', null).order('number'),
    supabase.from('applicant_assignments').select(ASSIGNMENT_COLUMNS),
    supabase.from('applicant_reviews').select(REVIEW_COLUMNS),
    recruiter
      ? supabase.from('recruitment_reviewers').select('intake_id, profile_id, profile:profiles(id, full_name, photo_path)').eq('intake_id', intake.id)
      : Promise.resolve({ data: [], error: null }),
  ])
  const list = must(applicants) as unknown as Applicant[]
  const ids = new Set(list.map((a) => a.id))
  return {
    intakes,
    intake,
    criteria: must(criteria) as Criterion[],
    counts: Object.fromEntries(((must(counts) ?? []) as { stage: Stage; applicants: number }[]).map((c) => [c.stage, Number(c.applicants)])),
    applicants: list,
    assignments: (must(assignments) as unknown as Assignment[]).filter((a) => ids.has(a.applicant_id)),
    reviews: (must(reviews) as unknown as Review[]).filter((r) => ids.has(r.applicant_id)),
    pool: (must(pool) as unknown as PoolMember[]).sort((a, b) => (a.profile?.full_name ?? '').localeCompare(b.profile?.full_name ?? '')),
  }
}

type Filter = 'all' | 'mine' | Stage

export default function Recruitment() {
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const wantedIntake = params.get('intake')
  const { data, error, loading, reload } = useAsync(() => loadRecruitment(me, wantedIntake), [me, wantedIntake])
  const [filter, setFilter] = useState<Filter>('all')
  const [dialog, setDialog] = useState<'intake' | 'new-intake' | 'assign' | 'purge' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const recruiter = isRecruiter(me)

  const view = useMemo(() => {
    const applicants = data?.applicants ?? []
    const assignments = data?.assignments ?? []
    const reviews = data?.reviews ?? []
    const mine = new Set(assignments.filter((a) => a.reviewer_id === me.profileId).map((a) => a.applicant_id))
    const count = (s: Stage) => applicants.filter((a) => a.stage === s).length
    const filters: { id: Filter; label: string; n: number }[] = [
      { id: 'all', label: 'All', n: applicants.length },
      { id: 'mine', label: 'Assigned to me', n: mine.size },
      { id: 'interview', label: 'Interview', n: count('interview') },
      { id: 'not_eligible', label: 'Not eligible', n: count('not_eligible') },
      ...(['on_hold', 'declined'] as Stage[]).filter((s) => count(s) > 0).map((s) => ({ id: s as Filter, label: STAGES[s].label, n: count(s) })),
    ]
    const rows = applicants.filter((a) => (filter === 'all' ? true : filter === 'mine' ? mine.has(a.id) : a.stage === filter))
    return { rows, filters, mine, assignments, reviews }
  }, [data, filter, me.profileId])

  const pickedId = params.get('applicant')
  const picked = data?.applicants.find((a) => a.id === pickedId) ?? null
  const pick = (id: string) => {
    const next = new URLSearchParams(params)
    next.set('applicant', id)
    setParams(next, { replace: true })
    setTimeout(() => document.getElementById('review')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
  }
  const done = (message: string) => {
    setDialog(null)
    setNotice(message)
    void reload()
  }

  const intake = data?.intake ?? null
  const perApplicant = intake?.reviewers_per_applicant ?? 2

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(APPLY_URL)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      window.prompt('Copy the application link:', APPLY_URL)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-[720px] flex-col gap-1.5">
          <span className="text-[15px] text-muted">Recruitment</span>
          <h1 className="text-[40px] leading-none sm:text-5xl">{intake?.name ?? 'Recruitment'}</h1>
          <p className="mt-1 text-[17px] leading-normal text-[#3C4C75]">
            {recruiter || !data || seesCounts(me)
              ? `One pipeline from application to first day. ${reviewersScore(perApplicant)} each applicant blind, against the same criteria.`
              : 'The applicants assigned to you. Score each one blind, against the same criteria. Names show from the interview stage.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {canEditIntake(me) && intake ? (
            <Button variant="secondary" onClick={() => setDialog('intake')}>
              Edit form
            </Button>
          ) : null}
          {canEditIntake(me) && data && !intake ? <Button onClick={() => setDialog('new-intake')}>Start an intake</Button> : null}
          {recruiter && intake ? <Button onClick={() => setDialog('assign')}>Assign reviewers</Button> : null}
        </div>
      </header>

      {data && data.intakes.length > 1 ? (
        <div role="group" aria-label="Intake" className="flex flex-wrap gap-2">
          {data.intakes.map((i) => (
            <button
              key={i.id}
              type="button"
              aria-pressed={i.id === intake?.id}
              className={chipClass(i.id === intake?.id)}
              onClick={() => {
                setFilter('all')
                setParams({ intake: i.id }, { replace: true })
              }}
            >
              {i.name}
            </button>
          ))}
          {canEditIntake(me) ? (
            <button type="button" className={chipClass(false)} onClick={() => setDialog('new-intake')}>
              + New intake
            </button>
          ) : null}
        </div>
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

      {data && !intake ? (
        <Card>
          <h2 className="text-[26px]">No intake yet</h2>
          <p className="text-[15px] text-muted">
            {canEditIntake(me)
              ? 'Start an intake to set the dates, the application form and the scoring criteria.'
              : 'Recruitment hasn’t started an intake yet.'}
          </p>
        </Card>
      ) : null}

      {data && intake ? (
        <>
          {seesCounts(me) ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {funnel(data.counts).map((c) => (
                <div key={c.label} className="flex flex-col gap-2 rounded-[18px] border border-line bg-white p-[18px]">
                  <span className="text-sm font-semibold text-muted">{c.label}</span>
                  <span className="font-heading text-[40px] leading-none">{c.value}</span>
                  <ProgressBar percent={c.percent} height={6} />
                </div>
              ))}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-3 xl:col-span-2">
              {recruiter ? (
                <div role="group" aria-label="Filter" className="flex flex-wrap gap-2">
                  {view.filters.map((f) => (
                    <button key={f.id} type="button" aria-pressed={filter === f.id} className={chipClass(filter === f.id)} onClick={() => setFilter(f.id)}>
                      {f.label} ({f.n})
                    </button>
                  ))}
                </div>
              ) : null}

              {!recruiter && seesCounts(me) && !data.applicants.length ? (
                <Card>
                  <h2 className="text-[22px]">Applicant details stay with Recruitment</h2>
                  <p className="text-[15px] leading-normal text-muted">
                    Admins see the numbers. Applications, scores and names are for Recruitment, the Curator and each applicant’s
                    assigned reviewers only.
                  </p>
                </Card>
              ) : view.rows.length ? (
                <div className="overflow-x-auto">
                  <table className="data-table min-w-[780px]">
                    <thead>
                      <tr>
                        <th scope="col" className="w-[13%]">Applicant</th>
                        <th scope="col" className="w-[27%]">Focus</th>
                        <th scope="col" className="w-[8%]">Age</th>
                        <th scope="col" className="w-[16%]">Stage</th>
                        <th scope="col" className="w-[12%]">{recruiter ? 'Avg score' : 'Your score'}</th>
                        <th scope="col" className="w-[14%]">{recruiter ? 'Reviews' : 'Your review'}</th>
                        <th scope="col" className="w-[10%]">
                          <span className="sr-only">Open</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.rows.map((a) => {
                        const reviews = view.reviews.filter((r) => r.applicant_id === a.id)
                        const own = reviews.find((r) => r.reviewer_id === me.profileId)
                        const submitted = reviews.filter((r) => r.submitted_at).length
                        const score = recruiter ? averageScore(reviews) : own?.submitted_at ? reviewMean(own) : null
                        return (
                          <tr key={a.id} className={picked?.id === a.id ? 'bg-[#F6F8FB]' : undefined}>
                            <th scope="row" className="font-bold">
                              {a.code}
                            </th>
                            <td>{a.focus_areas ?? <span className="text-muted">—</span>}</td>
                            <td>{a.age ?? '—'}</td>
                            <td>
                              <Pill tone={STAGES[a.stage].tone}>{STAGES[a.stage].label}</Pill>
                            </td>
                            <td>
                              <strong>{score === null ? '—' : score.toFixed(1)}</strong>
                            </td>
                            <td className="text-muted">
                              {recruiter
                                ? a.stage === 'not_eligible'
                                  ? '—'
                                  : `${submitted} of ${perApplicant}`
                                : own?.submitted_at
                                  ? `Sent: ${RECOMMENDATIONS[own.recommendation ?? 'hold']}`
                                  : own
                                    ? 'Draft'
                                    : 'To do'}
                            </td>
                            <td>
                              <button
                                type="button"
                                onClick={() => pick(a.id)}
                                aria-label={`Review ${a.code}`}
                                className="cursor-pointer font-semibold text-blue hover:text-navy hover:underline"
                              >
                                Review
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Card>
                  <p className="text-[15px] text-muted">
                    {filter === 'mine' || !recruiter
                      ? 'No applicants are assigned to you yet.'
                      : filter === 'all'
                        ? 'No applications yet.'
                        : `No applicants at the ${STAGES[filter as Stage].label.toLowerCase()} stage.`}
                  </p>
                </Card>
              )}
            </div>

            <Card className="h-fit">
              <h2 className="text-[26px]">Intake settings</h2>
              <dl className="flex flex-col gap-3 text-[15px]">
                <Setting label="Applications open">{dayMonthYear(intake.opens_on)}</Setting>
                <Setting label="Applications close">{dayMonthYear(intake.closes_on)}</Setting>
                <Setting label="Interviews">{intake.interviews_label || 'To be set'}</Setting>
                <Setting label="Reviewers per applicant">{intake.reviewers_per_applicant}</Setting>
                <Setting label="Age check">Auto, from date of birth</Setting>
              </dl>
              <div className="rounded-[14px] bg-page p-3.5 text-sm leading-normal text-[#2B3B66]">
                When an applicant joins, their profile is created in Members and the onboarding checklist starts automatically.
              </div>
              <Button variant="secondary" onClick={copyLink} title={APPLY_URL}>
                {copied ? 'Link copied' : 'Copy application link'}
              </Button>
              {recruiter && todayIso() > intake.closes_on ? (
                <div className="flex flex-col gap-2 border-t border-[#E1E7EF] pt-3.5">
                  <p className="text-sm leading-normal text-[#3C4C75]">
                    Applications have closed. The form promises applicants that unsuccessful applications are deleted after the intake
                    closes.
                  </p>
                  <Button variant="secondary" onClick={() => setDialog('purge')}>
                    Delete unsuccessful applications
                  </Button>
                </div>
              ) : null}
            </Card>
          </div>

          {picked ? (
            <ReviewPanel
              key={picked.id}
              me={me}
              intake={intake}
              applicant={picked}
              criteria={data.criteria}
              assignments={view.assignments.filter((a) => a.applicant_id === picked.id)}
              reviews={view.reviews.filter((r) => r.applicant_id === picked.id)}
              pool={data.pool}
              onDone={(m) => done(m)}
              onTrashed={(m) => {
                const next = new URLSearchParams(params)
                next.delete('applicant')
                setParams(next, { replace: true })
                done(m)
              }}
            />
          ) : null}
        </>
      ) : null}

      {dialog === 'intake' && data && intake ? (
        <IntakeModal intake={intake} criteria={data.criteria} recruiter={recruiter} onClose={() => setDialog(null)} onSaved={(m) => done(m)} />
      ) : null}
      {dialog === 'new-intake' && data ? (
        <IntakeModal
          intake={null}
          criteria={data.criteria}
          recruiter={recruiter}
          onClose={() => setDialog(null)}
          onSaved={(m, id) => {
            if (id) setParams({ intake: id }, { replace: true })
            done(m)
          }}
        />
      ) : null}
      {dialog === 'purge' && data && intake ? (
        <PurgeModal
          intake={intake}
          unsuccessful={data.applicants.filter((a) => UNSUCCESSFUL.includes(a.stage) && !a.profile_id).length}
          undecided={data.applicants.filter((a) => ['applied', 'reviewed', 'on_hold'].includes(a.stage)).length}
          onClose={() => setDialog(null)}
          onDone={(m) => {
            const next = new URLSearchParams(params)
            next.delete('applicant')
            setParams(next, { replace: true })
            done(m)
          }}
        />
      ) : null}
      {dialog === 'assign' && data && intake ? (
        <AssignModal
          intake={intake}
          applicants={data.applicants}
          assignments={data.assignments}
          reviews={data.reviews}
          pool={data.pool}
          onClose={() => setDialog(null)}
          onChanged={() => void reload()}
          onDone={(m) => done(m)}
        />
      ) : null}
    </div>
  )
}

function Setting({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-bold">{children}</dd>
    </div>
  )
}

const reviewersScore = (n: number) =>
  n === 1 ? 'One reviewer scores' : `${['Two', 'Three', 'Four', 'Five'][n - 2] ?? n} reviewers score`
