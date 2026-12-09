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
import { fileExt } from '../../supabase/functions/_shared/pcloudCore'

export { fileExt }
const APP_KEY = (import.meta.env.VITE_PCLOUD_APP_KEY as string | undefined) ?? ''
export const pcloudConfigured = Boolean(APP_KEY)

const DRIVE_KEY = 'cvi-pcloud-drive'
/** The Edge Function's name in Supabase (the dashboard named it swift-api; the code is supabase/functions/pcloud). */
const FUNCTION_NAME = (import.meta.env.VITE_PCLOUD_FUNCTION as string | undefined) || 'swift-api'

export interface PcloudFolder { id: number; name: string }
export interface PcloudFile { id: number; name: string; ext: string; size: number; modified: string | null }
export interface PcloudListing { id: number; name: string; parentId: number | null; atStart: boolean; folders: PcloudFolder[]; files: PcloudFile[] }
export interface PcloudStatus { connected: boolean; top_folder_id: number; top_path: string | null; connected_at: string | null }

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
    try { word = (await (error as { context?: Response }).context?.json())?.error ?? word } catch { /* not JSON */ }
    throw new Error(word)
  }
  return data as T
}

export async function pcloudStatus(): Promise<PcloudStatus> {
  const { data, error } = await supabase.rpc('pcloud_status')
  if (error) throw error
  const r = (Array.isArray(data) ? data[0] : data) ?? { connected: false, top_folder_id: 0, top_path: null, connected_at: null }
  return { ...r, top_folder_id: Number(r.top_folder_id) || 0 }
}

/** One folder (no id = the top folder; fromRoot = the real root, admin only). */
export const browse = (folderid?: number, fromRoot = false) =>
  call<PcloudListing>({ action: 'list', ...(folderid !== undefined ? { folderid } : {}), fromRoot })

/** A short-lived download link for one file. */
export const downloadLink = (fileid: number) => call<{ url: string; name: string }>({ action: 'link', fileid })

export async function setTop(folderId: number, path: string | null) {
  const { error } = await supabase.rpc('admin_set_pcloud_top', { p_folder_id: folderId, p_path: path })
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
