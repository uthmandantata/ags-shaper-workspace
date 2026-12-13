import type { ResourceType } from '../../lib/access'
import { supabase } from '../../lib/supabase'

// Types and helpers shared by the knowledge base page and its forms (design/Knowledge.dc.html).

export type Folder = { id: string; slug: string; name: string; description: string | null; sort_order: number }

export type FileType = 'pdf' | 'doc' | 'xls' | 'ppt' | 'zip' | 'image' | 'other'

export type KnowledgeFile = {
  id: string
  folder_id: string
  title: string
  description: string | null
  file_path: string
  file_type: FileType
  size_bytes: number | null
  status: 'pending' | 'approved'
  uploaded_by: string | null
  created_at: string
  uploader: { full_name: string } | null
}

export const FILE_COLUMNS =
  'id, folder_id, title, description, file_path, file_type, size_bytes, status, uploaded_by, created_at, uploader:profiles!knowledge_files_uploaded_by_fkey(full_name)'

export type Guide = { id: string; slug: string; title: string; body: string; sort_order: number }

/** The website resource made from a knowledge file (only the ones this person can see) */
export type LinkedResource = { id: string; knowledge_file_id: string; status: 'draft' | 'awaiting_approval' | 'live'; type: ResourceType }

/** The badge in the file column: PDF, DOC, XLS... */
export const TYPE_BADGE: Record<FileType, string> = {
  pdf: 'PDF',
  doc: 'DOC',
  xls: 'XLS',
  ppt: 'PPT',
  zip: 'ZIP',
  image: 'IMG',
  other: 'FILE',
}

export const RESOURCE_TYPE_LABEL: Record<ResourceType, string> = {
  newsletter: 'Newsletter',
  project_report: 'Project report',
  annual_report: 'Annual impact report',
  other: 'Other',
}

/** Largest file the knowledge bucket takes (005_storage.sql) */
export const MAX_KNOWLEDGE_BYTES = 50 * 1024 * 1024
/** Largest file the public resources bucket takes (005_storage.sql) */
export const MAX_RESOURCE_BYTES = 20 * 1024 * 1024

export const extensionOf = (name: string) => name.match(/\.([A-Za-z0-9]+)$/)?.[1]?.toLowerCase() ?? ''

export function fileTypeFromName(name: string): FileType {
  const ext = extensionOf(name)
  if (ext === 'pdf') return 'pdf'
  if (['doc', 'docx', 'odt', 'rtf'].includes(ext)) return 'doc'
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'xls'
  if (['ppt', 'pptx', 'odp', 'key'].includes(ext)) return 'ppt'
  if (['zip', 'rar', '7z'].includes(ext)) return 'zip'
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'image'
  return 'other'
}

/** Only PDF and Word files can go on the public website (the resources bucket in 005_storage.sql) */
export const WEBSITE_CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
export const canGoOnWebsite = (f: KnowledgeFile) => extensionOf(f.file_path) in WEBSITE_CONTENT_TYPES

/** "Project budget template" from "project-budget_template.xlsx" */
export function titleFromFileName(name: string): string {
  const base = name.replace(/\.[A-Za-z0-9]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return base ? base[0].toUpperCase() + base.slice(1) : ''
}

/** A storage path in the person's own folder, with a random part so names never clash */
export function storagePath(profileId: string, fileName: string): string {
  const safe = fileName.replace(/[^\w.-]+/g, '-').slice(-80)
  return `${profileId}/${crypto.randomUUID()}-${safe}`
}

export function formatSize(bytes: number | null): string {
  if (bytes == null) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Opens a knowledge file in a new tab, through a short-lived link (the bucket is private) */
export async function openKnowledgeFile(path: string) {
  const win = window.open('', '_blank')
  const { data, error } = await supabase.storage.from('knowledge').createSignedUrl(path, 300)
  if (error || !data?.signedUrl) {
    win?.close()
    alert("That file couldn't be opened. It may have been removed, or you may not have access to it.")
    return
  }
  if (win) win.location.href = data.signedUrl
  else window.location.href = data.signedUrl
}
