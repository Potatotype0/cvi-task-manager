// pCloud for everyone signed in to CVI Tasks, through the ONE company connection the admin made
// (0021_pcloud_company.sql). The key stays here on the server; browsers never see it.
//
//   POST { action: 'list', folderid?, fromRoot? }  -> a folder's sub-folders and files
//   POST { action: 'link', fileid }                -> a short-lived download link
//   POST { action: 'image', fileid }               -> the picture itself (to draw on it in the app)
//   POST { action: 'export-test' }                 -> admin: may this connection copy files and make links?
//
// Needs a signed-in, active CVI Tasks person (deploy WITH JWT verification). Everything stays inside
// the admin's top folder; only the admin may browse from the real root (to choose that top folder).
import { createClient } from 'npm:@supabase/supabase-js@2'

// ── core: an exact copy of supabase/functions/_shared/pcloudCore.ts, kept in step by
// tests/unit/pcloudCore.test.ts, so this one file can be pasted into the Supabase dashboard. ──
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
// ── end of core ──

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

/** Pictures the browser can open and draw on. */
const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp']

const URL_ = Deno.env.get('SUPABASE_URL')!
const server = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined

/** Save rows into the copy (pcloud_items), 500 at a time. */
async function save(rows: ItemRow[], seen: string) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await server.from('pcloud_items')
      .upsert(rows.slice(i, i + 500).map((r) => ({ ...r, seen_at: seen })), { onConflict: 'kind,item_id' })
    if (error) throw new Error(error.message)
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return reply('ok')
  if (req.method !== 'POST') return reply({ error: 'method' }, 405)

  // Who is asking? Their own CVI Tasks sign-in, checked by Supabase.
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: who } = await server.auth.getUser(jwt)
  if (!who?.user) return reply({ error: 'signed-out' }, 401)
  // The person and the company connection, read together.
  const [{ data: me }, { data: cfg, error: cfgErr }] = await Promise.all([
    server.from('profiles').select('role, active').eq('id', who.user.id).maybeSingle(),
    server.from('pcloud_config').select('token, host, top_folder_id, top_cloud_path, indexed_at').eq('id', 1).maybeSingle(),
  ])
  if (!me?.active) return reply({ error: 'signed-out' }, 401)
  if (cfgErr) console.error('pcloud config', cfgErr)
  if (!cfg) return reply({ error: 'not-connected', detail: cfgErr ? `config: ${cfgErr.code ?? ''} ${cfgErr.message}` : 'no company connection saved' }, 409)
  const top = Number(cfg.top_folder_id) || 0

  const api = async (method: string, params: Record<string, string | number>) => {
    const q = new URLSearchParams({ access_token: cfg.token, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) })
    const j = await (await fetch(`https://${cfg.host}/${method}?${q}`)).json()
    if (j.result !== 0) throw Object.assign(new Error(`pcloud-${j.result}`), { code: j.result })
    return j
  }

  /** A folder's pCloud path: from the copy when known, else by asking pCloud for its parents' names. */
  const pathOf = async (id: number): Promise<string> => {
    if (id === 0) return '/'
    const { data } = await server.from('pcloud_items').select('path').eq('kind', 'folder').eq('item_id', id).maybeSingle()
    if (data?.path) return data.path
    const names: string[] = []
    let cur: number | null = id
    for (let i = 0; i < 64 && cur !== null && cur !== 0; i++) {
      const j = await api('listfolder', { folderid: cur, nofiles: 1 })
      names.unshift(j.metadata.name)
      cur = j.metadata.parentfolderid ?? null
    }
    return `/${names.join('/')}`
  }

  let body: { action?: string; folderid?: number; fileid?: number; fromRoot?: boolean }
  try { body = await req.json() } catch { return reply({ error: 'bad-request' }, 400) }

  try {
    // Where the top folder is, as a path (worked out once, then kept in the config).
    let topPath: string = top === 0 ? '/' : cfg.top_cloud_path
    if (!topPath) {
      topPath = await pathOf(top)
      await server.from('pcloud_config').update({ top_cloud_path: topPath }).eq('id', 1)
    }

    // Re-read the whole top folder in the background, at most once a day (claimed so it runs once).
    const dayAgo = new Date(Date.now() - 24 * 3600e3).toISOString()
    if (!cfg.indexed_at || cfg.indexed_at < dayAgo) {
      const start = new Date().toISOString()
      const { data: claimed } = await server.from('pcloud_config').update({ indexed_at: start }).eq('id', 1)
        .or(`indexed_at.is.null,indexed_at.lt.${dayAgo}`).select('id')
      if (claimed?.length) {
        const job = (async () => {
          const j = await api('listfolder', { folderid: top, recursive: 1 })
          await save(flattenTree(j.metadata, topPath), start)
          await server.from('pcloud_items').delete().lt('seen_at', start).like('path', topPath === '/' ? '/%' : `${topPath}/%`)
        })().catch((e) => console.error('pcloud index', e))
        if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(job)
      }
    }

    if (body.action === 'list') {
      const fromRoot = !!body.fromRoot && me.role === 'admin'
      const start = fromRoot ? 0 : top
      const id = Number.isFinite(body.folderid) ? Number(body.folderid) : start
      const path = id === top ? topPath : await pathOf(id)
      if (!fromRoot && !withinTop(path, topPath)) return reply({ error: 'outside' }, 403)
      const j = await api('listfolder', { folderid: id })
      // Refresh this folder in the copy: its children now, minus whatever is gone.
      const seen = new Date().toISOString()
      const rows = flattenTree({ ...j.metadata, contents: (j.metadata.contents ?? []).map((c: PcloudItem) => ({ ...c, contents: undefined })) }, path)
      if (id !== 0) rows.push({ kind: 'folder', item_id: id, parent_id: j.metadata.parentfolderid ?? 0, name: j.metadata.name, ext: '', size: 0, modified: null, path })
      // Answer first; the copy is updated after, so nobody waits for it.
      const keep = (async () => {
        await save(rows, seen)
        await server.from('pcloud_items').delete().eq('parent_id', id).lt('seen_at', seen)
      })().catch((e) => console.error('pcloud save', e))
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(keep)
      else await keep
      return reply({ ...toListing(j.metadata), path, atStart: id === start })
    }
    if (body.action === 'export-test') {
      if (me.role !== 'admin') return reply({ error: 'not-allowed' }, 403)
      // pCloud's own words are passed on, so a refusal says why.
      const read = async (r: Response) => {
        const j = await r.json()
        if (j.result !== 0) throw new Error(`${j.result} ${j.error ?? ''}`.trim())
        return j
      }
      const url = (method: string, params: Record<string, string | number>) =>
        `https://${cfg.host}/${method}?${new URLSearchParams(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])))}`
      const steps = await runExportTest(top, {
        call: async (method, params) => read(await fetch(url(method, { access_token: cfg.token, ...params }))),
        upload: async (folderid, filename, text) => {
          const form = new FormData()
          form.append('file', new Blob([text], { type: 'text/plain' }), filename)
          return read(await fetch(url('uploadfile', { access_token: cfg.token, folderid, filename, nopartial: 1 }), { method: 'POST', body: form }))
        },
        // No key: exactly what a client who gets the link can see.
        open: async (code) => read(await fetch(url('showpublink', { code }))),
      })
      return reply({ steps, path: childPath(topPath, TEST_FOLDER) })
    }
    if (body.action === 'link') {
      const fileid = Number(body.fileid)
      if (!Number.isFinite(fileid) || fileid <= 0) return reply({ error: 'bad-request' }, 400)
      const st = await api('stat', { fileid })
      if (!withinTop(await pathOf(Number(st.metadata.parentfolderid ?? 0)), topPath)) return reply({ error: 'outside' }, 403)
      const l = await api('getfilelink', { fileid, forcedownload: 1 })
      return reply({ url: `https://${l.hosts[0]}${l.path}`, name: st.metadata.name })
    }
    if (body.action === 'image') {
      // A picture, passed through so the app can draw on it (pCloud's own links would block that).
      const fileid = Number(body.fileid)
      if (!Number.isFinite(fileid) || fileid <= 0) return reply({ error: 'bad-request' }, 400)
      const st = await api('stat', { fileid })
      if (!withinTop(await pathOf(Number(st.metadata.parentfolderid ?? 0)), topPath)) return reply({ error: 'outside' }, 403)
      if (!IMAGE_EXTS.includes(fileExt(st.metadata.name))) return reply({ error: 'not-image' }, 415)
      if (Number(st.metadata.size) > 25 * 1024 * 1024) return reply({ error: 'too-big' }, 413)
      const l = await api('getfilelink', { fileid })
      const file = await fetch(`https://${l.hosts[0]}${l.path}`)
      if (!file.ok || !file.body) return reply({ error: 'failed' }, 502)
      return new Response(file.body, { headers: { ...cors, 'Content-Type': 'application/octet-stream' } })
    }
    return reply({ error: 'bad-request' }, 400)
  } catch (e) {
    const code = (e as { code?: number }).code
    console.error('pcloud', body.action, (e as Error).message, cfg.host)
    if (code !== undefined && TOKEN_GONE.includes(code)) return reply({ error: 'token-expired', detail: `pcloud ${code} @ ${cfg.host}` }, 409)
    if (code === 2005 || code === 2009) return reply({ error: 'missing' }, 404)
    return reply({ error: (e as Error).message }, 502)
  }
})
