import { useState, type FormEvent } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { Button, ErrorNote, Field, Modal, friendlyError, inputClass, textareaClass } from '../../components/ui'
import { can, type Committee } from '../../lib/access'
import { todayIso } from '../../lib/dates'
import { supabase } from '../../lib/supabase'
import { selectClass } from '../projects/shared'
import { dayKey, hubTimestamp, inputTime, type HubEvent } from './shared'

type FormState = {
  title: string
  date: string
  start: string
  end: string
  is_online: boolean
  venue: string
  city: string
  audience: 'members' | 'public'
  committee_id: string
  description: string
  photos_link: string
  show_on_website: boolean
}

function initial(event: HubEvent | null): FormState {
  if (!event) {
    return {
      title: '', date: todayIso(), start: '18:00', end: '', is_online: false, venue: '', city: 'Abuja',
      audience: 'members', committee_id: '', description: '', photos_link: '', show_on_website: false,
    }
  }
  return {
    title: event.title,
    date: dayKey(event.starts_at),
    start: inputTime(event.starts_at),
    end: event.ends_at ? inputTime(event.ends_at) : '',
    is_online: event.is_online,
    venue: event.venue ?? '',
    city: event.city ?? '',
    audience: event.audience,
    committee_id: event.committee_id ?? '',
    description: event.description ?? '',
    photos_link: event.photos_link ?? '',
    show_on_website: event.show_on_website,
  }
}

/** Add or edit an event. The database decides who may save it; the form only offers what they can choose. */
export default function EventForm({
  open,
  event,
  committees,
  onClose,
  onSaved,
}: {
  open: boolean
  /** The event to edit, or null to add one */
  event: HubEvent | null
  committees: Committee[]
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const me = useMe()
  const action = event ? 'update' : 'add'
  const [form, setForm] = useState(() => initial(event))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }))

  // Leads add events for the committees they lead; Secretariat, Recruitment, Elections and admins for anyone
  const hubWide = can(me, 'events', action, null, null) || (!!event && !event.committee_id)
  const committeeChoices = committees.filter((c) => can(me, 'events', action, c.id, null) || c.id === event?.committee_id)
  const canPublish = can(me, 'events', 'publish')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (form.end && form.end <= form.start) {
      setError('The end time must be after the start time.')
      return
    }
    if (form.photos_link.trim() && !/^https?:\/\//i.test(form.photos_link.trim())) {
      setError('The photos link must start with https://')
      return
    }
    setBusy(true)
    setError(null)
    const row = {
      title: form.title.trim(),
      starts_at: hubTimestamp(form.date, form.start),
      ends_at: form.end ? hubTimestamp(form.date, form.end) : null,
      is_online: form.is_online,
      venue: form.venue.trim() || null,
      city: form.city.trim() || null,
      audience: form.audience,
      committee_id: form.committee_id || null,
      description: form.description.trim() || null,
      photos_link: form.photos_link.trim() || null,
      // Only sent by people with publish rights; the database refuses it from anyone else
      ...(canPublish ? { show_on_website: form.show_on_website } : {}),
    }
    try {
      if (event) {
        const { error } = await supabase.from('events').update(row).eq('id', event.id)
        if (error) throw error
        onSaved(event.id)
      } else {
        const id = crypto.randomUUID()
        const { error } = await supabase.from('events').insert({ id, ...row })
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
    <Modal title={event ? 'Edit event' : 'New event'} open={open} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Event name">
          {(id) => <input id={id} required maxLength={200} value={form.title} onChange={(e) => set('title', e.target.value)} className={inputClass} />}
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Date">
            {(id) => <input id={id} type="date" required value={form.date} onChange={(e) => set('date', e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Starts">
            {(id) => <input id={id} type="time" required value={form.start} onChange={(e) => set('start', e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Ends" hint="Optional">
            {(id) => <input id={id} type="time" value={form.end} onChange={(e) => set('end', e.target.value)} className={inputClass} />}
          </Field>
        </div>
        <p className="-mt-2 text-[13px] text-muted">Times are Abuja time.</p>
        <label className="flex items-center gap-2.5 text-[15px]">
          <input type="checkbox" checked={form.is_online} onChange={(e) => set('is_online', e.target.checked)} className="size-5" />
          Online event
        </label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={form.is_online ? 'Link or venue' : 'Venue'}>
            {(id) => <input id={id} value={form.venue} onChange={(e) => set('venue', e.target.value)} className={inputClass} />}
          </Field>
          <Field label="City">
            {(id) => <input id={id} value={form.city} onChange={(e) => set('city', e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Open to">
            {(id) => (
              <select id={id} value={form.audience} onChange={(e) => set('audience', e.target.value as FormState['audience'])} className={selectClass}>
                <option value="members">Members only</option>
                <option value="public">The public</option>
              </select>
            )}
          </Field>
          <Field label="Committee" hint="Its leads can update the event">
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
        </div>
        <Field label="About the event" hint="Optional">
          {(id) => <textarea id={id} rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} className={textareaClass} />}
        </Field>
        <Field label="Photos link" hint="A shared album, added after the event">
          {(id) => <input id={id} type="url" value={form.photos_link} onChange={(e) => set('photos_link', e.target.value)} className={inputClass} placeholder="https://" />}
        </Field>
        {canPublish ? (
          <label className="flex items-center gap-2.5 text-[15px]">
            <input type="checkbox" checked={form.show_on_website} onChange={(e) => set('show_on_website', e.target.checked)} className="size-5" />
            Also show on the public website
          </label>
        ) : null}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : event ? 'Save changes' : 'Add event'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}
