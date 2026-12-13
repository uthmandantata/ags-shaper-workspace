import { useState, type FormEvent } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { Button, ErrorNote, Field, Modal, friendlyError, inputClass, textareaClass } from '../../components/ui'
import { can, type Committee } from '../../lib/access'
import { todayIso } from '../../lib/dates'
import { supabase } from '../../lib/supabase'
import { selectClass, type Person } from '../projects/shared'
import { TEMPLATES, type Meeting, type MeetingKind } from './shared'

type FormState = {
  title: string
  kind: MeetingKind
  held_on: string
  starts_at: string
  venue: string
  city: string
  committee_id: string
  notes_by: string
  quorum: '' | 'yes' | 'no'
  agenda: string
  notes: string
}

/**
 * Add or edit a meeting and its agenda. New meetings start from a template's agenda.
 * The database decides who may save; the form only offers what they can choose.
 */
export default function MeetingForm({
  meeting,
  agenda,
  kind = 'general',
  people,
  committees,
  onClose,
  onSaved,
}: {
  /** The meeting to edit, or null to add one */
  meeting: Meeting | null
  /** The meeting's current agenda, in order */
  agenda: string[]
  /** For a new meeting: which template to start from */
  kind?: MeetingKind
  people: Person[]
  committees: Committee[]
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const me = useMe()
  const action = meeting ? 'update' : 'add'
  const owner = meeting ? meeting.created_by : me.profileId
  const [form, setForm] = useState<FormState>(() => {
    if (meeting) {
      return {
        title: meeting.title,
        kind: meeting.kind,
        held_on: meeting.held_on,
        starts_at: meeting.starts_at?.slice(0, 5) ?? '',
        venue: meeting.venue ?? '',
        city: meeting.city ?? '',
        committee_id: meeting.committee_id ?? '',
        notes_by: meeting.notes_by ?? '',
        quorum: meeting.quorum_met === null ? '' : meeting.quorum_met ? 'yes' : 'no',
        agenda: agenda.join('\n'),
        notes: meeting.notes ?? '',
      }
    }
    const t = TEMPLATES.find((x) => x.kind === kind) ?? TEMPLATES[0]
    return {
      title: t.title,
      kind: t.kind,
      held_on: todayIso(),
      starts_at: '',
      venue: '',
      city: 'Abuja',
      committee_id: '',
      notes_by: me.profileId,
      quorum: '',
      agenda: t.agenda.join('\n'),
      notes: '',
    }
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }))

  const hubWide = can(me, 'meetings', action, null, owner) || (!!meeting && !meeting.committee_id)
  const committeeChoices = committees.filter((c) => can(me, 'meetings', action, c.id, owner) || c.id === meeting?.committee_id)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const row = {
      title: form.title.trim(),
      kind: form.kind,
      held_on: form.held_on,
      starts_at: form.starts_at || null,
      venue: form.venue.trim() || null,
      city: form.city.trim() || null,
      committee_id: form.committee_id || null,
      notes_by: form.notes_by || null,
      quorum_met: form.quorum === '' ? null : form.quorum === 'yes',
      notes: form.notes.trim() || null,
    }
    const lines = form.agenda.split('\n').map((l) => l.trim()).filter(Boolean)
    try {
      let id = meeting?.id
      if (meeting) {
        const { error } = await supabase.from('meetings').update(row).eq('id', meeting.id)
        if (error) throw error
      } else {
        id = crypto.randomUUID()
        // "26 of 35": the 35 is kept as it was on the day
        const { error } = await supabase.from('meetings').insert({ id, ...row, members_total: people.length })
        if (error) throw error
      }
      if (!meeting || lines.join('\n') !== agenda.join('\n')) {
        if (meeting) {
          const { error } = await supabase.from('meeting_agenda_items').delete().eq('meeting_id', id!)
          if (error) throw error
        }
        if (lines.length) {
          const { error } = await supabase
            .from('meeting_agenda_items')
            .insert(lines.map((title, i) => ({ meeting_id: id!, title, sort_order: i + 1 })))
          if (error) throw error
        }
      }
      onSaved(id!)
      onClose()
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={meeting ? 'Edit meeting' : 'New meeting'} open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {!meeting ? (
          <Field label="Template" hint="Fills in the standard agenda">
            {(id) => (
              <select
                id={id}
                value={form.kind}
                onChange={(e) => {
                  const t = TEMPLATES.find((x) => x.kind === e.target.value) ?? TEMPLATES[0]
                  setForm((f) => ({ ...f, kind: t.kind, title: t.title || f.title, agenda: t.agenda.join('\n') }))
                }}
                className={selectClass}
              >
                {TEMPLATES.map((t) => (
                  <option key={t.kind} value={t.kind}>
                    {t.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : null}
        <Field label="Meeting name">
          {(id) => <input id={id} required maxLength={200} value={form.title} onChange={(e) => set('title', e.target.value)} className={inputClass} />}
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Date">
            {(id) => <input id={id} type="date" required value={form.held_on} onChange={(e) => set('held_on', e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Time" hint="Optional, Abuja time">
            {(id) => <input id={id} type="time" value={form.starts_at} onChange={(e) => set('starts_at', e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Venue">
            {(id) => <input id={id} value={form.venue} onChange={(e) => set('venue', e.target.value)} className={inputClass} />}
          </Field>
          <Field label="City">
            {(id) => <input id={id} value={form.city} onChange={(e) => set('city', e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Notes taken by" hint="They can update these notes">
            {(id) => (
              <select id={id} value={form.notes_by} onChange={(e) => set('notes_by', e.target.value)} className={selectClass}>
                <option value="">Not chosen</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Committee" hint="Its leads can update the notes">
            {(id) => (
              <select id={id} value={form.committee_id} onChange={(e) => set('committee_id', e.target.value)} className={selectClass} required={!hubWide}>
                {hubWide ? <option value="">Hub-wide</option> : <option value="">Choose a committee</option>}
                {committeeChoices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {meeting ? (
            <Field label="Quorum">
              {(id) => (
                <select id={id} value={form.quorum} onChange={(e) => set('quorum', e.target.value as FormState['quorum'])} className={selectClass}>
                  <option value="">Not recorded</option>
                  <option value="yes">Quorum met</option>
                  <option value="no">Quorum not met</option>
                </select>
              )}
            </Field>
          ) : null}
        </div>
        <Field label="Agenda" hint="One item per line, in order">
          {(id) => <textarea id={id} rows={6} value={form.agenda} onChange={(e) => set('agenda', e.target.value)} className={textareaClass} />}
        </Field>
        <Field label="Notes" hint="Optional: anything worth keeping that isn't a decision or an action">
          {(id) => <textarea id={id} rows={4} value={form.notes} onChange={(e) => set('notes', e.target.value)} className={textareaClass} />}
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : meeting ? 'Save changes' : 'Add meeting'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}
