import { useState, type FormEvent } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { Button, ErrorNote, Field, Modal, friendlyError, inputClass, textareaClass } from '../../components/ui'
import { can, type Committee } from '../../lib/access'
import { FOCUS_AREAS, STAGES, type FocusArea, type ProjectHealth, type ProjectStage } from '../../lib/projects'
import { supabase } from '../../lib/supabase'
import { selectClass, type Person } from './shared'

export type ProjectFields = {
  id: string
  title: string
  summary: string | null
  location: string | null
  focus_area: FocusArea
  stage: ProjectStage
  health: ProjectHealth
  next_step: string | null
  next_step_due: string | null
  committee_id: string | null
  owner_id: string | null
  started_on: string | null
  volunteers_count: number
  budget_amount: number | null
}

const blank = (stage: ProjectStage): Omit<ProjectFields, 'id'> => ({
  title: '',
  summary: null,
  location: null,
  focus_area: 'education',
  stage,
  health: stage === 'planning' || stage === 'active' ? 'on_track' : null,
  next_step: null,
  next_step_due: null,
  committee_id: null,
  owner_id: null,
  started_on: null,
  volunteers_count: 0,
  budget_amount: null,
})

/** Add or edit a project. The database decides who may save it; the form only offers what they can choose. */
export default function ProjectForm({
  open,
  project,
  stage = 'idea',
  people,
  committees,
  onClose,
  onSaved,
}: {
  open: boolean
  /** The project to edit, or null to add one */
  project: ProjectFields | null
  stage?: ProjectStage
  people: Person[]
  committees: Committee[]
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const me = useMe()
  const action = project ? 'update' : 'add'
  const [form, setForm] = useState(() => (project ? { ...project } : { ...blank(stage), owner_id: me.profileId }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }))

  // Someone with only "own" rights can only save projects they own; leads can pick their committees
  const anyOwner = can(me, 'projects', action, form.committee_id, null)
  const ownerChoices = anyOwner ? people : people.filter((p) => p.id === me.profileId || p.id === project?.owner_id)
  const committeeChoices = committees.filter(
    (c) => can(me, 'projects', action, c.id, form.owner_id) || c.id === project?.committee_id,
  )
  const allowed = can(me, 'projects', action, form.committee_id, form.owner_id) || (!!project && can(me, 'projects', 'delete', form.committee_id, form.owner_id))
  const running = form.stage === 'planning' || form.stage === 'active'

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!allowed) {
      setError('You can save projects you own, or projects of a committee you lead.')
      return
    }
    setBusy(true)
    setError(null)
    const row = {
      title: form.title.trim(),
      summary: form.summary?.trim() || null,
      location: form.location?.trim() || null,
      focus_area: form.focus_area,
      stage: form.stage,
      health: running ? form.health : null,
      next_step: form.next_step?.trim() || null,
      next_step_due: form.next_step_due || null,
      committee_id: form.committee_id || null,
      owner_id: form.owner_id || null,
      started_on: form.started_on || null,
      volunteers_count: Number(form.volunteers_count) || 0,
      budget_amount: form.budget_amount === null || String(form.budget_amount) === '' ? null : Number(form.budget_amount),
    }
    try {
      if (project) {
        const { error } = await supabase.from('projects').update(row).eq('id', project.id)
        if (error) throw error
        onSaved(project.id)
      } else {
        // The new id is made here so the project can be opened straight away, even if the
        // owner chosen means the person saving it can't read it back.
        const id = crypto.randomUUID()
        const { error } = await supabase.from('projects').insert({ id, ...row })
        if (error) throw error
        onSaved(id)
      }
      onClose()
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={project ? 'Edit project' : 'New project'} open={open} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Project name">
          {(id) => <input id={id} required maxLength={200} value={form.title} onChange={(e) => set('title', e.target.value)} className={inputClass} />}
        </Field>
        <Field label="One line about it" hint="Shown under the name on the project page">
          {(id) => <textarea id={id} rows={2} value={form.summary ?? ''} onChange={(e) => set('summary', e.target.value)} className={textareaClass} />}
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Focus area">
            {(id) => (
              <select id={id} value={form.focus_area} onChange={(e) => set('focus_area', e.target.value as FocusArea)} className={selectClass}>
                {FOCUS_AREAS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Stage">
            {(id) => (
              <select
                id={id}
                value={form.stage}
                onChange={(e) => {
                  const next = e.target.value as ProjectStage
                  setForm((f) => ({ ...f, stage: next, health: next === 'planning' || next === 'active' ? (f.health ?? 'on_track') : null }))
                }}
                className={selectClass}
              >
                {STAGES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {running ? (
            <Field label="Status">
              {(id) => (
                <select id={id} value={form.health ?? 'on_track'} onChange={(e) => set('health', e.target.value as ProjectHealth)} className={selectClass}>
                  <option value="on_track">On track</option>
                  <option value="behind">Behind</option>
                </select>
              )}
            </Field>
          ) : null}
          <Field label={form.stage === 'idea' ? 'Proposer' : 'Owner'}>
            {(id) => (
              <select id={id} value={form.owner_id ?? ''} onChange={(e) => set('owner_id', e.target.value || null)} className={selectClass}>
                {anyOwner || !form.owner_id ? <option value="">No owner yet</option> : null}
                {ownerChoices.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Committee" hint="Its leads can update the project">
            {(id) => (
              <select id={id} value={form.committee_id ?? ''} onChange={(e) => set('committee_id', e.target.value || null)} className={selectClass}>
                <option value="">Hub-wide</option>
                {committeeChoices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Location">
            {(id) => <input id={id} value={form.location ?? ''} onChange={(e) => set('location', e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Next step">
            {(id) => (
              <input id={id} value={form.next_step ?? ''} onChange={(e) => set('next_step', e.target.value)} placeholder="Book venue" className={inputClass} />
            )}
          </Field>
          <Field label="Next step due">
            {(id) => <input id={id} type="date" value={form.next_step_due ?? ''} onChange={(e) => set('next_step_due', e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Started">
            {(id) => <input id={id} type="date" value={form.started_on ?? ''} onChange={(e) => set('started_on', e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Volunteers">
            {(id) => (
              <input
                id={id}
                type="number"
                min={0}
                value={form.volunteers_count}
                onChange={(e) => set('volunteers_count', Number(e.target.value))}
                className={inputClass}
              />
            )}
          </Field>
          <Field label="Budget (₦)" hint="Spending is added from paid money requests">
            {(id) => (
              <input
                id={id}
                type="number"
                min={0}
                step="any"
                value={form.budget_amount ?? ''}
                onChange={(e) => set('budget_amount', e.target.value === '' ? null : Number(e.target.value))}
                className={inputClass}
              />
            )}
          </Field>
        </div>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : project ? 'Save changes' : 'Add project'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}
