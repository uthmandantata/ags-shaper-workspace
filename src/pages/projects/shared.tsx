import { useState } from 'react'
import { Button, ErrorNote, Modal, friendlyError } from '../../components/ui'
import type { Committee } from '../../lib/access'
import { supabase } from '../../lib/supabase'

// Pieces shared by the project board, the project page and the impact page.

export type Person = { id: string; full_name: string; photo_path: string | null }

/** Current Shapers, for owner, team and assignee pickers */
export async function loadPeople(): Promise<Person[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, photo_path')
    .is('deleted_at', null)
    .in('workspace_role', ['super_admin', 'admin', 'shaper'])
    .order('full_name')
  if (error) throw error
  return (data ?? []) as Person[]
}

export async function loadCommittees(): Promise<Committee[]> {
  const { data, error } = await supabase.from('committees').select('id, slug, name, sort_order').is('deleted_at', null).order('sort_order')
  if (error) throw error
  return (data ?? []) as Committee[]
}

type TrashTable =
  | 'projects' | 'project_updates' | 'tasks' | 'impact_measures' | 'events' | 'meetings' | 'meeting_decisions'
  | 'knowledge_files' | 'website_resources' | 'partners' | 'partner_interactions' | 'applicants'

/** Deleting moves a row to the trash for 30 days (the database checks who may) */
export async function moveToTrash(table: TrashTable, id: string): Promise<void> {
  // No select() here: some trashed rows are no longer readable by the person who trashed them
  const { count, error } = await supabase.from(table).update({ deleted_at: new Date().toISOString() }, { count: 'exact' }).eq('id', id)
  if (error) throw error
  if (count === 0) throw new Error("You don't have permission to do that.")
}

/** Asks before moving something to the trash, and shows the error if the database refuses */
export function ConfirmTrash({
  open,
  what,
  table,
  id,
  onClose,
  onDone,
}: {
  open: boolean
  what: string
  table: TrashTable
  id: string | null
  onClose: () => void
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function confirm() {
    if (!id) return
    setBusy(true)
    setError(null)
    try {
      await moveToTrash(table, id)
      onDone()
      onClose()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`Delete ${what}?`} open={open} onClose={onClose}>
      <p className="text-[15px] leading-normal text-[#3C4C75]">
        It goes to the trash for 30 days and can be restored from there. After that it is deleted for good.
      </p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={confirm} disabled={busy}>
          {busy ? 'Deleting…' : 'Move to trash'}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Modal>
  )
}

/** Small text button used for edit and delete next to items */
export function LinkButton({ onClick, children, danger = false, label }: { onClick: () => void; children: string; danger?: boolean; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`min-h-8 cursor-pointer text-sm font-semibold hover:underline ${danger ? 'text-[#A30D4C]' : 'text-blue hover:text-navy'}`}
    >
      {children}
    </button>
  )
}

export const chipClass = (active: boolean) =>
  `inline-flex min-h-10 cursor-pointer items-center rounded-full border px-4 text-[15px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
    active ? 'border-navy bg-navy text-white' : 'border-[#B9C6D8] bg-white text-navy hover:bg-page'
  }`

export const selectClass =
  'min-h-11 w-full cursor-pointer rounded-[14px] border border-[#B9C6D8] bg-white px-3 text-[15px] text-navy outline-none focus:border-blue focus:ring-2 focus:ring-blue/20'
