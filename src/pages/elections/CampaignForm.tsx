import { useState, type FormEvent } from 'react'
import { Button, Card, ErrorNote, Field, friendlyError, inputClass, textareaClass } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { wordCount, type Candidate, type Priority, type TrackItem } from './shared'

// The one campaign page template every candidate fills in (design/Candidate.dc.html). guard_candidate() in 017 checks
// the limits again and decides when a page can be submitted; the photo goes to the private "elections" bucket
// (005_storage.sql), in the candidate's own folder.

const PHOTO_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const MAX_PHOTO = 5 * 1024 * 1024

const three = <T,>(items: T[], blank: T): T[] => [0, 1, 2].map((i) => items[i] ?? blank)

export function CampaignForm({
  candidate: c,
  photoUrl,
  canSubmit,
  onCancel,
  onSaved,
}: {
  candidate: Candidate
  photoUrl: string | null
  /** The nomination is accepted, so the page can go to the Chair */
  canSubmit: boolean
  onCancel: () => void
  onSaved: (message: string) => void
}) {
  const [hubRole, setHubRole] = useState(c.hub_role ?? '')
  const [since, setSince] = useState(c.shaper_since ? String(c.shaper_since) : '')
  const [pitch, setPitch] = useState(c.pitch ?? '')
  const [why, setWhy] = useState(c.why_running ?? '')
  const [track, setTrack] = useState<TrackItem[]>(() => three(c.track_record, { title: '', change: '' }))
  const [priorities, setPriorities] = useState<Priority[]>(() => three(c.priorities, { title: '', how: '' }))
  const [videoUrl, setVideoUrl] = useState(c.video_url ?? '')
  const [videoSeconds, setVideoSeconds] = useState(c.video_seconds ? String(c.video_seconds) : '')
  const [photo, setPhoto] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(photoUrl)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pitchWords = wordCount(pitch)
  const whyWords = wordCount(why)

  function pickPhoto(file: File | null) {
    setError(null)
    if (!file) return
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (!PHOTO_TYPES[ext]) return setError('Use a JPG, PNG or WebP photo.')
    if (file.size > MAX_PHOTO) return setError('Use a photo under 5 MB.')
    setPhoto(file)
    setPreview(URL.createObjectURL(file))
  }

  async function save(submit: boolean) {
    setError(null)
    if (pitchWords > 20) return setError('Keep the pitch to 20 words or fewer.')
    if (whyWords > 250) return setError('Keep “Why I’m running” to 250 words or fewer.')
    const url = videoUrl.trim()
    const secs = videoSeconds ? Number(videoSeconds) : null
    if (url && !/^https:\/\/\S+$/.test(url)) return setError('The video link must start with https://')
    if (url && (!secs || secs < 1 || secs > 60)) return setError('Give the video’s length: up to 60 seconds.')
    const year = since ? Number(since) : null
    if (year !== null && (!Number.isInteger(year) || year < 2011 || year > new Date().getFullYear())) {
      return setError('“Shaper since” is the year you joined.')
    }
    const trackRecord = track.map((t) => ({ title: t.title.trim(), change: t.change.trim() })).filter((t) => t.title || t.change)
    const prios = priorities.map((p) => ({ title: p.title.trim(), how: p.how.trim() })).filter((p) => p.title || p.how)
    if (submit) {
      const missing =
        (!photo && !c.photo_path) || !pitchWords || !whyWords ||
        trackRecord.length < 3 || trackRecord.some((t) => !t.title) ||
        prios.length < 3 || prios.some((p) => !p.title)
      if (missing) return setError('Add a photo, a pitch, why you are running, three track record items and three priorities before submitting.')
    }

    setBusy(true)
    let newPath: string | null = null
    try {
      if (photo) {
        const ext = photo.name.split('.').pop()!.toLowerCase()
        newPath = `${c.election_id}/${c.id}/photo-${Date.now()}.${ext}`
        const { error: upErr } = await supabase.storage.from('elections').upload(newPath, photo, { contentType: PHOTO_TYPES[ext] })
        if (upErr) throw upErr
      }
      const { data, error: saveErr } = await supabase
        .from('election_candidates')
        .update({
          hub_role: hubRole.trim() || null,
          shaper_since: year,
          pitch: pitch.trim() || null,
          why_running: why.trim() || null,
          track_record: trackRecord,
          priorities: prios,
          video_url: url || null,
          video_seconds: url ? secs : null,
          ...(newPath ? { photo_path: newPath } : {}),
        })
        .eq('id', c.id)
        .select('status')
        .single()
      if (saveErr) throw saveErr
      if (newPath && c.photo_path) await supabase.storage.from('elections').remove([c.photo_path])
      newPath = null

      let message = data.status === 'draft' && ['submitted', 'approved'].includes(c.status)
        ? 'Saved. Your page changed, so it needs the Chair’s approval again.'
        : 'Saved.'
      if (submit && ['draft', 'changes_requested'].includes(data.status as string)) {
        const { error: subErr } = await supabase.from('election_candidates').update({ status: 'submitted' }).eq('id', c.id)
        if (subErr) throw subErr
        message = 'Your page went to the Elections Chair for approval.'
      }
      onSaved(message)
    } catch (err) {
      // Don't leave an unused photo behind if the page itself couldn't be saved
      if (newPath) await supabase.storage.from('elections').remove([newPath])
      setError(friendlyError(err))
      setBusy(false)
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    void save(false)
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Card>
        <h2 className="text-[26px]">Your campaign page</h2>
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          Every candidate fills in this same template. The Elections Chair approves it but never rewrites it. If you change
          your page after submitting, it needs approval again.
        </p>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-[200px_1fr]">
          <div className="flex flex-col gap-2">
            <div className="flex aspect-square items-center justify-center overflow-hidden rounded-2xl bg-[#DCE8F7] text-[15px] font-semibold text-[#124A85]">
              {preview ? <img src={preview} alt="Your campaign photo" className="size-full object-cover" /> : 'Candidate photo'}
            </div>
            <label className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-[#B9C6D8] bg-white px-5 text-[15px] font-semibold hover:bg-page focus-within:ring-2 focus-within:ring-blue/30">
              {preview ? 'Change photo' : 'Add a photo'}
              <input type="file" accept=".jpg,.jpeg,.png,.webp" className="sr-only" onChange={(e) => pickPhoto(e.target.files?.[0] ?? null)} />
            </label>
            <span className="text-[13px] text-muted">JPG, PNG or WebP, under 5 MB.</span>
          </div>
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[2fr_1fr]">
              <Field label="Current role in the hub" hint="For example “Lead, Finance”">
                {(id) => <input id={id} maxLength={80} value={hubRole} onChange={(e) => setHubRole(e.target.value)} className={inputClass} />}
              </Field>
              <Field label="Shaper since">
                {(id) => <input id={id} type="number" min={2011} max={new Date().getFullYear()} value={since} onChange={(e) => setSince(e.target.value)} className={inputClass} />}
              </Field>
            </div>
            <Field label="One-sentence pitch" hint={`${pitchWords} of 20 words`}>
              {(id) => (
                <textarea
                  id={id}
                  rows={2}
                  value={pitch}
                  aria-invalid={pitchWords > 20}
                  onChange={(e) => setPitch(e.target.value)}
                  className={`${textareaClass} ${pitchWords > 20 ? 'border-magenta' : ''}`}
                />
              )}
            </Field>
          </div>
        </div>
        <Field label="Why I’m running" hint={`${whyWords} of 250 words`}>
          {(id) => (
            <textarea
              id={id}
              rows={9}
              value={why}
              aria-invalid={whyWords > 250}
              onChange={(e) => setWhy(e.target.value)}
              className={`${textareaClass} ${whyWords > 250 ? 'border-magenta' : ''}`}
            />
          )}
        </Field>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="text-[22px]">Track record</h2>
          <p className="text-sm text-muted">Three projects or roles, each with what changed (with a number).</p>
          {track.map((t, i) => (
            <fieldset key={i} className="flex flex-col gap-2 border-t border-[#E1E7EF] pt-3">
              <legend className="sr-only">Track record item {i + 1}</legend>
              <Field label={`${i + 1}. Project or role`}>
                {(id) => (
                  <input id={id} maxLength={120} value={t.title} onChange={(e) => setTrack((xs) => xs.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} className={inputClass} />
                )}
              </Field>
              <Field label="What changed">
                {(id) => (
                  <input id={id} maxLength={240} value={t.change} onChange={(e) => setTrack((xs) => xs.map((x, j) => (j === i ? { ...x, change: e.target.value } : x)))} className={inputClass} />
                )}
              </Field>
            </fieldset>
          ))}
        </Card>
        <Card>
          <h2 className="text-[22px]">Three priorities</h2>
          <p className="text-sm text-muted">What you would do, how, and by when.</p>
          {priorities.map((p, i) => (
            <fieldset key={i} className="flex flex-col gap-2 border-t border-[#E1E7EF] pt-3">
              <legend className="sr-only">Priority {i + 1}</legend>
              <Field label={`Priority ${i + 1}`}>
                {(id) => (
                  <input id={id} maxLength={120} value={p.title} onChange={(e) => setPriorities((xs) => xs.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} className={inputClass} />
                )}
              </Field>
              <Field label="How, and by when">
                {(id) => (
                  <input id={id} maxLength={240} value={p.how} onChange={(e) => setPriorities((xs) => xs.map((x, j) => (j === i ? { ...x, how: e.target.value } : x)))} className={inputClass} />
                )}
              </Field>
            </fieldset>
          ))}
        </Card>
      </div>

      <Card>
        <h2 className="text-[22px]">1-minute video (optional)</h2>
        <p className="text-sm text-muted">A link to your video (YouTube, Google Drive or similar), up to 60 seconds long.</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[3fr_1fr]">
          <Field label="Video link">
            {(id) => <input id={id} type="url" placeholder="https://" maxLength={500} value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Length in seconds">
            {(id) => (
              <input id={id} type="number" min={1} max={60} value={videoSeconds} disabled={!videoUrl.trim()} onChange={(e) => setVideoSeconds(e.target.value)} className={inputClass} />
            )}
          </Field>
        </div>
      </Card>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div className="flex flex-wrap items-center gap-2.5">
        <Button type="submit" variant="secondary" disabled={busy}>
          {busy ? 'Saving…' : 'Save draft'}
        </Button>
        <Button onClick={() => void save(true)} disabled={busy || !canSubmit}>
          Save and submit for approval
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        {!canSubmit ? <span className="text-sm text-muted">You can submit once the Chair accepts your nomination.</span> : null}
      </div>
    </form>
  )
}
