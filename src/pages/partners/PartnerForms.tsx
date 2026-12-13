import { useState, type FormEvent, type ReactNode } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { Button, ErrorNote, Field, Modal, Spinner, friendlyError, inputClass, textareaClass } from '../../components/ui'
import { todayIso } from '../../lib/dates'
import { FOCUS_AREAS } from '../../lib/projects'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import { loadPeople, selectClass } from '../projects/shared'
import { INTERACTION_KINDS, STAGES, canEditPartner, type InteractionKind, type Partner, type PartnerStage } from './shared'

// The Add / Edit partner form, "Log contact", "Set follow-up" and the owner's "Change stage" (design/Partners.dc.html).

/** Runs a write and turns "0 rows changed" (RLS said no) into an error */
async function write(run: () => PromiseLike<{ error: unknown; count?: number | null }>) {
  const { error, count } = await run()
  if (error) throw error
  if (count === 0) throw new Error("You don't have permission to do that.")
}

function FormButtons({ busy, label, busyLabel, onCancel }: { busy: boolean; label: string; busyLabel: string; onCancel: () => void }) {
  return (
    <div className="flex flex-wrap gap-2.5">
      <Button type="submit" disabled={busy}>
        {busy ? busyLabel : label}
      </Button>
      <Button variant="secondary" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  )
}

function Row({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
}

async function loadChoices(currentAgreement: string | null) {
  const [people, projects, folder] = await Promise.all([
    loadPeople(),
    supabase.from('projects').select('id, title').is('deleted_at', null).order('title'),
    supabase.from('knowledge_folders').select('id').eq('slug', 'partner-agreements').maybeSingle(),
  ])
  const folderId = (folder.data as { id: string } | null)?.id
  let query = supabase.from('knowledge_files').select('id, title').is('deleted_at', null).eq('status', 'approved').order('title')
  // Files in "Partner agreements", plus the one already linked if it lives in another folder
  if (folderId) query = currentAgreement ? query.or(`folder_id.eq.${folderId},id.eq.${currentAgreement}`) : query.eq('folder_id', folderId)
  const files = must(await query) as { id: string; title: string }[]
  return { people, projects: must(projects) as { id: string; title: string }[], files }
}

/** Add a partner (partner = null) or edit one. Only for people with add / update rights on partners. */
export function PartnerModal({ partner, onClose, onSaved }: { partner: Partner | null; onClose: () => void; onSaved: (id: string, message: string) => void }) {
  const me = useMe()
  const choices = useAsync(() => loadChoices(partner?.agreement_file_id ?? null), [partner?.agreement_file_id])
  const [form, setForm] = useState({
    name: partner?.name ?? '',
    kind: partner?.kind ?? 'partner',
    stage: partner?.stage ?? ('prospect' as PartnerStage),
    focus_area: partner?.focus_area ?? '',
    project_id: partner?.project_id ?? '',
    linked_to_label: partner?.linked_to_label ?? '',
    owner_id: partner?.owner_id ?? '',
    main_contact_name: partner?.main_contact_name ?? '',
    main_contact_title: partner?.main_contact_title ?? '',
    main_contact_email: partner?.main_contact_email ?? '',
    main_contact_phone: partner?.main_contact_phone ?? '',
    agreement_file_id: partner?.agreement_file_id ?? '',
    agreement_label: partner?.agreement_label ?? '',
    next_step: partner?.next_step ?? '',
    next_step_due: partner?.next_step_due ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) return
    setBusy(true)
    setError(null)
    const text = (v: string) => v.trim() || null
    const row = {
      name: form.name.trim(),
      kind: form.kind,
      stage: form.stage,
      focus_area: form.focus_area || null,
      project_id: form.project_id || null,
      linked_to_label: form.project_id ? null : text(form.linked_to_label),
      owner_id: form.owner_id || null,
      main_contact_name: text(form.main_contact_name),
      main_contact_title: text(form.main_contact_title),
      main_contact_email: text(form.main_contact_email),
      main_contact_phone: text(form.main_contact_phone),
      agreement_file_id: form.agreement_file_id || null,
      agreement_label: text(form.agreement_label),
      next_step: text(form.next_step),
      next_step_due: form.next_step_due || null,
    }
    try {
      if (partner) {
        await write(() => supabase.from('partners').update(row, { count: 'exact' }).eq('id', partner.id))
        onSaved(partner.id, `Saved: ${row.name}.`)
      } else {
        const { data, error } = await supabase.from('partners').insert(row).select('id').single()
        if (error) throw error
        onSaved((data as { id: string }).id, `Added: ${row.name}.`)
      }
    } catch (e) {
      setError(friendlyError(e))
      setBusy(false)
    }
  }

  if (!canEditPartner(me)) return null

  return (
    <Modal title={partner ? `Edit ${partner.name}` : 'Add partner'} open onClose={onClose}>
      {choices.error ? <ErrorNote>{choices.error}</ErrorNote> : null}
      {!choices.data ? (
        <Spinner />
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Partner or sponsor name">
            {(id) => <input id={id} required maxLength={200} value={form.name} onChange={set('name')} className={inputClass} />}
          </Field>
          <Row>
            <Field label="Stage">
              {(id) => (
                <select id={id} value={form.stage} onChange={set('stage')} className={selectClass}>
                  {STAGES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Kind">
              {(id) => (
                <select id={id} value={form.kind} onChange={set('kind')} className={selectClass}>
                  <option value="partner">Partner</option>
                  <option value="sponsor">Sponsor</option>
                </select>
              )}
            </Field>
          </Row>
          <Field label="Relationship owner" hint="One owner per partner. Follow-ups that are due show on their home page.">
            {(id) => (
              <select id={id} value={form.owner_id} onChange={set('owner_id')} className={selectClass}>
                <option value="">No owner yet</option>
                {choices.data!.people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Row>
            <Field label="Linked project">
              {(id) => (
                <select id={id} value={form.project_id} onChange={set('project_id')} className={selectClass}>
                  <option value="">Not a project</option>
                  {choices.data!.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Focus area">
              {(id) => (
                <select id={id} value={form.focus_area} onChange={set('focus_area')} className={selectClass}>
                  <option value="">None</option>
                  {FOCUS_AREAS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </Row>
          {form.project_id ? null : (
            <Field label="Linked to" hint="When it isn’t a project, for example a series or an event">
              {(id) => <input id={id} maxLength={120} value={form.linked_to_label} onChange={set('linked_to_label')} className={inputClass} />}
            </Field>
          )}
          <Row>
            <Field label="Main contact">
              {(id) => <input id={id} maxLength={120} value={form.main_contact_name} onChange={set('main_contact_name')} className={inputClass} />}
            </Field>
            <Field label="Their title">
              {(id) => <input id={id} maxLength={120} value={form.main_contact_title} onChange={set('main_contact_title')} className={inputClass} />}
            </Field>
          </Row>
          <Row>
            <Field label="Contact email">
              {(id) => <input id={id} type="email" maxLength={200} value={form.main_contact_email} onChange={set('main_contact_email')} className={inputClass} />}
            </Field>
            <Field label="Contact phone">
              {(id) => <input id={id} type="tel" maxLength={40} value={form.main_contact_phone} onChange={set('main_contact_phone')} className={inputClass} />}
            </Field>
          </Row>
          <Field label="Agreement" hint="Upload MoUs and letters to Partner agreements in the knowledge base, then pick them here.">
            {(id) => (
              <select id={id} value={form.agreement_file_id} onChange={set('agreement_file_id')} className={selectClass}>
                <option value="">None on file</option>
                {choices.data!.files.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Agreement name" hint="Optional, for example “Approval letter, 2025”">
            {(id) => <input id={id} maxLength={120} value={form.agreement_label} onChange={set('agreement_label')} className={inputClass} />}
          </Field>
          <Row>
            <Field label="Next step">
              {(id) => <input id={id} maxLength={200} value={form.next_step} onChange={set('next_step')} className={inputClass} />}
            </Field>
            <Field label="Due">
              {(id) => <input id={id} type="date" value={form.next_step_due} onChange={set('next_step_due')} className={inputClass} />}
            </Field>
          </Row>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <FormButtons busy={busy} label={partner ? 'Save changes' : 'Add partner'} busyLabel="Saving…" onCancel={onClose} />
        </form>
      )}
    </Modal>
  )
}

/** "Log contact": a meeting, call, letter... in the partner's history */
export function LogContactModal({ partner, onClose, onSaved }: { partner: Partner; onClose: () => void; onSaved: (message: string) => void }) {
  const today = todayIso()
  const [happenedOn, setHappenedOn] = useState(today)
  const [kind, setKind] = useState<InteractionKind>('meeting')
  const [summary, setSummary] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!summary.trim()) return
    setBusy(true)
    setError(null)
    // logged_by is filled in by the database with the signed-in person
    const { error } = await supabase.from('partner_interactions').insert({ partner_id: partner.id, happened_on: happenedOn, kind, summary: summary.trim() })
    if (error) {
      setError(friendlyError(error))
      setBusy(false)
      return
    }
    onSaved(`Logged: ${kind === 'other' ? 'contact' : kind} with ${partner.name}.`)
  }

  return (
    <Modal title={`Log contact with ${partner.name}`} open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Row>
          <Field label="When">
            {(id) => <input id={id} type="date" required max={today} value={happenedOn} onChange={(e) => setHappenedOn(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Kind">
            {(id) => (
              <select id={id} value={kind} onChange={(e) => setKind(e.target.value as InteractionKind)} className={selectClass}>
                {INTERACTION_KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </Row>
        <Field label="What happened" hint="Write it for whoever owns this relationship next.">
          {(id) => <textarea id={id} required rows={4} maxLength={2000} value={summary} onChange={(e) => setSummary(e.target.value)} className={textareaClass} />}
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <FormButtons busy={busy} label="Log contact" busyLabel="Saving…" onCancel={onClose} />
      </form>
    </Modal>
  )
}

/** "Set follow-up": the next step and when it's due. The owner can do this even with view-only rights. */
export function FollowUpModal({ partner, onClose, onSaved }: { partner: Partner; onClose: () => void; onSaved: (message: string) => void }) {
  const [nextStep, setNextStep] = useState(partner.next_step ?? '')
  const [due, setDue] = useState(partner.next_step_due ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(values: { next_step: string | null; next_step_due: string | null }, message: string) {
    setBusy(true)
    setError(null)
    try {
      await write(() => supabase.from('partners').update(values, { count: 'exact' }).eq('id', partner.id))
      onSaved(message)
    } catch (e) {
      setError(friendlyError(e))
      setBusy(false)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!nextStep.trim() || !due) return
    void save({ next_step: nextStep.trim(), next_step_due: due }, `Follow-up set for ${partner.name}.`)
  }

  return (
    <Modal title={`Set follow-up for ${partner.name}`} open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Next step">
          {(id) => <input id={id} required maxLength={200} value={nextStep} onChange={(e) => setNextStep(e.target.value)} className={inputClass} />}
        </Field>
        <Field label="Due" hint="It shows on the owner’s home page when it’s due.">
          {(id) => <input id={id} type="date" required value={due} onChange={(e) => setDue(e.target.value)} className={inputClass} />}
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Set follow-up'}
          </Button>
          {partner.next_step || partner.next_step_due ? (
            <Button variant="secondary" disabled={busy} onClick={() => void save({ next_step: null, next_step_due: null }, `Follow-up cleared for ${partner.name}.`)}>
              Clear follow-up
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** A relationship owner without edit rights moves their partner to another stage (013_partner_owner_stage.sql) */
export function StageModal({ partner, onClose, onSaved }: { partner: Partner; onClose: () => void; onSaved: (message: string) => void }) {
  const [stage, setStage] = useState<PartnerStage>(partner.stage)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (stage === partner.stage) return onClose()
    setBusy(true)
    setError(null)
    try {
      await write(() => supabase.from('partners').update({ stage }, { count: 'exact' }).eq('id', partner.id))
      onSaved(`${partner.name} is now ${STAGES.find((s) => s.id === stage)?.label.toLowerCase() ?? stage}.`)
    } catch (err) {
      setError(friendlyError(err))
      setBusy(false)
    }
  }

  return (
    <Modal title={`Change the stage of ${partner.name}`} open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Stage">
          {(id) => (
            <select id={id} value={stage} onChange={(e) => setStage(e.target.value as PartnerStage)} className={selectClass}>
              {STAGES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <FormButtons busy={busy} label="Save stage" busyLabel="Saving…" onCancel={onClose} />
      </form>
    </Modal>
  )
}
