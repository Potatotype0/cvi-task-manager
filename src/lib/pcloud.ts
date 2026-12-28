/**
 * pCloud, from inside the app, through ONE company connection (0021_pcloud_company.sql).
 *
 *   * The admin connects once: pCloud's sign-in opens in a popup (public/pcloud-callback.html hands the
 *     key back) and the key goes straight to the database, where only the `pcloud` Edge Function can
 *     read it. Nobody else ever signs in to pCloud.
 *   * Everyone browses and downloads through that function, inside the admin's top folder.
 *
 * Setting needed for the admin's sign-in: VITE_PCLOUD_APP_KEY (https://docs.pcloud.com/my_apps/,
 * redirect URI = redirectUri()).
 */
import { supabase } from '@/lib/supabase'
import type { ProjectFolder } from '@/lib/types'
import type { KnownProject, SectionKey } from '../../supabase/functions/_shared/namerCore'
import { fileExt } from '../../supabase/functions/_shared/pcloudCore'

export { fileExt }
const APP_KEY = (import.meta.env.VITE_PCLOUD_APP_KEY as string | undefined) ?? ''
export const pcloudConfigured = Boolean(APP_KEY)

const DRIVE_KEY = 'cvi-pcloud-drive'
/** The Edge Function's name in Supabase (the dashboard named it swift-api; the code is supabase/functions/pcloud). */
const FUNCTION_NAME = (import.meta.env.VITE_PCLOUD_FUNCTION as string | undefined) || 'swift-api'

export interface PcloudFolder { id: number; name: string }
export interface PcloudFile { id: number; name: string; ext: string; size: number; modified: string | null }
export interface PcloudListing { id: number; name: string; parentId: number | null; atStart?: boolean; path?: string; folders: PcloudFolder[]; files: PcloudFile[] }
export interface PcloudStatus {
  connected: boolean; top_folder_id: number; top_path: string | null
  /** The top folder as a pCloud path ('/' = all of it). */
  top_cloud_path: string | null
  /** When the whole tree was last read into the copy (search needs it). */
  indexed_at: string | null
  connected_at: string | null
}
/** One row of the copy of the pCloud tree (0023). */
export interface PcloudItem { kind: 'folder' | 'file'; item_id: number; parent_id: number | null; name: string; ext: string; size: number; modified: string | null; path: string }

export const redirectUri = () => `${location.origin}/pcloud-callback.html`

/** Where pCloud Drive is mounted on the office PCs (the P: drive). */
export const getDrive = () => localStorage.getItem(DRIVE_KEY) || 'P:'
export const normDrive = (d: string) => {
  const v = d.trim().replace(/[\\/]+$/, '')
  return v.length === 1 ? `${v.toUpperCase()}:` : v
}
export const setDrive = (d: string) => { const v = normDrive(d); if (v) localStorage.setItem(DRIVE_KEY, v) }

/** "/Meow City/03 Design" → "P:\Meow City\03 Design". */
export function toWinPath(path: string, drive = getDrive()) {
  const rest = path.replace(/\//g, '\\').replace(/^\\+/, '')
  return rest ? `${drive}\\${rest}` : `${drive}\\`
}

/** A base like "P:" or "P:\Projects" plus folder names → "P:\Projects\Meow City\03 Design". */
export function joinWin(base: string, names: string[]) {
  const b = base.replace(/[\\/]+$/, '')
  return names.length ? `${b}\\${names.join('\\')}` : (/^[A-Za-z]:$/.test(b) ? `${b}\\` : b)
}

/** The folder in pCloud's website, for people who have their own pCloud sign-in. */
export const webUrl = (folderId: number) => `https://my.pcloud.com/#page=filemanager&folder=${folderId}`

/** 1536 → "1.5 KB". */
export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = bytes / 1024, u = 0
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++ }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[u]}`
}

export type FileKind = 'revit' | 'cad' | '3d' | 'design' | 'pdf' | 'slides' | 'sheet' | 'doc' | 'image' | 'video' | 'archive' | 'other'
const KINDS: Record<Exclude<FileKind, 'other'>, string[]> = {
  revit: ['rvt', 'rfa', 'rte', 'rft', 'rvg'],
  cad: ['dwg', 'dxf', 'dgn', 'dwf', 'dwfx', 'ctb', 'stb', 'pc3'],
  '3d': ['blend', 'fbx', 'obj', 'skp', '3dm', 'max', '3ds', 'ifc', 'nwd', 'nwc', 'nwf', 'gh', 'dae', 'stl', 'gltf', 'glb', 'usd', 'usdz',
    'ls', 'lsp', 'tm', 'c4d', 'ma', 'mb', 'e2k', 'edb', 'sdb', 'etb'],
  design: ['psd', 'psb', 'ai', 'indd', 'idml', 'eps', 'svg', 'cdr', 'afdesign', 'xd', 'fig'],
  pdf: ['pdf'],
  slides: ['pptx', 'ppt', 'key', 'odp'],
  sheet: ['xlsx', 'xls', 'xlsm', 'csv', 'ods', 'numbers'],
  doc: ['docx', 'doc', 'txt', 'rtf', 'odt', 'md'],
  image: ['jpg', 'jpeg', 'png', 'tif', 'tiff', 'webp', 'heic', 'bmp', 'gif', 'exr', 'hdr', 'raw', 'cr2', 'nef'],
  video: ['mp4', 'mov', 'avi', 'mkv', 'wmv', 'webm', 'm4v'],
  archive: ['zip', 'rar', '7z', 'tar', 'gz'],
}
const KIND_OF = new Map(Object.entries(KINDS).flatMap(([k, exts]) => exts.map((e) => [e, k as FileKind])))
export const fileKind = (ext: string): FileKind => KIND_OF.get(ext.toLowerCase()) ?? 'other'
/** Drawings and models: the files a task is usually about. They get a dark badge. */
export const isDrawing = (k: FileKind) => k === 'revit' || k === 'cad' || k === '3d'

export type SortBy = 'name' | 'size' | 'date'
/** name: A→Z, size: biggest first, date: newest first; flip turns it round. */
export function sortFiles<T extends { name: string; size: number; modified: string | null }>(files: T[], by: SortBy, flip = false) {
  const cmp = (a: T, b: T) =>
    by === 'size' ? b.size - a.size
    : by === 'date' ? (b.modified ?? '').localeCompare(a.modified ?? '')
    : a.name.localeCompare(b.name, undefined, { numeric: true })
  const out = [...files].sort(cmp)
  return flip ? out.reverse() : out
}

// ── Talking to the server ───────────────────────────────────────────────────────────────────────────

/** The function's own error word ('not-connected', 'token-expired', 'outside', …) when it sent one. */
async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(FUNCTION_NAME, { body })
  if (error) {
    let word = 'failed'
    let detail = ''
    let info: Record<string, unknown> = {}
    const res = (error as { context?: Response }).context
    try { const j = await res?.json(); info = j ?? {}; word = j?.error ?? word; detail = j?.detail ?? '' } catch { /* not JSON */ }
    // The reason, shown small under the message, so a failure can be told apart (old function, wrong key, …).
    if (!detail && res?.status) detail = `HTTP ${res.status}`
    throw Object.assign(new Error(word), { detail, info })
  }
  return data as T
}

export async function pcloudStatus(): Promise<PcloudStatus> {
  const { data, error } = await supabase.rpc('pcloud_status')
  if (error) throw error
  const r = (Array.isArray(data) ? data[0] : data) ?? { connected: false, top_folder_id: 0, top_path: null, top_cloud_path: null, indexed_at: null, connected_at: null }
  return { ...r, top_folder_id: Number(r.top_folder_id) || 0 }
}

export interface ExportTest { path: string; steps: { step: 'folder' | 'upload' | 'copy' | 'link' | 'open' | 'stop'; ok: boolean; detail?: string }[] }
/** Admin: may the company connection copy files and make share links? Uses only its own test folder. */
export const testExport = () => call<ExportTest>({ action: 'export-test' })

/** Managers: copy a finished task's handed-in files to the project's EXP folder and make a share link. */
export const exportTask = (taskid: string, ids: string[]) => call<{ ok: true; id: string }>({ action: 'export', taskid, ids })
/** Managers: stop an export's share link. The copied folder stays. */
export const stopExport = (id: string) => call<{ ok: true }>({ action: 'export-stop', id })
/** A finished task was opened again: the server stops its links. If this call is lost, the next one does it. */
export const sweepExports = () => call({ action: 'export-sweep' }).catch(() => {})

// ── Projects with their folder and tracker row (what ProjectNamer does; _shared/namerServer.ts) ──
export interface NamerInfo {
  known: KnownProject[]; used: number[]; next: number; cities: string[]
  /** Where each section's projects go ('/CVI/#2 Residential/Villas'), null when that folder is not there. */
  sections: Record<SectionKey, string | null>
  /** Is the folder with the structure and templates in its place? */
  master: boolean; trackerError: string | null
}
export interface NewProjectInput { name: string; code: string; city: string; number: number; section: SectionKey; big: boolean; company_id: string | null; lead_id: string | null; confirmed: boolean }
export const namerInfo = () => call<NamerInfo>({ action: 'namer-info' })
export const createProjectFolder = (p: NewProjectInput) => call<{ ok: true; job: ProjectFolder }>({ action: 'project-create', ...p })
export const listParts = (projectid: string) => call<{ known: KnownProject[]; next: number }>({ action: 'component-list', projectid })
export const createPart = (p: { projectid: string; name: string; number: number; section: SectionKey; confirmed: boolean }) => call<{ ok: true; job: ProjectFolder }>({ action: 'component-create', ...p })
export const finishFolder = (id: string) => call<{ ok: true; job: ProjectFolder }>({ action: 'folder-finish', id })
export const syncTracker = () => call<{ ok: true }>({ action: 'tracker-sync' })

/** One folder (no id = the top folder; fromRoot = the real root, admin only). */
export const browse = (folderid?: number, fromRoot = false) =>
  call<PcloudListing>({ action: 'list', ...(folderid !== undefined ? { folderid } : {}), fromRoot })

const ITEM_COLS = 'kind, item_id, parent_id, name, ext, size, modified, path'
const asItem = (r: PcloudItem): PcloudItem => ({ ...r, item_id: Number(r.item_id), parent_id: r.parent_id === null ? null : Number(r.parent_id), size: Number(r.size) })

/** A folder from the copy, at once (null when it was never opened or read yet). */
export async function cachedFolder(folderId: number): Promise<PcloudListing | null> {
  const { data, error } = await supabase.from('pcloud_items').select(ITEM_COLS).eq('parent_id', folderId).limit(5000)
  if (error || !data?.length) return null
  const rows = (data as PcloudItem[]).map(asItem)
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true })
  return {
    id: folderId, name: '', parentId: null,
    folders: rows.filter((r) => r.kind === 'folder').map((r) => ({ id: r.item_id, name: r.name })).sort(byName),
    files: rows.filter((r) => r.kind === 'file').map((r) => ({ id: r.item_id, name: r.name, ext: r.ext, size: r.size, modified: r.modified })).sort(byName),
  }
}

export interface PcloudPlace { folderId: number; rel: string; highlight?: number }

/**
 * Where a file (its folder, with the file marked) or a folder is, below the top folder, from the copy.
 * rel is the path under the top with backslashes ('' = the top itself); null when the copy does not have it.
 */
export async function locate(kind: 'file' | 'folder', id: number, topCloud: string): Promise<PcloudPlace | null> {
  const { data, error } = await supabase.from('pcloud_items').select('path, parent_id').eq('kind', kind).eq('item_id', id).maybeSingle()
  if (error || !data) return null
  const r = data as { path: string; parent_id: number | null }
  const dir = kind === 'file' ? r.path.slice(0, r.path.lastIndexOf('/')) : r.path
  const top = topCloud === '/' ? '' : topCloud
  if (top && dir !== top && !dir.startsWith(`${top}/`)) return null
  const rel = dir.slice(top.length).split('/').filter(Boolean).join('\\')
  return kind === 'file'
    ? { folderId: Number(r.parent_id ?? 0), rel, highlight: id }
    : { folderId: id, rel }
}

/** Several folders from the copy in one ask (only those the copy has), so opening one of them is instant. */
export async function cachedFolders(folderIds: number[]): Promise<Map<number, PcloudListing>> {
  const out = new Map<number, PcloudListing>()
  if (!folderIds.length) return out
  const { data, error } = await supabase.from('pcloud_items').select(ITEM_COLS).in('parent_id', folderIds).limit(20000)
  if (error || !data?.length) return out
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true })
  const groups = new Map<number, PcloudItem[]>()
  for (const r of (data as PcloudItem[]).map(asItem)) {
    const g = groups.get(r.parent_id ?? -1) ?? []
    g.push(r)
    groups.set(r.parent_id ?? -1, g)
  }
  for (const [id, rows] of groups) {
    out.set(id, {
      id, name: '', parentId: null,
      folders: rows.filter((r) => r.kind === 'folder').map((r) => ({ id: r.item_id, name: r.name })).sort(byName),
      files: rows.filter((r) => r.kind === 'file').map((r) => ({ id: r.item_id, name: r.name, ext: r.ext, size: r.size, modified: r.modified })).sort(byName),
    })
  }
  return out
}

export type SizeBand ='all' | 'small' | 'mid' | 'big'
export interface SearchFilters { kind: FileKind | 'all'; size: SizeBand; days: 0 | 7 | 30 | 365 }
export const NO_FILTERS: SearchFilters = { kind: 'all', size: 'all', days: 0 }
const MB = 1024 * 1024
const SIZE_BANDS: Record<Exclude<SizeBand, 'all'>, [number, number]> = { small: [0, 10 * MB], mid: [10 * MB, 100 * MB], big: [100 * MB, Number.MAX_SAFE_INTEGER] }

/** Does a file pass the type / size / date filters? (Used on an open folder.) */
export function passes(f: { ext: string; size: number; modified: string | null }, x: SearchFilters, now = Date.now()) {
  if (x.kind !== 'all' && fileKind(f.ext) !== x.kind) return false
  if (x.size !== 'all') { const [lo, hi] = SIZE_BANDS[x.size]; if (f.size < lo || f.size >= hi) return false }
  if (x.days && (!f.modified || Date.parse(f.modified) < now - x.days * 864e5)) return false
  return true
}

/** The words of a search, each of which must appear in the name or the folders above it. */
export const searchWords = (q: string) => q.trim().split(/\s+/).map((w) => w.replace(/[%_\\]/g, '')).filter(Boolean).slice(0, 6)

/** Search the whole copy: every word in the path (name, numbers, folders), plus type, size and date. */
export async function searchItems(q: string, x: SearchFilters, by: SortBy, flip: boolean, under = '/'): Promise<PcloudItem[]> {
  let qb = supabase.from('pcloud_items').select(ITEM_COLS)
  // Only the open folder and what is below it ('/' = everything).
  if (under !== '/') qb = qb.like('path', `${under.replace(/[%_\\]/g, '\\$&')}/%`)
  for (const w of searchWords(q)) qb = qb.ilike('path', `%${w}%`)
  const onlyFiles = x.kind !== 'all' || x.size !== 'all' || x.days !== 0
  if (onlyFiles) qb = qb.eq('kind', 'file')
  if (x.kind !== 'all') qb = qb.in('ext', KINDS[x.kind as Exclude<FileKind, 'other'>] ?? [])
  if (x.size !== 'all') { const [lo, hi] = SIZE_BANDS[x.size]; qb = qb.gte('size', lo).lt('size', hi) }
  if (x.days) qb = qb.gte('modified', new Date(Date.now() - x.days * 864e5).toISOString())
  const col = by === 'size' ? 'size' : by === 'date' ? 'modified' : 'name'
  const { data, error } = await qb.order(col, { ascending: by === 'name' ? !flip : flip, nullsFirst: false }).limit(300)
  if (error) throw error
  return (data as PcloudItem[]).map(asItem)
}

/** Pictures the drawing tool can open (the server function passes these through). */
export const PICTURE_EXTS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp']
export const isPicture = (ext: string) => PICTURE_EXTS.includes(ext.toLowerCase())

/** The picture itself, to draw on it. */
export async function pcloudImage(fileid: number): Promise<Blob> {
  const data = await call<Blob>({ action: 'image', fileid })
  if (!(data instanceof Blob)) throw new Error('failed')
  return data
}

/** A short-lived download link for one file. */
export const downloadLink = (fileid: number) => call<{ url: string; name: string }>({ action: 'link', fileid })

export async function setTop(folderId: number, path: string | null, cloudPath: string | null) {
  const { error } = await supabase.rpc('admin_set_pcloud_top', { p_folder_id: folderId, p_path: path, p_cloud_path: cloudPath })
  if (error) throw error
}
export async function disconnectCompany() {
  const { error } = await supabase.rpc('admin_disconnect_pcloud')
  if (error) throw error
}

/** Admin only: pCloud's sign-in in a popup, then the key goes to the database (never kept here). */
export function connectCompany(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!APP_KEY) return reject(new Error('no-app-key'))
    const state = Math.random().toString(36).slice(2)
    const url = `https://my.pcloud.com/oauth2/authorize?client_id=${encodeURIComponent(APP_KEY)}&response_type=token`
      + `&redirect_uri=${encodeURIComponent(redirectUri())}&state=${state}`
    const popup = window.open(url, 'pcloud-signin', 'width=520,height=720')
    if (!popup) return reject(new Error('popup-blocked'))
    const done = (fn: () => void) => { window.removeEventListener('message', onMessage); clearInterval(timer); fn() }
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.data?.type !== 'pcloud-token' || e.data.state !== state) return
      if (!e.data.token) return done(() => reject(new Error('denied')))
      done(() => {
        supabase.rpc('admin_set_pcloud', { p_token: String(e.data.token), p_host: String(e.data.host || 'api.pcloud.com') })
          .then(({ error }) => (error ? reject(new Error('save-failed')) : resolve()))
      })
    }
    window.addEventListener('message', onMessage)
    const timer = setInterval(() => { if (popup.closed) done(() => reject(new Error('closed'))) }, 600)
  })
}
