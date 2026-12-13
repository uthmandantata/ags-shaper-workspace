import { useState, type FormEvent } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { Button, ErrorNote, Field, Modal, friendlyError, inputClass, textareaClass } from '../../components/ui'
import type { ResourceType } from '../../lib/access'
import { supabase } from '../../lib/supabase'
import { selectClass } from '../projects/shared'
import {
  MAX_RESOURCE_BYTES,
  RESOURCE_TYPE_LABEL,
  WEBSITE_CONTENT_TYPES,
  extensionOf,
  storagePath,
  type Folder,
  type KnowledgeFile,
  type LinkedResource,
} from './shared'

// The "On website" switch in the knowledge base. Turning it on never publishes: it copies the file into the
// public resources bucket and adds a draft to Website resources (knowledge_to_website() in 008_knowledge.sql).
// Someone with publish rights for that type puts it live from Website resources.

function defaultType(folder: Folder | undefined, types: ResourceType[]): ResourceType {
  const wanted: ResourceType = folder?.slug === 'project-reports' ? 'project_report' : folder?.slug === 'resources' ? 'newsletter' : 'other'
  return types.includes(wanted) ? wanted : types[0]
}

export function TurnOnModal({
  file,
  folder,
  types,
  onClose,
  onDone,
}: {
  file: KnowledgeFile
  folder: Folder | undefined
  types: ResourceType[]
  onClose: () => void
  onDone: (title: string) => void
}) {
  const me = useMe()
  const [type, setType] = useState<ResourceType>(defaultType(folder, types))
  const [title, setTitle] = useState(file.title.slice(0, 200))
  const [description, setDescription] = useState((file.description ?? '').slice(0, 300))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    let copyPath: string | null = null
    try {
      const ext = extensionOf(file.file_path)
      const contentType = WEBSITE_CONTENT_TYPES[ext]
      if (!contentType) throw new Error('Only PDF and Word files can go on the website.')
      if (file.size_bytes != null && file.size_bytes > MAX_RESOURCE_BYTES) throw new Error('Files on the website can be up to 20 MB.')

      // The knowledge bucket is private, so the website gets its own copy in the public resources bucket
      const { data: blob, error: dlErr } = await supabase.storage.from('knowledge').download(file.file_path)
      if (dlErr || !blob) throw new Error("The file couldn't be read from the knowledge base, so nothing was added. Check that it opens.")
      if (blob.size > MAX_RESOURCE_BYTES) throw new Error('Files on the website can be up to 20 MB.')
      copyPath = storagePath(me.profileId, `${title.trim() || 'resource'}.${ext}`)
      const { error: upErr } = await supabase.storage.from('resources').upload(copyPath, blob, { contentType })
      if (upErr) {
        copyPath = null
        throw upErr
      }
      const { error: rpcErr } = await supabase.rpc('knowledge_to_website', {
        p_file: file.id,
        p_type: type,
        p_title: title.trim(),
        p_description: description.trim(),
        p_file_path: copyPath,
      })
      if (rpcErr) throw rpcErr
      onDone(title.trim())
      onClose()
    } catch (err) {
      if (copyPath) await supabase.storage.from('resources').remove([copyPath])
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Put on the website?" open onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          This adds <strong className="text-navy">{file.title}</strong> to Website resources as a draft. It goes on the public
          Resources page once someone with publish rights puts it live there.
        </p>
        <Field label="Type of resource">
          {(id) => (
            <select id={id} value={type} onChange={(e) => setType(e.target.value as ResourceType)} className={selectClass}>
              {types.map((t) => (
                <option key={t} value={t}>
                  {RESOURCE_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Title on the website">
          {(id) => <input id={id} required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />}
        </Field>
        <Field label="Short description (optional)" hint={`${description.length} of 300 characters`}>
          {(id) => (
            <textarea id={id} rows={3} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} className={textareaClass} />
          )}
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy}>
            {busy ? 'Adding…' : 'Add as a draft'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function TurnOffModal({
  file,
  resource,
  onClose,
  onDone,
}: {
  file: KnowledgeFile
  resource: LinkedResource
  onClose: () => void
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const live = resource.status === 'live'

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      const { error } = await supabase.rpc('knowledge_off_website', { p_file: file.id })
      if (error) throw error
      onDone()
      onClose()
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={live ? 'Take it off the website?' : 'Remove the website draft?'} open onClose={onClose}>
      <p className="text-[15px] leading-normal text-[#3C4C75]">
        {live
          ? `${file.title} comes off the public Resources page now. `
          : `The ${resource.status === 'draft' ? 'draft' : 'version waiting for approval'} in Website resources is removed. `}
        The website resource goes to the trash for 30 days. The file itself stays in the knowledge base.
      </p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={confirm} disabled={busy}>
          {busy ? 'Removing…' : live ? 'Take it off' : 'Remove draft'}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Modal>
  )
}
