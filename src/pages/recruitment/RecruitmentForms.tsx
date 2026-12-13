import { useMemo, useState } from 'react'
import { Button, ErrorNote, Field, Modal, friendlyError, inputClass } from '../../components/ui'
import { todayIso } from '../../lib/dates'
import { supabase } from '../../lib/supabase'
import { useAsync } from '../../lib/useAsync'
import { LinkButton, loadPeople, selectClass } from '../projects/shared'
import { purgeUnsuccessful, questionKey, type Applicant, type Assignment, type Criterion, type Intake, type PoolMember, type Question, type Review } from './shared'

// "Edit form" and "Assign reviewers" on design/Recruitment.dc.html, and deleting unsuccessful applications

const DEFAULT_QUESTIONS: Question[] = [
  { key: 'why_join', label: 'Why do you want to join the Abuja Hub?' },
  { key: 'project_led', label: 'A project you led and what changed' },
]
const DEFAULT_CRITERIA = ['Leadership shown so far', 'Community impact', 'Commitment: time for hub work', 'Fit with hub focus areas']

type CriterionDraft = { id: string | null; label: string }

/** The intake's dates and rules, the application form's questions and the scoring criteria */
export function IntakeModal({
  intake,
  criteria,
  recruiter,
  onClose,
  onSaved,
}: {
  intake: Intake | null
  criteria: Criterion[]
  recruiter: boolean
  onClose: () => void
  onSaved: (message: string, id?: string) => void
}) {
  const [name, setName] = useState(() => intake?.name ?? `${Number(todayIso().slice(0, 4)) + 1} intake`)
  const [opens, setOpens] = useState(intake?.opens_on ?? '')
  const [closes, setCloses] = useState(intake?.closes_on ?? '')
  const [interviews, setInterviews] = useState(intake?.interviews_label ?? '')
  const [perApplicant, setPerApplicant] = useState(intake?.reviewers_per_applicant ?? 2)
  const [maxAge, setMaxAge] = useState(String(intake?.max_age ?? 30))
  const [abuja, setAbuja] = useState(intake?.must_live_in_abuja ?? true)
  const [questions, setQuestions] = useState<Question[]>(intake?.form_questions?.length ? intake.form_questions : DEFAULT_QUESTIONS)
  const [crit, setCrit] = useState<CriterionDraft[]>(
    intake ? criteria.map((c) => ({ id: c.id, label: c.label })) : DEFAULT_CRITERIA.map((label) => ({ id: null, label })),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setError(null)
    const age = Number(maxAge)
    const qs = questions.map((q) => ({ ...q, label: q.label.trim() })).filter((q) => q.label)
    const cs = crit.map((c) => ({ ...c, label: c.label.trim() })).filter((c) => c.label)
    if (!name.trim()) return setError('Give the intake a name, for example “2027 intake”.')
    if (!opens || !closes) return setError('Set the dates applications open and close.')
    if (closes < opens) return setError('Applications must close on or after the day they open.')
    if (!Number.isInteger(age) || age < 18 || age > 40) return setError('The age limit should be a whole number between 18 and 40.')
    if (!qs.length) return setError('The form needs at least one question.')
    if (!cs.length) return setError('Add at least one scoring criterion.')

    setBusy(true)
    const row = {
      name: name.trim(),
      opens_on: opens,
      closes_on: closes,
      interviews_label: interviews.trim() || null,
      reviewers_per_applicant: perApplicant,
      max_age: age,
      must_live_in_abuja: abuja,
      form_questions: qs,
    }
    try {
      let id = intake?.id
      if (id) {
        const { error, count } = await supabase.from('recruitment_intakes').update(row, { count: 'exact' }).eq('id', id)
        if (error) throw error
        if (count === 0) throw new Error("You don't have permission to do that.")
      } else {
        const { data, error } = await supabase.from('recruitment_intakes').insert(row).select('id').single()
        if (error) throw error
        id = data.id as string
      }
      // Criteria: remove, rename, add (the database refuses to remove one that already has scores)
      const keep = new Set(cs.map((c) => c.id).filter(Boolean))
      for (const c of intake ? criteria : []) {
        if (!keep.has(c.id)) {
          const { error } = await supabase.from('recruitment_criteria').delete().eq('id', c.id)
          if (error) throw error
        }
      }
      for (const [i, c] of cs.entries()) {
        const before = criteria.find((x) => x.id === c.id)
        if (c.id && before && (before.label !== c.label || before.sort_order !== i + 1)) {
          const { error } = await supabase.from('recruitment_criteria').update({ label: c.label, sort_order: i + 1 }).eq('id', c.id)
          if (error) throw error
        } else if (!c.id) {
          const { error } = await supabase.from('recruitment_criteria').insert({ intake_id: id, label: c.label, sort_order: i + 1 })
          if (error) throw error
        }
      }
      onSaved(intake ? `Saved the ${row.name} settings and form.` : `Started the ${row.name}.`, id)
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={intake ? 'Edit form and settings' : 'Start an intake'} open onClose={onClose}>
      <Field label="Name">{(id) => <input id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={inputClass} />}</Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Applications open">{(id) => <input id={id} type="date" value={opens} onChange={(e) => setOpens(e.target.value)} className={inputClass} />}</Field>
        <Field label="Applications close">{(id) => <input id={id} type="date" value={closes} onChange={(e) => setCloses(e.target.value)} className={inputClass} />}</Field>
        <Field label="Interviews" hint="For example “Feb 2027”">
          {(id) => <input id={id} value={interviews} onChange={(e) => setInterviews(e.target.value)} maxLength={60} className={inputClass} />}
        </Field>
        <Field label="Reviewers per applicant">
          {(id) => (
            <select id={id} value={perApplicant} onChange={(e) => setPerApplicant(Number(e.target.value))} className={selectClass}>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Applicants must be under" hint="Age on the closing date, worked out from the date of birth">
          {(id) => <input id={id} type="number" min={18} max={40} value={maxAge} onChange={(e) => setMaxAge(e.target.value)} className={inputClass} />}
        </Field>
        <label className="flex items-center gap-2.5 self-center pt-6 text-[15px] font-semibold">
          <input type="checkbox" checked={abuja} onChange={(e) => setAbuja(e.target.checked)} className="size-5 accent-[#155597]" />
          Must live in Abuja
        </label>
      </div>
      {intake ? (
        <p className="text-[13px] text-muted">Changing the age limit or the Abuja rule applies to new applications. Earlier ones keep their result.</p>
      ) : null}

      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-2 text-[15px] font-semibold">Application questions</legend>
        {questions.map((q, i) => (
          <div key={q.key} className="flex items-center gap-2">
            <input
              aria-label={`Question ${i + 1}`}
              value={q.label}
              maxLength={200}
              onChange={(e) => setQuestions((list) => list.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
              className={inputClass}
            />
            <LinkButton danger label={`Remove question ${i + 1}`} onClick={() => setQuestions((list) => list.filter((_, j) => j !== i))}>
              Remove
            </LinkButton>
          </div>
        ))}
        <div>
          <LinkButton onClick={() => setQuestions((list) => [...list, { key: questionKey('question', list.map((x) => x.key)), label: '' }])}>
            + Add a question
          </LinkButton>
        </div>
        {intake ? <p className="text-[13px] text-muted">Answers to a removed question stay on the applications already sent.</p> : null}
      </fieldset>

      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-2 text-[15px] font-semibold">Scoring criteria (1 to 5 each)</legend>
        {crit.map((c, i) => (
          <div key={c.id ?? `new-${i}`} className="flex items-center gap-2">
            <input
              aria-label={`Criterion ${i + 1}`}
              value={c.label}
              maxLength={120}
              onChange={(e) => setCrit((list) => list.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
              className={inputClass}
            />
            <LinkButton danger label={`Remove criterion ${i + 1}`} onClick={() => setCrit((list) => list.filter((_, j) => j !== i))}>
              Remove
            </LinkButton>
          </div>
        ))}
        <div>
          <LinkButton onClick={() => setCrit((list) => [...list, { id: null, label: '' }])}>+ Add a criterion</LinkButton>
        </div>
        {intake ? <p className="text-[13px] text-muted">A criterion reviewers have already scored can be renamed, not removed.</p> : null}
      </fieldset>

      {!recruiter && !intake ? <p className="text-[13px] text-muted">Recruitment picks the reviewers once the intake is started.</p> : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={() => void save()} disabled={busy}>
          {busy ? 'Saving…' : intake ? 'Save' : 'Start the intake'}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Modal>
  )
}

/** The intake's reviewers, and sharing out the applicants who still need reviewers */
export function AssignModal({
  intake,
  applicants,
  assignments,
  reviews,
  pool,
  onClose,
  onChanged,
  onDone,
}: {
  intake: Intake
  applicants: Applicant[]
  assignments: Assignment[]
  reviews: Review[]
  pool: PoolMember[]
  onClose: () => void
  onChanged: () => void
  onDone: (message: string) => void
}) {
  const { data: people } = useAsync(loadPeople, [])
  const [adding, setAdding] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const per = intake.reviewers_per_applicant

  const load = useMemo(() => {
    const m = new Map<string, { assigned: number; done: number }>()
    for (const p of pool) m.set(p.profile_id, { assigned: 0, done: 0 })
    for (const x of assignments) {
      const e = m.get(x.reviewer_id)
      if (!e) continue
      e.assigned++
      if (reviews.some((r) => r.applicant_id === x.applicant_id && r.reviewer_id === x.reviewer_id && r.submitted_at)) e.done++
    }
    return m
  }, [pool, assignments, reviews])

  // Applicants waiting for reviews, with fewer reviewers than the intake asks for
  const needing = applicants.filter((a) => a.stage === 'applied' && assignments.filter((x) => x.applicant_id === a.id).length < per)
  const inPool = new Set(pool.map((p) => p.profile_id))
  const candidates = (people ?? []).filter((p) => !inPool.has(p.id))

  async function act(fn: () => PromiseLike<{ error: unknown }>) {
    setBusy(true)
    setError(null)
    const { error } = await fn()
    setBusy(false)
    if (error) setError(friendlyError(error))
    else onChanged()
    return !error
  }

  async function shareOut() {
    const counts = new Map([...load].map(([id, v]) => [id, v.assigned]))
    const names = new Map(pool.map((p) => [p.profile_id, p.profile?.full_name ?? '']))
    const rows: { applicant_id: string; reviewer_id: string }[] = []
    for (const a of needing) {
      const taken = new Set(assignments.filter((x) => x.applicant_id === a.id).map((x) => x.reviewer_id))
      while (taken.size < per) {
        const next = [...counts.keys()]
          .filter((id) => !taken.has(id))
          .sort((x, y) => counts.get(x)! - counts.get(y)! || names.get(x)!.localeCompare(names.get(y)!))[0]
        if (!next) break
        taken.add(next)
        counts.set(next, counts.get(next)! + 1)
        rows.push({ applicant_id: a.id, reviewer_id: next })
      }
    }
    if (!rows.length) return setError('There’s nobody left to assign: add more reviewers first.')
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('applicant_assignments').insert(rows)
    setBusy(false)
    if (error) return setError(friendlyError(error))
    const short = pool.length < per ? ` With ${pool.length} reviewer${pool.length === 1 ? '' : 's'}, some applicants have fewer than ${per}.` : ''
    onDone(`Shared out ${rows.length} review${rows.length === 1 ? '' : 's'} across ${new Set(rows.map((r) => r.applicant_id)).size} applicants.${short}`)
  }

  return (
    <Modal title="Assign reviewers" open onClose={onClose}>
      <p className="text-[15px] leading-normal text-[#3C4C75]">
        Pick the Shapers who review this intake. Each applicant gets {per} of them, and each reviewer sees only the applicants assigned to
        them, without names, until the interview stage.
      </p>

      <div className="flex flex-col">
        <h3 className="mb-1 text-lg">Reviewers for the {intake.name}</h3>
        {pool.length ? (
          <ul className="flex flex-col">
            {pool.map((p) => {
              const l = load.get(p.profile_id) ?? { assigned: 0, done: 0 }
              return (
                <li key={p.profile_id} className="flex flex-wrap items-center gap-2 border-t border-[#E1E7EF] py-2 text-[15px]">
                  <span className="font-semibold">{p.profile?.full_name ?? 'A Shaper'}</span>
                  <span className="text-sm text-muted">
                    {l.assigned ? `${l.done} of ${l.assigned} reviewed` : 'No applicants yet'}
                  </span>
                  <span className="ml-auto">
                    {l.assigned ? (
                      <span className="text-[13px] text-muted">Remove them from their applicants first</span>
                    ) : (
                      <LinkButton
                        danger
                        label={`Remove ${p.profile?.full_name ?? 'this reviewer'}`}
                        onClick={() =>
                          void act(() => supabase.from('recruitment_reviewers').delete().eq('intake_id', intake.id).eq('profile_id', p.profile_id))
                        }
                      >
                        Remove
                      </LinkButton>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="border-t border-[#E1E7EF] pt-2 text-[15px] text-muted">No reviewers picked yet.</p>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-2.5">
        <label className="flex min-w-[200px] flex-1 flex-col gap-1.5">
          <span className="text-sm font-semibold">Add a reviewer</span>
          <select value={adding} onChange={(e) => setAdding(e.target.value)} className={selectClass}>
            <option value="">Choose a current Shaper</option>
            {candidates.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant="secondary"
          disabled={!adding || busy}
          onClick={() => {
            const id = adding
            setAdding('')
            void act(() => supabase.from('recruitment_reviewers').insert({ intake_id: intake.id, profile_id: id }))
          }}
        >
          Add
        </Button>
      </div>

      <div className="flex flex-col gap-2 rounded-[14px] bg-page p-3.5">
        <p className="text-[15px] text-[#2B3B66]">
          {needing.length
            ? `${needing.length} new applicant${needing.length === 1 ? '' : 's'} still need${needing.length === 1 ? 's' : ''} reviewers.`
            : 'Every new applicant has their reviewers.'}{' '}
          Sharing out gives the work to whoever has the fewest applicants.
        </p>
        <div>
          <Button onClick={() => void shareOut()} disabled={busy || !needing.length || !pool.length}>
            Share out evenly
          </Button>
        </div>
      </div>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div>
        <Button variant="secondary" onClick={onClose}>
          Done
        </Button>
      </div>
    </Modal>
  )
}

/** After applications close: delete the declined and not-eligible applications for good (014_apply.sql) */
export function PurgeModal({
  intake,
  unsuccessful,
  undecided,
  onClose,
  onDone,
}: {
  intake: Intake
  unsuccessful: number
  undecided: number
  onClose: () => void
  onDone: (message: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function go() {
    setBusy(true)
    setError(null)
    try {
      const n = await purgeUnsuccessful(intake.id)
      onDone(n ? `Deleted ${n} unsuccessful application${n === 1 ? '' : 's'} for good, with their CVs.` : 'There were no unsuccessful applications to delete.')
    } catch (e) {
      setError(friendlyError(e))
      setBusy(false)
    }
  }

  return (
    <Modal title="Delete unsuccessful applications?" open onClose={onClose}>
      <p className="text-[15px] leading-normal text-[#3C4C75]">
        This deletes for good the {unsuccessful || 'no'} declined and not-eligible application{unsuccessful === 1 ? '' : 's'} in the {intake.name}
        , including any in the trash: names, contact details, answers, CVs, reviews and scores. It can’t be undone. Applicants in
        interview, offer or joined are kept.
      </p>
      {undecided ? (
        <p className="text-[15px] leading-normal text-[#8A5A00]">
          {undecided} applicant{undecided === 1 ? ' is' : 's are'} still waiting for a decision (applied, reviewed or on hold). Decline
          them first if they’re unsuccessful, then run this again.
        </p>
      ) : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={() => void go()} disabled={busy}>
          {busy ? 'Deleting…' : 'Delete for good'}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Modal>
  )
}
