import { isSuperAdmin, resourceCan, RESOURCE_TYPES, type Me, type ResourceType } from '../../lib/access'
import { addDays, HUB_TIME_ZONE, shortDayMonth, todayIso } from '../../lib/dates'
import { supabase } from '../../lib/supabase'

// Types, rights and helpers for the Website resources page (design/Website.dc.html).
// The rights below mirror the website_resources policies in 003_modules.sql and resource_can() in
// 010_website_resources.sql. They only decide which buttons show; the database enforces them.

export type ResourceStatus = 'draft' | 'awaiting_approval' | 'live'

export type Resource = {
  id: string
  type: ResourceType
  title: string
  description: string | null
  file_path: string | null
  file_type: 'pdf' | 'doc' | 'docx' | null
  cover_path: string | null
  status: ResourceStatus
  knowledge_file_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
  creator: { full_name: string } | null
  updater: { full_name: string } | null
  deleter: { full_name: string } | null
}

export const RESOURCE_COLUMNS =
  'id, type, title, description, file_path, file_type, cover_path, status, knowledge_file_id, created_by, created_at, updated_at, deleted_at, ' +
  'creator:profiles!website_resources_created_by_fkey(full_name), updater:profiles!website_resources_updated_by_fkey(full_name), ' +
  'deleter:profiles!website_resources_deleted_by_fkey(full_name)'

/** "Newsletter", as in the table's Type column */
export const TYPE_LABEL: Record<ResourceType, string> = {
  newsletter: 'Newsletter',
  project_report: 'Project report',
  annual_report: 'Annual report',
  other: 'Other resource',
}

/** "Newsletters", for the filter buttons */
export const TYPE_PLURAL: Record<ResourceType, string> = {
  newsletter: 'Newsletters',
  project_report: 'Project reports',
  annual_report: 'Annual reports',
  other: 'Other resources',
}

export const STATUS_LABEL: Record<ResourceStatus, string> = {
  live: 'Live',
  awaiting_approval: 'Awaiting approval',
  draft: 'Draft',
}

/** The files the public resources bucket takes (005_storage.sql) */
export const RESOURCE_FILE_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
export const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const MAX_FILE_BYTES = 20 * 1024 * 1024
export const MAX_COVER_BYTES = 5 * 1024 * 1024

const isMine = (me: Me, r: Pick<Resource, 'created_by'>) => !!r.created_by && r.created_by === me.profileId

/** resources_update: can this person change this resource? */
export function canEdit(me: Me, r: Pick<Resource, 'type' | 'status' | 'created_by'>): boolean {
  return (
    resourceCan(me, r.type, 'update') ||
    resourceCan(me, r.type, 'publish') ||
    resourceCan(me, r.type, 'delete') ||
    (isMine(me, r) && r.status !== 'live' && resourceCan(me, r.type, 'add'))
  )
}

/** can_trash() for website_resources: delete rights for the type, or your own resource before it goes live */
export function canTrash(me: Me, r: Pick<Resource, 'type' | 'status' | 'created_by'>): boolean {
  return resourceCan(me, r.type, 'delete') || (isMine(me, r) && r.status !== 'live')
}

export const canPublish = (me: Me, type: ResourceType) => resourceCan(me, type, 'publish')

/** Only super admins delete for good (resources_delete in 003) */
export const canDeleteForGood = isSuperAdmin

/** The types this person can pick when adding a resource, or when changing the type of one they edit */
export function typesFor(me: Me, r: Pick<Resource, 'type' | 'status' | 'created_by'> | null): ResourceType[] {
  if (!r) return RESOURCE_TYPES.filter((t) => resourceCan(me, t, 'add'))
  return RESOURCE_TYPES.filter((t) => t === r.type || canEdit(me, { ...r, type: t }))
}

export const fileBadge = (r: Pick<Resource, 'file_type'>) => (r.file_type === 'pdf' ? 'PDF' : r.file_type ? 'DOC' : 'NO FILE')

/** The address of a file in the public resources bucket */
export const publicUrl = (path: string) => supabase.storage.from('resources').getPublicUrl(path).data.publicUrl

/** "Today", "Yesterday" or "3 Dec", in Abuja time */
export function whenLabel(ts: string): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: HUB_TIME_ZONE }).format(new Date(ts))
  const today = todayIso()
  if (day === today) return 'Today'
  if (day === addDays(today, -1)) return 'Yesterday'
  return shortDayMonth(ts)
}

/** Whole days left before the trash empties itself (30 days after deleting) */
export function daysLeft(deletedAt: string): number {
  const left = 30 - Math.floor((Date.now() - new Date(deletedAt).getTime()) / 86_400_000)
  return Math.max(0, left)
}
