import { useMemo, useState } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { Button, Card, ErrorNote, Pill, Spinner, friendlyError } from '../../components/ui'
import { can, canApproveKnowledge, isCurrentShaper, resourceCan, websiteTypesFor, type Me } from '../../lib/access'
import { dayMonthYear } from '../../lib/dates'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import { ConfirmTrash, LinkButton } from '../projects/shared'
import GuideModal from './GuideModal'
import {
  FILE_COLUMNS,
  TYPE_BADGE,
  canGoOnWebsite,
  formatSize,
  openKnowledgeFile,
  type Folder,
  type Guide,
  type KnowledgeFile,
  type LinkedResource,
} from './shared'
import UploadForm from './UploadForm'
import { TurnOffModal, TurnOnModal } from './WebsiteSwitch'

// design/Knowledge.dc.html
// The database decides who reads and changes what (knowledge_folders, knowledge_files and knowledge_guides policies
// in 003_modules.sql, the knowledge bucket in 005_storage.sql, 008_knowledge.sql and 009_knowledge_approvers.sql).
// Everyone with a role reads approved files. Shapers' uploads wait for an admin, the Secretariat or the Communications
// lead or co-lead to approve them. Communications, admins and super admins add files to the website as drafts.

/** How many files "Recently added" shows before "Show all files" */
const RECENT = 10

async function loadKnowledge() {
  const [folders, files, guides, resources] = await Promise.all([
    supabase.from('knowledge_folders').select('id, slug, name, description, sort_order').is('deleted_at', null).order('sort_order'),
    supabase.from('knowledge_files').select(FILE_COLUMNS).is('deleted_at', null).order('created_at', { ascending: false }),
    supabase.from('knowledge_guides').select('id, slug, title, body, sort_order').is('deleted_at', null).order('sort_order'),
    // Only the resources this person can see: live ones for everyone, drafts for the people who work on them
    supabase
      .from('website_resources')
      .select('id, knowledge_file_id, status, type')
      .not('knowledge_file_id', 'is', null)
      .is('deleted_at', null),
  ])
  return {
    folders: must(folders) as Folder[],
    files: must(files) as unknown as KnowledgeFile[],
    guides: must(guides) as Guide[],
    resources: must(resources) as LinkedResource[],
  }
}

/** Delete moves a file to the trash: people with delete rights, or the uploader while it waits for approval */
const canTrash = (me: Me, f: KnowledgeFile) =>
  can(me, 'knowledge', 'delete') || (f.status === 'pending' && f.uploaded_by === me.profileId && isCurrentShaper(me))

const norm = (s: string | null | undefined) => (s ?? '').toLocaleLowerCase()

const TILE_STYLES = [
  { box: 'bg-navy text-white', sub: 'text-[#C9D6EE]' },
  { box: 'bg-blue text-white', sub: 'text-[#DCE8F7]' },
]
const PLAIN_TILE = { box: 'border border-line bg-white text-navy', sub: 'text-muted' }

export default function Knowledge() {
  const me = useMe()
  const { data, error, loading, reload } = useAsync(loadKnowledge, [])
  const [query, setQuery] = useState('')
  const [folderId, setFolderId] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [guide, setGuide] = useState<Guide | null>(null)
  const [turnOn, setTurnOn] = useState<KnowledgeFile | null>(null)
  const [turnOff, setTurnOff] = useState<{ file: KnowledgeFile; resource: LinkedResource } | null>(null)
  const [trash, setTrash] = useState<KnowledgeFile | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const canUpload = isCurrentShaper(me) && can(me, 'knowledge', 'add')
  const canApprove = isCurrentShaper(me) && canApproveKnowledge(me)
  const websiteTypes = websiteTypesFor(me)
  const q = norm(query.trim())
  const myId = me.profileId

  const view = useMemo(() => {
    if (!data) return null
    const folderById = new Map(data.folders.map((f) => [f.id, f]))
    const resourceByFile = new Map(data.resources.map((r) => [r.knowledge_file_id, r]))
    const approved = data.files.filter((f) => f.status === 'approved')
    const counts = new Map<string, number>()
    for (const f of approved) counts.set(f.folder_id, (counts.get(f.folder_id) ?? 0) + 1)

    // The table: approved files, plus your own uploads that are still waiting
    let listed = data.files.filter((f) => f.status === 'approved' || f.uploaded_by === myId)
    if (folderId) listed = listed.filter((f) => f.folder_id === folderId)
    if (q)
      listed = listed.filter((f) =>
        [f.title, f.description, folderById.get(f.folder_id)?.name, f.uploader?.full_name, TYPE_BADGE[f.file_type]].some((s) => norm(s).includes(q)),
      )
    const guides = q ? data.guides.filter((g) => norm(g.title).includes(q) || norm(g.body).includes(q)) : data.guides
    const pending = data.files.filter((f) => f.status === 'pending')
    return {
      folderById,
      resourceByFile,
      counts,
      // "Resources" holds newsletters for the website; the design shows the six library folders as tiles
      tiles: data.folders.filter((f) => f.slug !== 'resources'),
      listed,
      guides,
      pending,
    }
  }, [data, folderId, q, myId])

  const filtered = !!folderId || !!q
  const rows = view ? (filtered || showAll ? view.listed : view.listed.slice(0, RECENT)) : []
  const heading = q ? 'Search results' : folderId ? (view?.folderById.get(folderId)?.name ?? 'Files') : showAll ? 'All files' : 'Recently added'

  function pickFolder(id: string) {
    setFolderId((cur) => (cur === id ? null : id))
    document.getElementById('files')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function act(id: string, fn: () => Promise<void>, done: string) {
    setBusyId(id)
    setActionError(null)
    try {
      await fn()
      setNotice(done)
      await reload()
    } catch (e) {
      setActionError(friendlyError(e))
    } finally {
      setBusyId(null)
    }
  }

  const approve = (f: KnowledgeFile) =>
    act(
      f.id,
      async () => {
        const { count, error } = await supabase.from('knowledge_files').update({ status: 'approved' }, { count: 'exact' }).eq('id', f.id)
        if (error) throw error
        if (count === 0) throw new Error("You don't have permission to do that.")
      },
      `Approved: ${f.title}. Every Shaper can see it now.`,
    )

  const decline = (f: KnowledgeFile) =>
    act(
      f.id,
      async () => {
        const { error } = await supabase.rpc('decline_knowledge_file', { p_file: f.id })
        if (error) throw error
      },
      `Declined: ${f.title}. It's in the trash for 30 days.`,
    )

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-[720px] flex-col gap-1.5">
          <span className="text-[15px] text-muted">Knowledge base</span>
          <h1 className="text-[40px] leading-none sm:text-5xl">Everything the hub knows</h1>
          <p className="mt-1 text-[17px] leading-normal text-[#3C4C75]">
            One shared library, owned by the hub. Templates, reports, brand files and policies stay here when people move on.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <label className="flex min-h-11 w-[280px] max-w-full items-center gap-2 rounded-full border border-[#B9C6D8] bg-white px-[18px] focus-within:border-blue focus-within:ring-2 focus-within:ring-blue/20">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search files and guides"
              aria-label="Search files and guides"
              className="min-w-0 flex-1 border-0 bg-transparent text-[15px] text-navy outline-none"
            />
          </label>
          {canUpload ? <Button onClick={() => setUploading(true)}>Upload file</Button> : null}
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

      {data && view ? (
        <>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="xl:col-span-2">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {view.tiles.map((f, i) => {
                  const style = TILE_STYLES[i] ?? PLAIN_TILE
                  const n = view.counts.get(f.id) ?? 0
                  const active = folderId === f.id
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => pickFolder(f.id)}
                      aria-pressed={active}
                      className={`flex min-h-[130px] cursor-pointer flex-col gap-2 rounded-card p-[22px] text-left ${style.box} ${active ? 'ring-4 ring-magenta/60' : ''}`}
                    >
                      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                        <path d="M3 6h6l2 2h10v12H3z" />
                      </svg>
                      <span className="font-heading text-[26px] leading-tight">{f.name}</span>
                      {f.description ? <span className={`text-[15px] ${style.sub}`}>{f.description}</span> : null}
                      <span className={`mt-auto text-sm font-semibold ${style.sub}`}>
                        {n} {n === 1 ? 'file' : 'files'}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
            <Card>
              <h2 className="text-[26px]">Start here</h2>
              <p className="text-[15px] leading-normal text-[#3C4C75]">Short how-tos for the jobs every Shaper does.</p>
              {view.guides.length ? (
                <ul className="flex flex-col">
                  {view.guides.map((g) => (
                    <li key={g.id}>
                      <button
                        type="button"
                        onClick={() => setGuide(g)}
                        className="flex w-full cursor-pointer items-center justify-between gap-2.5 border-t border-[#E1E7EF] py-3 text-left text-[15px] font-semibold text-navy hover:underline"
                      >
                        <span>{g.title}</span>
                        <span aria-hidden="true" className="text-blue">
                          ›
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="border-t border-[#E1E7EF] pt-3 text-[15px] text-muted">{q ? 'No guides match your search.' : 'No guides yet.'}</p>
              )}
            </Card>
          </div>

          {canApprove && view.pending.length ? (
            <Card>
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-[26px]">Waiting for approval</h2>
                <Pill tone="amber">{view.pending.length}</Pill>
              </div>
              <p className="text-[15px] leading-normal text-[#3C4C75]">
                Shapers’ uploads show here first. Approve them to add them to the library, or decline to move them to the trash.
              </p>
              <ul className="flex flex-col">
                {view.pending.map((f) => {
                  const mine = f.uploaded_by === me.profileId
                  return (
                    <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E1E7EF] py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <TypeBadge file={f} />
                        <div className="flex min-w-0 flex-col">
                          <span className="font-semibold">{f.title}</span>
                          <span className="text-sm text-muted">
                            {[view.folderById.get(f.folder_id)?.name, f.uploader?.full_name ?? 'Unknown', dayMonthYear(f.created_at), formatSize(f.size_bytes)]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button variant="secondary" onClick={() => void openKnowledgeFile(f.file_path)}>
                          Open
                        </Button>
                        {mine ? (
                          <span className="text-sm text-muted">Another approver approves your own upload.</span>
                        ) : (
                          <>
                            <Button onClick={() => void approve(f)} disabled={busyId === f.id}>
                              Approve
                            </Button>
                            <Button variant="secondary" onClick={() => void decline(f)} disabled={busyId === f.id}>
                              Decline
                            </Button>
                          </>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </Card>
          ) : null}

          <div id="files" className="flex scroll-mt-6 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[26px]">{heading}</h2>
              {filtered ? (
                <LinkButton
                  onClick={() => {
                    setFolderId(null)
                    setQuery('')
                  }}
                >
                  Clear filter
                </LinkButton>
              ) : view.listed.length > RECENT ? (
                <LinkButton onClick={() => setShowAll((s) => !s)}>{showAll ? 'Show recent files' : `Show all ${view.listed.length} files`}</LinkButton>
              ) : null}
            </div>
            {rows.length ? (
              <div className="overflow-x-auto">
                <table className="data-table min-w-[860px]">
                  <thead>
                    <tr>
                      <th scope="col" className="w-[30%]">
                        File
                      </th>
                      <th scope="col" className="w-[15%]">
                        Folder
                      </th>
                      <th scope="col" className="w-[17%]">
                        Added by
                      </th>
                      <th scope="col" className="w-[12%]">
                        Date
                      </th>
                      <th scope="col" className="w-[16%]">
                        Visibility
                      </th>
                      <th scope="col" className="w-[10%]">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((f) => (
                      <tr key={f.id}>
                        <th scope="row" className="font-semibold">
                          <div className="flex items-center gap-3">
                            <TypeBadge file={f} />
                            <button
                              type="button"
                              onClick={() => void openKnowledgeFile(f.file_path)}
                              className="cursor-pointer text-left font-semibold text-navy hover:text-blue hover:underline"
                            >
                              {f.title}
                            </button>
                          </div>
                        </th>
                        <td>{view.folderById.get(f.folder_id)?.name ?? ''}</td>
                        <td>{f.uploader?.full_name ?? 'Unknown'}</td>
                        <td className="text-muted">{dayMonthYear(f.created_at)}</td>
                        <td>
                          <Visibility
                            me={me}
                            file={f}
                            resource={view.resourceByFile.get(f.id)}
                            websiteTypes={websiteTypes}
                            onTurnOn={() => setTurnOn(f)}
                            onTurnOff={(resource) => setTurnOff({ file: f, resource })}
                          />
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-x-3">
                            <LinkButton onClick={() => void openKnowledgeFile(f.file_path)} label={`Download ${f.title}`}>
                              Download
                            </LinkButton>
                            {canTrash(me, f) ? (
                              <LinkButton danger onClick={() => setTrash(f)} label={`Delete ${f.title}`}>
                                Delete
                              </LinkButton>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Card>
                <p className="text-[15px] text-muted">
                  {q ? 'No files match your search.' : folderId ? 'No files in this folder yet.' : 'No files yet.'}
                </p>
              </Card>
            )}
            <p className="text-sm text-muted">
              {websiteTypes.length
                ? 'Turning on “On website” adds the file to Website resources as a draft. It appears on the public Resources page once someone with publish rights puts it live.'
                : 'Files marked On website appear on the public Resources page.'}
            </p>
          </div>
        </>
      ) : null}

      {uploading && data ? (
        <UploadForm
          open
          folders={data.folders}
          defaultFolderId={folderId}
          onClose={() => setUploading(false)}
          onUploaded={(status, title) => {
            setNotice(status === 'pending' ? `Uploaded: ${title}. It's waiting for approval.` : `Uploaded: ${title}.`)
            void reload()
          }}
        />
      ) : null}
      {guide ? <GuideModal guide={guide} canEdit={can(me, 'knowledge', 'update')} onClose={() => setGuide(null)} onSaved={() => void reload()} /> : null}
      {turnOn ? (
        <TurnOnModal
          file={turnOn}
          folder={view?.folderById.get(turnOn.folder_id)}
          types={websiteTypes}
          onClose={() => setTurnOn(null)}
          onDone={(title) => {
            setNotice(`${title} is in Website resources as a draft. It goes live once someone with publish rights approves it.`)
            void reload()
          }}
        />
      ) : null}
      {turnOff ? (
        <TurnOffModal
          file={turnOff.file}
          resource={turnOff.resource}
          onClose={() => setTurnOff(null)}
          onDone={() => {
            setNotice(`${turnOff.file.title} is off the website. The website resource is in the trash for 30 days.`)
            void reload()
          }}
        />
      ) : null}
      <ConfirmTrash
        open={!!trash}
        what={trash ? `“${trash.title}”` : 'file'}
        table="knowledge_files"
        id={trash?.id ?? null}
        onClose={() => setTrash(null)}
        onDone={() => void reload()}
      />
    </div>
  )
}

function TypeBadge({ file }: { file: KnowledgeFile }) {
  return <span className="flex-none rounded-md bg-page px-1.5 py-1 text-[11px] font-bold text-navy">{TYPE_BADGE[file.file_type]}</span>
}

const RESOURCE_STATE: Record<LinkedResource['status'], string> = {
  live: 'On website',
  awaiting_approval: 'Website: awaiting approval',
  draft: 'Website: draft',
}

/** The Visibility column: a switch for people who can put files on the website, a label for everyone else */
function Visibility({
  me,
  file,
  resource,
  websiteTypes,
  onTurnOn,
  onTurnOff,
}: {
  me: Me
  file: KnowledgeFile
  resource: LinkedResource | undefined
  websiteTypes: ReturnType<typeof websiteTypesFor>
  onTurnOn: () => void
  onTurnOff: (r: LinkedResource) => void
}) {
  if (file.status === 'pending') return <Pill tone="amber">Waiting for approval</Pill>
  const label = resource ? RESOURCE_STATE[resource.status] : 'Internal'
  if (!websiteTypes.length) return <span className="text-sm">{label}</span>

  const allowed = resource ? resourceCan(me, resource.type, 'publish') : canGoOnWebsite(file)
  const why = resource
    ? allowed
      ? undefined
      : "Your role can't take this type of resource off the website"
    : allowed
      ? undefined
      : 'Only PDF and Word files can go on the website'
  return (
    <label className={`flex items-center gap-2 text-sm ${allowed ? 'cursor-pointer' : 'text-muted'}`} title={why}>
      <input
        type="checkbox"
        checked={!!resource}
        disabled={!allowed}
        onChange={() => (resource ? onTurnOff(resource) : onTurnOn())}
        className="size-[18px] flex-none accent-magenta"
      />
      {label}
    </label>
  )
}
