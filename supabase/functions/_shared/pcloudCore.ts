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
