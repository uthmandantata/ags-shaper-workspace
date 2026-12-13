import { useState } from 'react'
import { Button, ErrorNote, Modal, friendlyError } from './ui'

// A tick list of current Shapers, used to record who came to an event or a meeting.
// Only people in the list can be ticked or unticked; anyone else already recorded is left alone.

export default function AttendanceModal({
  title = 'Who came',
  intro,
  people,
  present,
  onSave,
  onClose,
}: {
  title?: string
  intro: string
  people: { id: string; full_name: string }[]
  /** Who is recorded as there now */
  present: Set<string>
  /** Called with the people to add and to remove; throw to show an error */
  onSave: (added: string[], removed: string[]) => Promise<void>
  onClose: () => void
}) {
  const [ticked, setTicked] = useState(() => new Set(present))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const listed = new Set(people.map((p) => p.id))

  function toggle(id: string, on: boolean) {
    setTicked((s) => {
      const next = new Set(s)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  async function save() {
    setBusy(true)
    setError(null)
    try {
      await onSave(
        [...ticked].filter((id) => !present.has(id)),
        [...present].filter((id) => listed.has(id) && !ticked.has(id)),
      )
      onClose()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={title} open onClose={onClose}>
      <p className="text-[15px] leading-normal text-[#3C4C75]">{intro}</p>
      <div className="flex max-h-[50vh] flex-col overflow-y-auto rounded-[14px] border border-line">
        {people.map((p) => (
          <label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-[#E1E7EF] px-3.5 text-[15px] last:border-b-0 hover:bg-page">
            <input type="checkbox" className="size-5" checked={ticked.has(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} />
            {p.full_name}
          </label>
        ))}
      </div>
      <p className="text-sm text-muted">
        {[...ticked].filter((id) => listed.has(id)).length} of {people.length} Shapers ticked
      </p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={() => void save()} disabled={busy}>
          {busy ? 'Saving…' : 'Save attendance'}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Modal>
  )
}
