// pCloud for everyone signed in to CVI Tasks, through the ONE company connection the admin made
// (0021_pcloud_company.sql). The key stays here on the server; browsers never see it.
//
//   POST { action: 'list', folderid?, fromRoot? }  -> a folder's sub-folders and files
//   POST { action: 'link', fileid }                -> a short-lived download link
//   POST { action: 'image', fileid }               -> the picture itself (to draw on it in the app)
//   POST { action: 'export-test' }                 -> admin: may this connection copy files and make links?
//   POST { action: 'export', taskid, ids }         -> managers: copy a finished task's files to EXP, make a link
//   POST { action: 'export-stop', id }             -> managers: stop an export's link
//   POST { action: 'export-sweep' }                -> stop the links of tasks that were opened again
//
// In pCloud this only reads, copies, makes folders and makes / stops share links. It never deletes,
// moves or overwrites a file.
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
    if (j.result !== 0) throw Object.assign(new Error(`pcloud-${j.result}`), { code: j.result, detail: `${j.result} ${j.error ?? ''}`.trim() })
    return j
  }
  const later = async (p: Promise<unknown>) => { if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(p); else await p }

  /** Stop one export's link in pCloud, then write it down. Written down only once pCloud says it is gone. */
  const stopLink = async (row: { id: string; link_id: number | null }, by: string | null) => {
    if (row.link_id) {
      try { await api('deletepublink', { linkid: Number(row.link_id) }) }
      catch (e) { if ((e as { code?: number }).code !== LINK_GONE) throw e }
    }
    const { error } = await server.from('task_exports').update({ stopped_at: new Date().toISOString(), ...(by ? { stopped_by: by } : {}) }).eq('id', row.id)
    if (error) throw new Error(error.message)
  }
  /** Links the database marked to be stopped (a task opened again), and any stop that failed before. */
  const stopDue = async () => {
    const { data } = await server.from('task_exports').select('id, link_id')
      .eq('state', 'ready').not('stop_wanted_at', 'is', null).is('stopped_at', null).limit(20)
    for (const row of data ?? []) await stopLink(row, null).catch((e) => console.error('export stop', row.id, (e as Error).message))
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

  let body: { action?: string; folderid?: number; fileid?: number; fromRoot?: boolean; taskid?: string; ids?: string[]; id?: string }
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

    if (body.action === 'export-sweep') { await stopDue(); return reply({ ok: true }) }
    await later(stopDue().catch((e) => console.error('export sweep', e)))

    if (body.action === 'export-stop') {
      if (!EXPORT_ROLES.includes(me.role)) return reply({ error: 'not-allowed' }, 403)
      const { data: row } = await server.from('task_exports').select('id, link_id, state, stopped_at').eq('id', String(body.id ?? '')).maybeSingle()
      if (!row || row.state !== 'ready') return reply({ error: 'missing' }, 404)
      if (!row.stopped_at) {
        // Marked first: if pCloud does not answer now, the next call tries again.
        await server.from('task_exports').update({ stop_wanted_at: new Date().toISOString() }).eq('id', row.id)
        await stopLink(row, who.user.id)
      }
      return reply({ ok: true })
    }

    if (body.action === 'export') {
      if (!EXPORT_ROLES.includes(me.role)) return reply({ error: 'not-allowed' }, 403)
      const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(String))]
      if (!ids.length || ids.length > 200) return reply({ error: 'no-files' }, 400)
      const { data: task } = await server.from('tasks').select('id, title, status, deleted_at, project_id').eq('id', String(body.taskid ?? '')).maybeSingle()
      if (!task || task.deleted_at) return reply({ error: 'missing' }, 404)
      if (task.status !== 'done') return reply({ error: 'not-done' }, 409)
      const { data: handed, error: handedErr } = await server.from('task_deliverables')
        .select('id, kind, pcloud_id, pcloud_is_folder, attachments(name, path)').eq('task_id', task.id).in('id', ids)
      if (handedErr) throw new Error(handedErr.message)
      if (handed?.length !== ids.length) return reply({ error: 'files-changed' }, 409)

      // A folder's path asked from pCloud now, not from the copy: what goes to a client must be certain.
      const known = new Map<number, string>([[0, '/']])
      const livePath = async (id: number, depth = 0): Promise<string> => {
        const had = known.get(id)
        if (had) return had
        if (depth > 64) throw new Error('too-deep')
        const { metadata: m } = await api('listfolder', { folderid: id, nofiles: 1 })
        const path = childPath(await livePath(Number(m.parentfolderid ?? 0), depth + 1), m.name)
        known.set(id, path)
        return path
      }
      /** The folder at a path, going down from the root by name. Null when it is not there. */
      const folderAt = async (path: string | null): Promise<number | null> => {
        if (!path) return null
        let id = 0
        for (const name of path.split('/').filter(Boolean)) {
          const { metadata: m } = await api('listfolder', { folderid: id, nofiles: 1 })
          const subs = ((m.contents ?? []) as PcloudItem[]).filter((c) => c.isfolder)
          const next = subs.find((c) => c.name === name) ?? subs.find((c) => c.name.toLowerCase() === name.toLowerCase())
          if (!next) return null
          id = next.folderid!
        }
        return id
      }

      // Where EXP goes: the project's folder, or P:\CVI for a task without a project.
      let home: number | null
      if (task.project_id) {
        const { data: project } = await server.from('projects').select('folder_id, folder_path').eq('id', task.project_id).maybeSingle()
        home = Number(project?.folder_id) || null
        if (home) { try { await livePath(home) } catch (e) { if ((e as { code?: number }).code !== 2005) throw e; home = null } }
        home ??= await folderAt(cloudPath(project?.folder_path))
        if (!home) return reply({ error: 'no-project-folder' }, 409)
        if (!withinTop(await livePath(home), topPath)) return reply({ error: 'outside' }, 403)
      } else {
        home = await folderAt('/CVI')
        if (!home) return reply({ error: 'no-cvi-folder' }, 409)
      }
      const expPath = childPath(await livePath(home), EXPORT_FOLDER)

      // Every item is checked before anything is made: it exists, and it is inside the top folder.
      const items: ExportItem[] = []
      for (const d of handed as unknown as { pcloud_id: number | null; pcloud_is_folder: boolean; attachments: { name: string; path: string } | null }[]) {
        const id = Number(d.pcloud_id)
        if (d.attachments) items.push({ kind: 'upload', path: d.attachments.path, name: cleanName(d.attachments.name) })
        else if (id > 0 && d.pcloud_is_folder) {
          const path = await livePath(id)
          if (!withinTop(path, topPath)) return reply({ error: 'outside' }, 403)
          // A folder that has EXP inside it would copy every old export too.
          if (withinTop(expPath, path)) return reply({ error: 'folder-holds-exports', detail: path }, 409)
          items.push({ kind: 'folder', id, name: path.slice(path.lastIndexOf('/') + 1) })
        } else if (id > 0) {
          const { metadata: m } = await api('stat', { fileid: id })
          if (!withinTop(await livePath(Number(m.parentfolderid ?? 0)), topPath)) return reply({ error: 'outside' }, 403)
          items.push({ kind: 'file', id, name: m.name })
        } else return reply({ error: 'no-files' }, 400)
      }

      const exp = Number((await api('createfolderifnotexists', { folderid: home, name: EXPORT_FOLDER })).metadata.folderid)
      const there = ((await api('listfolder', { folderid: exp, nofiles: 1 })).metadata.contents ?? []) as PcloudItem[]
      const { data: last } = await server.from('task_exports').select('number').eq('exp_folder_id', exp).order('number', { ascending: false }).limit(1)
      let number = nextExportNumber(there.map((c) => c.name), last?.[0]?.number ?? 0)

      // An export that never came back (the server was cut off) does not block the task for ever.
      await server.from('task_exports').update({ state: 'failed', error: 'timeout' })
        .eq('task_id', task.id).eq('state', 'running').lt('created_at', new Date(Date.now() - 10 * 60e3).toISOString())
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad' }).format(new Date())
      let row: { id: string; name: string } | null = null
      for (let i = 0; i < 5 && !row; i++, number++) {
        const { data, error } = await server.from('task_exports').insert({
          task_id: task.id, project_id: task.project_id, exp_folder_id: exp, number, items: items.length,
          name: exportFolderName(number, day, task.title), created_by: who.user.id,
        }).select('id, name').single()
        if (data) row = data
        else if (error?.code !== '23505') throw new Error(error?.message ?? 'insert')
        else if (error.message.includes('running')) return reply({ error: 'busy' }, 409)
      }
      if (!row) return reply({ error: 'busy' }, 409)

      let linkid: number | null = null
      try {
        const dest = Number((await api('createfolder', { folderid: exp, name: row.name })).metadata.folderid)
        await server.from('task_exports').update({ folder_id: dest, folder_path: childPath(expPath, row.name) }).eq('id', row.id)
        await copyForExport(dest, items, {
          call: api,
          upload: async (folderid, filename, path) => {
            const { data: file, error } = await server.storage.from('task-files').download(path)
            if (error || !file) throw new Error(`upload: ${filename}`)
            const form = new FormData()
            form.append('file', file, filename)
            const q = new URLSearchParams({ access_token: cfg.token, folderid: String(folderid), filename, nopartial: '1', renameifexists: '1' })
            const j = await (await fetch(`https://${cfg.host}/uploadfile?${q}`, { method: 'POST', body: form })).json()
            if (j.result !== 0) throw Object.assign(new Error(`pcloud-${j.result}`), { code: j.result, detail: `${j.result} ${j.error ?? ''}`.trim() })
          },
        })
        const l = await api('getfolderpublink', { folderid: dest })
        linkid = Number(l.linkid)
        const { error } = await server.from('task_exports').update({ state: 'ready', link: l.link, link_id: linkid }).eq('id', row.id)
        if (error) throw new Error(error.message)
      } catch (e) {
        // A link nobody can see in the app must not stay open. The copied files are left where they are.
        if (linkid) await api('deletepublink', { linkid }).catch((x) => console.error('export link', x))
        const detail = (e as { detail?: string }).detail ?? (e as Error).message
        await server.from('task_exports').update({ state: 'failed', error: detail.slice(0, 300) }).eq('id', row.id)
        console.error('export', row.id, detail)
        const code = (e as { code?: number }).code
        return reply({ error: code === 2008 ? 'pcloud-full' : 'export-failed', detail }, 502)
      }
      // The new link is ready: the older ones of this task stop (and this one, if the task was opened again meanwhile).
      await server.from('task_exports').update({ stop_wanted_at: new Date().toISOString() })
        .eq('task_id', task.id).eq('state', 'ready').is('stopped_at', null).is('stop_wanted_at', null).neq('id', row.id)
      await stopDue()
      return reply({ ok: true, id: row.id })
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
