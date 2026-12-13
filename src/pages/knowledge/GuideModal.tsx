import { useState } from 'react'
import { Button, ErrorNote, Field, Modal, friendlyError, inputClass, textareaClass } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import type { Guide } from './shared'

/** A "Start here" guide. People with edit rights on the knowledge base can write or change it. */
export default function GuideModal({
  guide,
  canEdit,
  onClose,
  onSaved,
}: {
  guide: Guide
  canEdit: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(guide.title)
  const [body, setBody] = useState(guide.body)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    setError(null)
    try {
      const { count, error } = await supabase
        .from('knowledge_guides')
        .update({ title: title.trim(), body }, { count: 'exact' })
        .eq('id', guide.id)
      if (error) throw error
      if (count === 0) throw new Error("You don't have permission to do that.")
      onSaved()
      onClose()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={editing ? 'Edit guide' : guide.title} open onClose={onClose}>
      {editing ? (
        <div className="flex flex-col gap-4">
          <Field label="Title">
            {(id) => <input id={id} required value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Guide" hint="Short steps work best. A blank line starts a new paragraph.">
            {(id) => <textarea id={id} rows={12} value={body} onChange={(e) => setBody(e.target.value)} className={textareaClass} />}
          </Field>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <div className="flex flex-wrap gap-2.5">
            <Button onClick={save} disabled={busy || !title.trim()}>
              {busy ? 'Saving…' : 'Save guide'}
            </Button>
            <Button variant="secondary" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {guide.body.trim() ? (
            <div className="max-h-[60vh] overflow-y-auto whitespace-pre-line text-[15px] leading-relaxed text-[#3C4C75]">{guide.body}</div>
          ) : (
            <p className="text-[15px] text-muted">This guide hasn’t been written yet.</p>
          )}
          {canEdit ? (
            <div>
              <Button variant="secondary" onClick={() => setEditing(true)}>
                {guide.body.trim() ? 'Edit guide' : 'Write this guide'}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  )
}
