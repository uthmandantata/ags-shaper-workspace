import { useMemo, useState } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { Button, Card, ErrorNote, Modal, Pill, Spinner, friendlyError } from '../../components/ui'
import { RESOURCE_TYPES, type Me, type ResourceType } from '../../lib/access'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import { ConfirmTrash, chipClass } from '../projects/shared'
import PillButton from './PillButton'
import ResourceEditor from './ResourceEditor'
import {
  RESOURCE_COLUMNS,
  STATUS_LABEL,
  TYPE_LABEL,
  TYPE_PLURAL,
  canDeleteForGood,
  canEdit,
  canPublish,
  canTrash,
  daysLeft,
  fileBadge,
  publicUrl,
  typesFor,
  whenLabel,
  type Resource,
} from './shared'

// design/Website.dc.html
// The only part of the public website edited from the workspace. The database decides who sees and changes what
// (website_resources policies and guard_website_resource() in 003_modules.sql, resource_can() in
// 010_website_resources.sql): anything added or changed goes live only when someone with publish rights for that
// type publishes it. Drafts made with the knowledge base's "On website" switch show up here too.

/** The public site's Resources page (the "View Resources page" link in the design) */
const PUBLIC_SITE = 'https://abujaglobalshapers.org'

async function loadResources() {
  // RLS returns what this person may see: live resources, their own, the types they work on, and their trash
  const res = await supabase.from('website_resources').select(RESOURCE_COLUMNS).order('updated_at', { ascending: false })
  return must(res) as unknown as Resource[]
}

const STATUS_TONE = { live: 'green', awaiting_approval: 'amber', draft: 'grey' } as const

export default function Website() {
  const me = useMe()
  const { data, error, loading, reload } = useAsync(loadResources, [])
  const [filter, setFilter] = useState<ResourceType | null>(null)
  // The editor: null = adding a new resource; a resource = editing it. `editorKey` resets the form.
  const [editing, setEditing] = useState<Resource | null>(null)
  const [editorKey, setEditorKey] = useState(0)
  const [trashing, setTrashing] = useState<Resource | null>(null)
  const [purging, setPurging] = useState<Resource | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const canAdd = typesFor(me, null).length > 0

  const view = useMemo(() => {
    const all = data ?? []
    const current = all.filter((r) => !r.deleted_at)
    const trash = all.filter((r) => r.deleted_at).sort((a, b) => (b.deleted_at ?? '').localeCompare(a.deleted_at ?? ''))
    return {
      current,
      trash,
      rows: filter ? current.filter((r) => r.type === filter) : current,
      live: current.filter((r) => r.status === 'live').length,
      waiting: current.filter((r) => r.status === 'awaiting_approval').length,
      drafts: current.filter((r) => r.status === 'draft').length,
    }
  }, [data, filter])

  function openEditor(r: Resource | null) {
    setEditing(r)
    setEditorKey((k) => k + 1)
    setTimeout(() => document.getElementById('resource-editor')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
  }

  async function act(r: Resource, fn: () => PromiseLike<{ error: unknown; count?: number | null }>, done: string) {
    setBusyId(r.id)
    setActionError(null)
    try {
      const { error, count } = await fn()
      if (error) throw error
      if (count === 0) throw new Error("You don't have permission to do that.")
      setNotice(done)
      await reload()
    } catch (e) {
      setActionError(friendlyError(e))
    } finally {
      setBusyId(null)
    }
  }

  const setStatus = (r: Resource, status: Resource['status'], done: string) =>
    act(r, () => supabase.from('website_resources').update({ status }, { count: 'exact' }).eq('id', r.id), done)

  // A live resource comes back from the trash as a draft, so nothing goes back on the website without someone publishing it
  const restore = (r: Resource) =>
    act(
      r,
      () =>
        supabase
          .from('website_resources')
          .update({ deleted_at: null, status: r.status === 'live' ? 'draft' : r.status }, { count: 'exact' })
          .eq('id', r.id),
      r.status === 'live' ? `Restored: ${r.title}, as a draft. Publish it to put it back on the website.` : `Restored: ${r.title}.`,
    )

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-[720px] flex-col gap-1.5">
          <span className="text-[15px] text-muted">Website resources</span>
          <h1 className="text-[40px] leading-none sm:text-5xl">Newsletters and resources</h1>
          <p className="mt-1 text-[17px] leading-normal text-[#3C4C75]">
            Add newsletters, reports and other files to the Resources page of the public website. Nothing else on the site is edited from here.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <a
            href={PUBLIC_SITE}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-full border border-[#B9C6D8] bg-white px-5 text-[15px] font-semibold text-navy hover:bg-page hover:no-underline"
          >
            View Resources page
          </a>
          {canAdd ? <Button onClick={() => openEditor(null)}>Add resource</Button> : null}
        </div>
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? (
        <p role="status" className="flex items-start justify-between gap-3 rounded-2xl border border-[#BFE5CE] bg-[#DDF3E6] px-4 py-3 text-[15px] text-[#0E6B3A]">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer font-semibold hover:underline">
            Dismiss
          </button>
        </p>
      ) : null}
      {actionError ? <ErrorNote>{actionError}</ErrorNote> : null}
      {!data && loading ? <Spinner /> : null}

      {data ? (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat value={view.live} label="live on the Resources page" box="bg-navy text-white" sub="text-[#C9D6EE]" />
            <Stat value={view.waiting} label="waiting for approval" box="bg-magenta text-white" sub="text-[#FCE4EE]" />
            <Stat value={view.drafts} label={view.drafts === 1 ? 'draft' : 'drafts'} box="border border-line bg-white text-navy" sub="text-muted" />
            <Stat value={view.trash.length} label="in the trash" box="border border-line bg-white text-navy" sub="text-muted" />
          </div>

          <div role="group" aria-label="Filter" className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={!filter} onClick={() => setFilter(null)} className={chipClass(!filter)}>
              All ({view.current.length})
            </button>
            {RESOURCE_TYPES.map((t) => (
              <button key={t} type="button" aria-pressed={filter === t} onClick={() => setFilter(t)} className={chipClass(filter === t)}>
                {TYPE_PLURAL[t]}
              </button>
            ))}
          </div>

          {view.rows.length ? (
            <div className="overflow-x-auto">
              <table className="data-table min-w-[860px]">
                <thead>
                  <tr>
                    <th scope="col" className="w-[32%]">
                      Resource
                    </th>
                    <th scope="col" className="w-[14%]">
                      Type
                    </th>
                    <th scope="col" className="w-[18%]">
                      Last updated
                    </th>
                    <th scope="col" className="w-[13%]">
                      Status
                    </th>
                    <th scope="col" className="w-[23%]">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((r) => (
                    <tr key={r.id} className={editing?.id === r.id ? 'bg-[#F6F8FB]' : undefined}>
                      <th scope="row" className="font-semibold">
                        <div className="flex items-center gap-3">
                          <span className="flex-none rounded-md bg-page px-1.5 py-1 text-[11px] font-bold text-navy">{fileBadge(r)}</span>
                          <div className="flex min-w-0 flex-col">
                            {r.file_path ? (
                              <a href={publicUrl(r.file_path)} target="_blank" rel="noopener noreferrer" className="font-semibold text-navy hover:text-blue">
                                {r.title}
                              </a>
                            ) : (
                              <span>{r.title}</span>
                            )}
                            {r.knowledge_file_id ? <span className="text-[13px] font-normal text-muted">From the knowledge base</span> : null}
                          </div>
                        </div>
                      </th>
                      <td>{TYPE_LABEL[r.type]}</td>
                      <td>
                        {(r.updater ?? r.creator)?.full_name ?? 'Unknown'}, {whenLabel(r.updated_at)}
                      </td>
                      <td>
                        <Pill tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Pill>
                      </td>
                      <td>
                        <RowActions
                          me={me}
                          r={r}
                          busy={busyId === r.id}
                          onEdit={() => openEditor(r)}
                          onPublish={() => setStatus(r, 'live', `Published: ${r.title} is on the Resources page.`)}
                          onUnpublish={() => setStatus(r, 'draft', `Unpublished: ${r.title} is off the website and back to a draft.`)}
                          onSubmit={() => setStatus(r, 'awaiting_approval', `Submitted: ${r.title} is waiting for approval.`)}
                          onDelete={() => setTrashing(r)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Card>
              <p className="text-[15px] text-muted">{filter ? `No ${TYPE_PLURAL[filter].toLowerCase()} yet.` : 'No resources yet.'}</p>
            </Card>
          )}

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            {canAdd || editing ? (
              <div className="min-w-0 xl:col-span-2">
                <ResourceEditor
                  key={editorKey}
                  resource={editing}
                  onSaved={(message) => {
                    setNotice(message)
                    setEditing(null)
                    setEditorKey((k) => k + 1)
                    void reload()
                  }}
                  onCancel={() => openEditor(null)}
                  onDelete={(r) => setTrashing(r)}
                />
              </div>
            ) : null}
            <Card className="h-fit">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[26px]">Trash</h2>
                <span className="text-sm text-muted">Kept 30 days</span>
              </div>
              {view.trash.length ? (
                <ul className="flex flex-col">
                  {view.trash.map((r) => (
                    <li key={r.id} className="flex flex-col gap-2 border-t border-[#E1E7EF] py-3">
                      <span className="text-[15px] font-semibold">{r.title}</span>
                      <span className="text-sm text-muted">
                        Deleted by {r.deleter?.full_name ?? 'Unknown'} · {daysLeft(r.deleted_at!)} {daysLeft(r.deleted_at!) === 1 ? 'day' : 'days'} left
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {canTrash(me, r) ? (
                          <PillButton onClick={() => void restore(r)} disabled={busyId === r.id}>
                            Restore
                          </PillButton>
                        ) : null}
                        {canDeleteForGood(me) ? (
                          <PillButton danger onClick={() => setPurging(r)} disabled={busyId === r.id}>
                            Delete for good
                          </PillButton>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="border-t border-[#E1E7EF] pt-3 text-[15px] text-muted">Nothing in the trash.</p>
              )}
            </Card>
          </div>
        </>
      ) : null}

      <ConfirmTrash
        open={!!trashing}
        what={trashing ? `“${trashing.title}”` : 'resource'}
        table="website_resources"
        id={trashing?.id ?? null}
        onClose={() => setTrashing(null)}
        onDone={() => {
          if (trashing && editing?.id === trashing.id) openEditor(null)
          setNotice(trashing?.status === 'live' ? `Deleted: ${trashing.title} is off the website and in the trash.` : `Deleted: ${trashing?.title ?? ''} is in the trash.`)
          void reload()
        }}
      />
      {purging ? (
        <DeleteForGood
          r={purging}
          onClose={() => setPurging(null)}
          onDone={() => {
            setNotice(`Deleted for good: ${purging.title}.`)
            void reload()
          }}
        />
      ) : null}
    </div>
  )
}

function Stat({ value, label, box, sub }: { value: number; label: string; box: string; sub: string }) {
  return (
    <div className={`flex flex-col gap-1 rounded-card p-5 ${box}`}>
      <span className="font-heading text-[40px] leading-none">{value}</span>
      <span className={`text-sm ${sub}`}>{label}</span>
    </div>
  )
}

/** Edit, Publish or Unpublish (Submit for approval without publish rights), and Delete */
function RowActions({
  me,
  r,
  busy,
  onEdit,
  onPublish,
  onUnpublish,
  onSubmit,
  onDelete,
}: {
  me: Me
  r: Resource
  busy: boolean
  onEdit: () => void
  onPublish: () => void
  onUnpublish: () => void
  onSubmit: () => void
  onDelete: () => void
}) {
  const edit = canEdit(me, r)
  const publish = canPublish(me, r.type)
  const actions = []
  if (edit) actions.push(<PillButton key="edit" onClick={onEdit} disabled={busy}>Edit</PillButton>)
  if (publish && r.status === 'live')
    actions.push(<PillButton key="unpublish" onClick={onUnpublish} disabled={busy}>Unpublish</PillButton>)
  else if (publish)
    actions.push(
      <PillButton key="publish" onClick={onPublish} disabled={busy || !r.file_path} title={r.file_path ? undefined : 'Add the file before publishing'}>
        Publish
      </PillButton>,
    )
  else if (edit && r.status === 'draft')
    actions.push(
      <PillButton key="submit" onClick={onSubmit} disabled={busy || !r.file_path} title={r.file_path ? undefined : 'Add the file before submitting'}>
        Submit for approval
      </PillButton>,
    )
  if (canTrash(me, r))
    actions.push(
      <PillButton key="delete" danger onClick={onDelete} disabled={busy}>
        Delete
      </PillButton>,
    )
  return actions.length ? <div className="flex flex-wrap gap-2">{actions}</div> : <span className="text-sm text-muted">View only</span>
}

/** Super admins only: removes the resource and its files for good */
function DeleteForGood({ r, onClose, onDone }: { r: Resource; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      const { error, count } = await supabase.from('website_resources').delete({ count: 'exact' }).eq('id', r.id)
      if (error) throw error
      if (count === 0) throw new Error("You don't have permission to do that.")
      // The files themselves (the demo data's "demo/" paths have none behind them)
      const paths = [r.file_path, r.cover_path].filter((p): p is string => !!p && !p.startsWith('demo/'))
      if (paths.length) await supabase.storage.from('resources').remove(paths)
      onDone()
      onClose()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`Delete “${r.title}” for good?`} open onClose={onClose}>
      <p className="text-[15px] leading-normal text-[#3C4C75]">
        The resource and its file are removed permanently. This can’t be undone.
        {r.knowledge_file_id ? ' The original file stays in the knowledge base.' : ''}
      </p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={confirm} disabled={busy}>
          {busy ? 'Deleting…' : 'Delete for good'}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Modal>
  )
}
