import { useState, type FormEvent } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { Button, ErrorNote, Field, Modal, friendlyError, inputClass, textareaClass } from '../../components/ui'
import { can } from '../../lib/access'
import { supabase } from '../../lib/supabase'
import { selectClass } from '../projects/shared'
import { MAX_KNOWLEDGE_BYTES, fileTypeFromName, storagePath, titleFromFileName, type Folder } from './shared'

/**
 * Upload a file to the knowledge base. People with edit rights or more upload straight in; everyone else's
 * upload waits for approval (guard_knowledge_file() in 003, 008 and 009 decides, whatever the app sends).
 */
export default function UploadForm({
  open,
  folders,
  defaultFolderId,
  onClose,
  onUploaded,
}: {
  open: boolean
  folders: Folder[]
  defaultFolderId: string | null
  onClose: () => void
  onUploaded: (status: 'pending' | 'approved', title: string) => void
}) {
  const me = useMe()
  const direct = can(me, 'knowledge', 'update')
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [folderId, setFolderId] = useState(defaultFolderId ?? folders[0]?.id ?? '')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function pickFile(f: File | null) {
    setFile(f)
    setError(null)
    if (f && !title.trim()) setTitle(titleFromFileName(f.name))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!file) {
      setError('Choose a file to upload.')
      return
    }
    if (file.size > MAX_KNOWLEDGE_BYTES) {
      setError('Files can be up to 50 MB.')
      return
    }
    setBusy(true)
    setError(null)
    const path = storagePath(me.profileId, file.name)
    try {
      const { error: upErr } = await supabase.storage.from('knowledge').upload(path, file, { contentType: file.type || undefined })
      if (upErr) throw upErr
      const { data, error: insErr } = await supabase
        .from('knowledge_files')
        .insert({
          folder_id: folderId,
          title: title.trim(),
          description: description.trim() || null,
          file_path: path,
          file_type: fileTypeFromName(file.name),
          size_bytes: file.size,
        })
        .select('status')
        .single()
      if (insErr) {
        // Don't leave the file behind if the database refused the row
        await supabase.storage.from('knowledge').remove([path])
        throw insErr
      }
      onUploaded((data as { status: 'pending' | 'approved' }).status, title.trim())
      onClose()
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Upload file" open={open} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="File" hint="Up to 50 MB.">
          {(id) => (
            <input
              id={id}
              type="file"
              required
              onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
              className="text-[15px] file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-full file:border file:border-[#B9C6D8] file:bg-white file:px-5 file:font-semibold file:text-navy"
            />
          )}
        </Field>
        <Field label="Title">
          {(id) => <input id={id} required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />}
        </Field>
        <Field label="Folder">
          {(id) => (
            <select id={id} required value={folderId} onChange={(e) => setFolderId(e.target.value)} className={selectClass}>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Description (optional)">
          {(id) => <textarea id={id} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className={textareaClass} />}
        </Field>
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          {direct
            ? 'Your role lets you add files straight to the knowledge base.'
            : 'Your upload waits for approval from an admin, the Secretariat or the Communications lead or co-lead before other Shapers can see it. You can open it, or delete it, until then.'}
        </p>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy}>
            {busy ? 'Uploading…' : 'Upload file'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}
