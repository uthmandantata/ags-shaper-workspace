import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { Button, ErrorNote, Field, Pill, friendlyError, inputClass, textareaClass } from '../../components/ui'
import type { ResourceType } from '../../lib/access'
import { supabase } from '../../lib/supabase'
import { extensionOf, storagePath } from '../knowledge/shared'
import { selectClass } from '../projects/shared'
import PillButton from './PillButton'
import {
  COVER_TYPES,
  MAX_COVER_BYTES,
  MAX_FILE_BYTES,
  RESOURCE_FILE_TYPES,
  STATUS_LABEL,
  TYPE_LABEL,
  canPublish,
  canTrash,
  publicUrl,
  typesFor,
  type Resource,
  type ResourceStatus,
} from './shared'

const STATUS_TONE = { live: 'green', awaiting_approval: 'amber', draft: 'grey' } as const

/**
 * The "Add a resource" panel (design/Website.dc.html), also used to edit one. People with publish rights for the
 * type see "Publish to website"; everyone else sees "Submit for approval".
 */
export default function ResourceEditor({
  resource,
  onSaved,
  onCancel,
  onDelete,
}: {
  resource: Resource | null
  onSaved: (message: string) => void
  onCancel: () => void
  onDelete: (r: Resource) => void
}) {
  const me = useMe()
  const types = typesFor(me, resource)
  const [title, setTitle] = useState(resource?.title ?? '')
  const [type, setType] = useState<ResourceType>(resource?.type ?? types[0] ?? 'newsletter')
  const [description, setDescription] = useState(resource?.description ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [cover, setCover] = useState<File | null>(null)
  const [removeCover, setRemoveCover] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const coverInput = useRef<HTMLInputElement>(null)

  const publisher = canPublish(me, type)
  const live = resource?.status === 'live'
  const hasFile = !!file || !!resource?.file_path

  // Preview of the cover: the newly picked image, or the saved one
  const coverPreview = useMemo(() => (cover ? URL.createObjectURL(cover) : null), [cover])
  useEffect(() => () => {
    if (coverPreview) URL.revokeObjectURL(coverPreview)
  }, [coverPreview])
  const coverSrc = coverPreview ?? (!removeCover && resource?.cover_path ? publicUrl(resource.cover_path) : null)

  function pickFile(f: File | null) {
    setError(null)
    if (!f) return
    if (!(extensionOf(f.name) in RESOURCE_FILE_TYPES)) {
      setError('Choose a PDF, DOC or DOCX file.')
      return
    }
    if (f.size > MAX_FILE_BYTES) {
      setError('Files can be up to 20 MB.')
      return
    }
    setFile(f)
    if (!title.trim()) setTitle(f.name.replace(/\.[A-Za-z0-9]+$/, '').replace(/[_-]+/g, ' ').trim())
  }

  function pickCover(f: File | null) {
    setError(null)
    if (!f) return
    if (!COVER_TYPES.includes(f.type)) {
      setError('Choose a JPG, PNG or WebP image for the cover.')
      return
    }
    if (f.size > MAX_COVER_BYTES) {
      setError('Cover images can be up to 5 MB.')
      return
    }
    setCover(f)
    setRemoveCover(false)
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    pickFile(e.dataTransfer.files?.[0] ?? null)
  }

  /** status: what to save as. null keeps a live resource's status (the database sends it back for approval if needed). */
  async function save(status: ResourceStatus | null) {
    if (!title.trim()) {
      setError('Add a title.')
      return
    }
    if (status !== 'draft' && !hasFile) {
      setError('Add the PDF or Word file first. Only drafts can be saved without one.')
      return
    }
    setBusy(true)
    setError(null)
    const uploaded: string[] = []
    try {
      const fields: Record<string, unknown> = {
        title: title.trim(),
        type,
        description: description.trim() || null,
      }
      if (file) {
        const ext = extensionOf(file.name)
        const path = storagePath(me.profileId, file.name)
        const { error: upErr } = await supabase.storage.from('resources').upload(path, file, { contentType: RESOURCE_FILE_TYPES[ext] })
        if (upErr) throw upErr
        uploaded.push(path)
        fields.file_path = path
        fields.file_type = ext
      }
      if (cover) {
        const path = storagePath(me.profileId, `cover-${cover.name}`)
        const { error: upErr } = await supabase.storage.from('resources').upload(path, cover, { contentType: cover.type })
        if (upErr) throw upErr
        uploaded.push(path)
        fields.cover_path = path
      } else if (removeCover) {
        fields.cover_path = null
      }
      if (status) fields.status = status

      const result = resource
        ? await supabase.from('website_resources').update(fields).eq('id', resource.id).select('status')
        : await supabase.from('website_resources').insert(fields).select('status')
      if (result.error) throw result.error
      const saved = (result.data as { status: ResourceStatus }[] | null)?.[0]
      if (!saved) throw new Error("You don't have permission to do that.")

      const name = title.trim()
      onSaved(
        saved.status === 'live'
          ? live
            ? `Saved: ${name}. The changes are on the website.`
            : `Published: ${name} is on the Resources page.`
          : saved.status === 'awaiting_approval'
            ? live
              ? `Saved: ${name}. It's off the website until someone with publish rights approves the changes.`
              : `Submitted: ${name} is waiting for someone with publish rights to approve it.`
            : `Saved as a draft: ${name}.`,
      )
    } catch (e) {
      if (uploaded.length) await supabase.storage.from('resources').remove(uploaded)
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  const fileLabel = file ? file.name : resource?.file_path ? resource.file_path.split('/').pop()?.replace(/^[0-9a-f-]{36}-/, '') : null

  return (
    <section id="resource-editor" className="flex scroll-mt-6 flex-col gap-3.5 rounded-card border border-line bg-white p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-sm text-muted">{resource ? 'Edit resource' : 'Add a resource'}</span>
          <h2 className="text-[28px] leading-tight">{title.trim() || 'New resource'}</h2>
        </div>
        <Pill tone={STATUS_TONE[resource?.status ?? 'draft']}>{STATUS_LABEL[resource?.status ?? 'draft']}</Pill>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          <Field label="Title">
            {(id) => <input id={id} required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Type">
            {(id) => (
              <select id={id} value={type} onChange={(e) => setType(e.target.value as ResourceType)} className={selectClass}>
                {types.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="One-line description" hint={`${description.length} of 300 characters`}>
            {(id) => (
              <textarea id={id} rows={2} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} className={textareaClass} />
            )}
          </Field>
        </div>
        <div className="flex flex-col gap-4">
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`flex flex-col items-center gap-2 rounded-[14px] border-2 border-dashed p-[22px] text-center ${dragging ? 'border-blue bg-[#F6F8FB]' : 'border-[#8C9BB5]'}`}
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#155597" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
            </svg>
            <span className="text-[15px] font-semibold">{fileLabel ? fileLabel : 'Drop the PDF or document here'}</span>
            <span className="text-sm text-muted">PDF, DOC or DOCX, up to 20 MB</span>
            <input
              ref={fileInput}
              type="file"
              accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="sr-only"
              aria-label="Choose the PDF or Word file"
              onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
            />
            <PillButton onClick={() => fileInput.current?.click()}>{fileLabel ? 'Replace file' : 'Choose file'}</PillButton>
          </div>
          <button
            type="button"
            onClick={() => coverInput.current?.click()}
            className="flex aspect-[16/7] w-full cursor-pointer items-center justify-center overflow-hidden rounded-[14px] bg-[#DCE8F7] text-sm font-semibold text-[#124A85]"
            aria-label={coverSrc ? 'Change the cover image' : 'Add a cover image (optional)'}
          >
            {coverSrc ? <img src={coverSrc} alt="" className="size-full object-cover" /> : 'Cover image (optional)'}
          </button>
          <input
            ref={coverInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => pickCover(e.target.files?.[0] ?? null)}
          />
          {coverSrc ? (
            <button
              type="button"
              onClick={() => {
                setCover(null)
                setRemoveCover(true)
              }}
              className="self-start text-sm font-semibold text-[#A30D4C] hover:underline"
            >
              Remove cover
            </button>
          ) : null}
        </div>
      </div>

      {live && !publisher ? (
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          This resource is live. Saving changes takes it off the website until someone with publish rights approves them.
        </p>
      ) : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2.5">
          {live ? (
            <Button onClick={() => void save(null)} disabled={busy}>
              {publisher ? 'Save changes' : 'Submit changes for approval'}
            </Button>
          ) : (
            <>
              <Button onClick={() => void save(publisher ? 'live' : 'awaiting_approval')} disabled={busy}>
                {publisher ? 'Publish to website' : 'Submit for approval'}
              </Button>
              <Button variant="secondary" onClick={() => void save('draft')} disabled={busy}>
                Save draft
              </Button>
            </>
          )}
          {resource ? (
            <Button variant="secondary" onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
          ) : null}
        </div>
        {resource && canTrash(me, resource) ? (
          <PillButton danger big onClick={() => onDelete(resource)} disabled={busy}>
            Delete
          </PillButton>
        ) : null}
      </div>
      {busy ? <p className="text-sm text-muted">Saving…</p> : null}
    </section>
  )
}
