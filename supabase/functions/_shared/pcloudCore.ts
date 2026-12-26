// pCloud helpers shared by the `pcloud` Edge Function and the unit tests (no Deno or browser APIs here).

export interface PcloudItem {
  isfolder: boolean; folderid?: number; fileid?: number; name: string
  size?: number; modified?: string; parentfolderid?: number
}
export interface Listing {
  id: number; name: string; parentId: number | null
  folders: { id: number; name: string }[]
  files: { id: number; name: string; ext: string; size: number; modified: string | null }[]
}

export const fileExt = (name: string) => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i + 1).toLowerCase() : '' }

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true })

/** pCloud's listfolder metadata → what the app shows: sub-folders, then files, each sorted by name. */
export function toListing(m: PcloudItem & { contents?: PcloudItem[] }): Listing {
  const c = m.contents ?? []
  return {
    id: m.folderid ?? 0,
    name: m.name ?? '/',
    parentId: m.parentfolderid ?? null,
    folders: c.filter((x) => x.isfolder).map((x) => ({ id: x.folderid!, name: x.name })).sort(byName),
    files: c.filter((x) => !x.isfolder).map((x) => ({
      id: x.fileid ?? 0, name: x.name, ext: fileExt(x.name), size: x.size ?? 0,
      modified: x.modified ? new Date(x.modified).toISOString() : null,
    })).sort(byName),
  }
}

/**
 * Is `folderId` the top folder or somewhere under it? Walks up the parents (parentOf asks pCloud,
 * null = the root). The whole pCloud (top 0) allows everything. Stops after 64 steps.
 */
export async function insideTop(folderId: number, top: number, parentOf: (id: number) => Promise<number | null>) {
  if (top === 0 || folderId === top) return true
  let id: number | null = folderId
  for (let i = 0; i < 64 && id !== null && id !== 0; i++) {
    id = await parentOf(id)
    if (id === top) return true
  }
  return false
}

/** '/' + 'Meow City' → '/Meow City';  '/Meow City' + 'Plan.rvt' → '/Meow City/Plan.rvt'. */
export const childPath = (parent: string, name: string) => `${parent === '/' ? '' : parent}/${name}`

/** Is a path the top folder or inside it? ('/' = the whole pCloud.) */
export const withinTop = (path: string, top: string) => top === '/' || path === top || path.startsWith(`${top}/`)

export interface ItemRow {
  kind: 'folder' | 'file'; item_id: number; parent_id: number; name: string
  ext: string; size: number; modified: string | null; path: string
}

/** Everything under a folder listing (one level, or the whole tree when listed with recursive=1). */
export function flattenTree(m: PcloudItem & { contents?: PcloudItem[] }, path: string, out: ItemRow[] = []): ItemRow[] {
  const parent = m.folderid ?? 0
  for (const c of (m.contents ?? []) as (PcloudItem & { contents?: PcloudItem[] })[]) {
    const p = childPath(path, c.name)
    out.push({
      kind: c.isfolder ? 'folder' : 'file', item_id: (c.isfolder ? c.folderid : c.fileid) ?? 0, parent_id: parent,
      name: c.name, ext: c.isfolder ? '' : fileExt(c.name), size: c.size ?? 0,
      modified: c.modified ? new Date(c.modified).toISOString() : null, path: p,
    })
    if (c.isfolder && c.contents) flattenTree(c, p, out)
  }
  return out
}

/** Errors that mean the company key no longer works: the admin must connect again. */
export const TOKEN_GONE = [1000, 2000, 2094, 2095]

export type ExportTestStep = 'folder' | 'upload' | 'copy' | 'link' | 'open' | 'stop'
export interface ExportTestResult { step: ExportTestStep; ok: boolean; detail?: string }
export const TEST_FOLDER = 'CVI Tasks - export test'

/**
 * May the company connection do what an export needs? Works only inside its own test folder:
 * make it, put a small text file in, copy that file, make a share link, open the link as a
 * stranger would, and stop the link. Ends at the first thing pCloud refuses. Deletes nothing.
 */
export async function runExportTest(top: number, p: {
  call(method: string, params: Record<string, string | number>): Promise<any>
  upload(folderid: number, name: string, text: string): Promise<any>
  open(code: string): Promise<any>
}): Promise<ExportTestResult[]> {
  const out: ExportTestResult[] = []
  const run = async <T>(step: ExportTestStep, f: () => Promise<T>): Promise<T | null> => {
    try { const v = await f(); out.push({ step, ok: true }); return v }
    catch (e) { out.push({ step, ok: false, detail: (e as Error).message }); return null }
  }
  const ids = await run('folder', async () => {
    const a = await p.call('createfolderifnotexists', { folderid: top, name: TEST_FOLDER })
    const b = await p.call('createfolderifnotexists', { folderid: a.metadata.folderid, name: '001' })
    return { from: Number(a.metadata.folderid), to: Number(b.metadata.folderid) }
  })
  if (!ids) return out
  const fileid = await run('upload', async () => Number((await p.upload(ids.from, 'test.txt', 'CVI Tasks export test')).fileids[0]))
  if (!fileid) return out
  if (!await run('copy', () => p.call('copyfile', { fileid, tofolderid: ids.to, toname: 'test.txt' }))) return out
  const link = await run('link', () => p.call('getfolderpublink', { folderid: ids.to }))
  if (!link) return out
  await run('open', async () => {
    const seen = await p.open(link.code)
    if (!(seen.metadata?.contents ?? []).some((c: PcloudItem) => c.name === 'test.txt')) throw new Error('the link does not show the file')
    return true
  })
  await run('stop', () => p.call('deletepublink', { linkid: link.linkid }))
  return out
}

// ── exporting a finished task for the client ──

/** Codes pCloud answers when a link is already gone. */
export const LINK_GONE = 2027
export const EXPORT_FOLDER = 'EXP'
/** Who may export and see the links. */
export const EXPORT_ROLES = ['admin', 'top_manager', 'manager']

/** A name both pCloud and Windows accept: no \ / : * ? " < > |, no dots or spaces at the end. */
export const cleanName = (name: string, max = 200) =>
  // eslint-disable-next-line no-control-regex
  name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).replace(/[. ]+$/, '') || 'file'

/** '001 - 2026-12-26 - Ground floor plan' */
export const exportFolderName = (n: number, day: string, title: string) =>
  `${String(n).padStart(3, '0')} - ${day} - ${cleanName(title, 80)}`

/** The highest number already there (in the folder, or ever given out: used) + 1. */
export const nextExportNumber = (names: string[], used = 0) =>
  Math.max(used, 0, ...names.map((n) => Number(/^(\d{1,6})\s*-/.exec(n)?.[1] ?? 0))) + 1

/** Two files with the same name are both kept: 'Plan.pdf', 'Plan (2).pdf'. */
export function uniqueName(name: string, taken: Set<string>) {
  const dot = name.lastIndexOf('.')
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  let out = name
  for (let i = 2; taken.has(out.toLowerCase()); i++) out = `${base} (${i})${ext}`
  taken.add(out.toLowerCase())
  return out
}

/** A saved Windows path → its pCloud path: 'P:\CVI\Meow' → '/CVI/Meow'. Null when it is not one. */
export function cloudPath(win: string | null | undefined) {
  const m = /^[A-Za-z]:[\\/](.*)$/.exec((win ?? '').trim())
  const parts = m ? m[1].split(/[\\/]+/).filter(Boolean) : []
  return parts.length ? `/${parts.join('/')}` : null
}

export type ExportItem = { kind: 'file' | 'folder'; id: number; name: string } | { kind: 'upload'; path: string; name: string }

/**
 * Copy everything into the new export folder. Copies only: nothing is moved, deleted or written over
 * (noover makes pCloud refuse instead). Files lie flat; a handed-in folder stays a folder.
 */
export async function copyForExport(dest: number, items: ExportItem[], p: {
  call(method: string, params: Record<string, string | number>): Promise<any>
  upload(folderid: number, name: string, path: string): Promise<any>
}) {
  const taken = new Set<string>()
  for (const it of items) {
    const name = uniqueName(it.name, taken)
    if (it.kind === 'upload') await p.upload(dest, name, it.path)
    else if (it.kind === 'file') await p.call('copyfile', { fileid: it.id, tofolderid: dest, toname: name, noover: 1 })
    else {
      const f = await p.call('createfolder', { folderid: dest, name })
      await p.call('copyfolder', { folderid: it.id, tofolderid: Number(f.metadata.folderid), copycontentonly: 1, noover: 1 })
    }
  }
}
