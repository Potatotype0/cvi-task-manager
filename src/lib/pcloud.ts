/**
 * pCloud, from inside the app: sign in once, then browse the company folders and pick one for a task.
 *
 * Sign-in is pCloud's OAuth "token flow" in a small popup (public/pcloud-callback.html hands the token
 * back), so no server is involved. The token stays in this browser only. It needs one setting:
 * VITE_PCLOUD_APP_KEY, the app key from https://docs.pcloud.com/my_apps/ (redirect URI = redirectUri()).
 * Without the key the picker explains that, and folders can still be typed or pasted.
 */
const APP_KEY = (import.meta.env.VITE_PCLOUD_APP_KEY as string | undefined) ?? ''
export const pcloudConfigured = Boolean(APP_KEY)

const SESSION_KEY = 'cvi-pcloud'
const DRIVE_KEY = 'cvi-pcloud-drive'

export interface PcloudSession { token: string; host: string }
export interface PcloudFolder { id: number; name: string; path: string }
export interface PcloudFile { id: number; name: string; ext: string; size: number; modified: string | null }
export interface PcloudListing { id: number; path: string; folders: PcloudFolder[]; files: PcloudFile[] }

export const redirectUri = () => `${location.origin}/pcloud-callback.html`

export function getSession(): PcloudSession | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null')
    return s?.token && s?.host ? s : null
  } catch { return null }
}
export const disconnect = () => localStorage.removeItem(SESSION_KEY)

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

/** The folder in pCloud's website, for people who work from the browser. */
export const webUrl = (folderId: number) => `https://my.pcloud.com/#page=filemanager&folder=${folderId}`

/** Opens pCloud's sign-in in a popup and resolves with the token the callback page sends back. */
export function connect(): Promise<PcloudSession> {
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
      const session = { token: String(e.data.token), host: String(e.data.host || 'api.pcloud.com') }
      localStorage.setItem(SESSION_KEY, JSON.stringify(session))
      done(() => resolve(session))
    }
    window.addEventListener('message', onMessage)
    const timer = setInterval(() => { if (popup.closed) done(() => reject(new Error('closed'))) }, 600)
  })
}

/** "Plan.RVT" → "rvt"; no dot → "". */
export const fileExt = (name: string) => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i + 1).toLowerCase() : '' }

/** 1536 → "1.5 KB". */
export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = bytes / 1024, u = 0
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++ }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[u]}`
}

/** One folder (0 = the root): its sub-folders, then its files (Revit, AutoCAD, PDF… to look at, not to pick). */
export async function listFolders(folderId: number): Promise<PcloudListing> {
  const s = getSession()
  if (!s) throw new Error('not-connected')
  const res = await fetch(`https://${s.host}/listfolder?access_token=${encodeURIComponent(s.token)}&folderid=${folderId}`)
  const j = await res.json()
  if (j.result !== 0) {
    // 1000 / 2000 / 2094: the token is gone or was revoked: sign in again.
    if ([1000, 2000, 2094].includes(j.result)) { disconnect(); throw new Error('not-connected') }
    throw new Error(`pcloud-${j.result}`)
  }
  const m = j.metadata
  const contents = (m.contents ?? []) as { isfolder: boolean; folderid?: number; fileid?: number; name: string; path?: string; size?: number; modified?: string }[]
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true })
  const folders = contents.filter((c) => c.isfolder)
    .map((c) => ({ id: c.folderid!, name: c.name, path: c.path ?? `${m.path === '/' ? '' : m.path}/${c.name}` }))
    .sort(byName)
  const files = contents.filter((c) => !c.isfolder)
    .map((c) => ({ id: c.fileid ?? 0, name: c.name, ext: fileExt(c.name), size: c.size ?? 0, modified: c.modified ? new Date(c.modified).toISOString() : null }))
    .sort(byName)
  return { id: m.folderid ?? folderId, path: m.path ?? '/', folders, files }
}
