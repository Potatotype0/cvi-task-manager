import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanName, cloudPath, exportFolderName, nextExportNumber, uniqueName } from '../../supabase/functions/_shared/pcloudCore'

describe('names and numbers of an export', () => {
  it('folder name: number, day, task name that Windows accepts', () => {
    expect(exportFolderName(1, '2026-12-26', 'واجهة: A/B "نهائي"?')).toBe('001 - 2026-12-26 - واجهة A B نهائي')
    expect(cleanName('Plan. . ')).toBe('Plan')
    expect(cleanName('???')).toBe('file')
  })
  it('the next number follows the highest there or ever given out', () => {
    expect(nextExportNumber([])).toBe(1)
    expect(nextExportNumber(['001 - a', '007 - b', 'notes', '2026 plans'])).toBe(8)
    expect(nextExportNumber(['001 - a'], 4)).toBe(5)
  })
  it('same names are both kept', () => {
    const taken = new Set<string>()
    expect(['Plan.pdf', 'plan.PDF', 'Plan.pdf', 'Set', 'Set'].map((n) => uniqueName(n, taken))).toEqual(['Plan.pdf', 'plan (2).PDF', 'Plan (3).pdf', 'Set', 'Set (2)'])
  })
  it('a saved P: path becomes a pCloud path', () => {
    expect(cloudPath('P:\\CVI\\#2 Residential\\003')).toBe('/CVI/#2 Residential/003')
    expect(cloudPath('P:\\')).toBeNull()
    expect(cloudPath('https://x')).toBeNull()
    expect(cloudPath(null)).toBeNull()
  })
})

// ── The real function (supabase/functions/pcloud/index.ts), run against a pretend pCloud and database. ──
type Node = { id: number; parent: number; name: string; folder: boolean }
let nodes: Node[], calls: string[], links: Map<number, number>, refuse: string | null, tables: Record<string, any[]>, handler: (r: Request) => Promise<Response>, me: string
let nextId = 1000
const add = (id: number, parent: number, name: string, folder = true) => { nodes.push({ id, parent, name, folder }); return id }
const pathOf = (id: number): string => { const n = nodes.find((x) => x.id === id); return n ? `${pathOf(n.parent)}/${n.name}` : '' }
const tree = () => nodes.map((n) => pathOf(n.id)).sort()

function pcloud(method: string, q: URLSearchParams): any {
  calls.push(method)
  if (method === refuse) return { result: 2003, error: 'Access denied' }
  const num = (k: string) => Number(q.get(k))
  const kids = (id: number) => nodes.filter((n) => n.parent === id)
  const meta = (n: Node) => ({ isfolder: n.folder, [n.folder ? 'folderid' : 'fileid']: n.id, name: n.name, parentfolderid: n.parent })
  const make = (parent: number, name: string, folder: boolean) => { const n = { id: nextId++, parent, name, folder }; nodes.push(n); return n }
  const copyInto = (from: number, to: number) => { for (const k of kids(from)) { const c = make(to, k.name, k.folder); if (k.folder) copyInto(k.id, c.id) } }
  switch (method) {
    case 'listfolder': {
      const id = num('folderid'), n = nodes.find((x) => x.id === id && x.folder)
      if (id !== 0 && !n) return { result: 2005 }
      return { result: 0, metadata: { ...(n ? meta(n) : { folderid: 0, name: '/' }), contents: kids(id).filter((k) => k.folder || !q.get('nofiles')).map(meta) } }
    }
    case 'stat': { const n = nodes.find((x) => x.id === num('fileid') && !x.folder); return n ? { result: 0, metadata: meta(n) } : { result: 2009 } }
    case 'createfolder': case 'createfolderifnotexists': {
      const had = kids(num('folderid')).find((k) => k.name === q.get('name'))
      if (had && method === 'createfolder') return { result: 2004 }
      return { result: 0, metadata: meta(had ?? make(num('folderid'), q.get('name')!, true)) }
    }
    case 'copyfile': {
      if (q.get('noover') !== '1') throw new Error('copyfile without noover')
      if (kids(num('tofolderid')).some((k) => k.name === q.get('toname'))) return { result: 2004 }
      make(num('tofolderid'), q.get('toname')!, false); return { result: 0 }
    }
    case 'copyfolder': {
      if (q.get('noover') !== '1' || q.get('copycontentonly') !== '1') throw new Error('copyfolder without its safeguards')
      copyInto(num('folderid'), num('tofolderid')); return { result: 0 }
    }
    case 'uploadfile': make(num('folderid'), q.get('filename')!, false); return { result: 0, fileids: [1] }
    case 'getfolderpublink': { const id = nextId++; links.set(id, num('folderid')); return { result: 0, linkid: id, link: `https://u.pcloud.link/${id}`, code: `c${id}` } }
    case 'deletepublink': return links.delete(num('linkid')) ? { result: 0 } : { result: 2027 }
  }
  throw new Error(`the export must never call ${method}`)
}

/** Just enough of supabase-js for the function. */
function from(table: string) {
  let rows = tables[table] ??= [], one = false, op: null | { set?: any; add?: any } = null, max = Infinity
  const b: any = {
    select: () => b, order: (k: string) => { rows = [...rows].sort((x, y) => y[k] - x[k]); return b }, limit: (n: number) => { max = n; return b }, or: () => b, like: () => b,
    eq: (k: string, v: any) => { rows = rows.filter((r) => r[k] === v); return b },
    neq: (k: string, v: any) => { rows = rows.filter((r) => r[k] !== v); return b },
    lt: (k: string, v: any) => { rows = rows.filter((r) => r[k] < v); return b },
    in: (k: string, v: any[]) => { rows = rows.filter((r) => v.includes(r[k])); return b },
    is: (k: string) => { rows = rows.filter((r) => r[k] == null); return b },
    not: (k: string) => { rows = rows.filter((r) => r[k] != null); return b },
    maybeSingle: () => { one = true; return b }, single: () => { one = true; return b },
    update: (v: any) => { op = { set: v }; return b }, insert: (v: any) => { op = { add: v }; return b },
    upsert: () => b, delete: () => { rows = []; return b },
    then: (ok: any, no: any) => {
      if (op?.set) rows.forEach((r) => Object.assign(r, op!.set))
      if (op?.add) {
        const clash = tables[table].some((r) => r.state === 'running' && r.task_id === op!.add.task_id) ? 'task_exports_running_idx'
          : tables[table].some((r) => r.number === op!.add.number && r.exp_folder_id === op!.add.exp_folder_id) ? 'task_exports_number_idx' : ''
        if (clash) return Promise.resolve({ data: null, error: { code: '23505', message: clash } }).then(ok, no)
        const r = { id: `e${nextId++}`, state: 'running', created_at: new Date().toISOString(), ...op.add }
        tables[table].push(r); rows = [r]
      }
      return Promise.resolve({ data: one ? rows[0] ?? null : rows.slice(0, max), error: null }).then(ok, no)
    },
  }
  return b
}

const send = async (body: object) => {
  const res = await handler(new Request('http://x', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify(body) }))
  return { status: res.status, ...(await res.json()) }
}
const exportAll = (ids = tables.task_deliverables.map((d) => d.id)) => send({ action: 'export', taskid: 't1', ids })

beforeEach(async () => {
  nodes = []; calls = []; links = new Map(); refuse = null; me = 'boss'
  add(1, 0, 'CVI'); add(2, 1, '#2 Residential'); add(3, 2, '003-KSH'); add(4, 3, 'Design'); add(5, 4, 'Plan.pdf', false); add(6, 3, 'Old'); add(7, 6, 'Plan.pdf', false)
  add(8, 4, 'Sheets'); add(9, 8, 'S1.dwg', false); add(50, 0, 'Private'); add(51, 50, 'Salaries.xlsx', false)
  const base = { task_id: 't1', kind: 'file', attachments: null, pcloud_is_folder: false }
  tables = {
    profiles: [{ id: 'boss', role: 'manager', active: true }, { id: 'kid', role: 'member', active: true }],
    pcloud_config: [{ id: 1, token: 'k', host: 'eapi.pcloud.com', top_folder_id: 1, top_cloud_path: '/CVI', indexed_at: '2999-01-01' }],
    tasks: [{ id: 't1', title: 'Ground floor', status: 'done', deleted_at: null, project_id: 'p1' }],
    // Like most real projects: a typed path and no folder id.
    projects: [{ id: 'p1', folder_id: null, folder_path: 'P:\\CVI\\#2 Residential\\003-KSH' }],
    task_deliverables: [
      { id: 'd1', ...base, pcloud_id: 5 }, { id: 'd2', ...base, pcloud_id: 7 }, { id: 'd3', ...base, pcloud_id: 8, pcloud_is_folder: true },
      { id: 'd4', ...base, pcloud_id: null, attachments: { name: 'photo.jpg', path: 't1/a.jpg' } }],
    task_exports: [], pcloud_items: [],
  }
  vi.stubGlobal('fetch', async (u: string) => { const url = new URL(u); return new Response(JSON.stringify(pcloud(url.pathname.slice(1), url.searchParams))) })
  const client = { from, auth: { getUser: async () => ({ data: { user: { id: me } } }) }, storage: { from: () => ({ download: async () => ({ data: new Blob(['x']), error: null }) }) } }
  const src = readFileSync('supabase/functions/pcloud/index.ts', 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '')
  const { code } = transformSync(src, { loader: 'ts' })
  new Function('Deno', 'createClient', code)({ env: { get: () => 'x' }, serve: (h: typeof handler) => { handler = h } }, () => client)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad' }).format(new Date())
const EXP = '/CVI/#2 Residential/003-KSH/EXP'

describe('exporting a finished task', () => {
  it('copies files, a folder and an upload into 001, and leaves every original where it was', async () => {
    const before = tree()
    expect(await exportAll()).toMatchObject({ status: 200, ok: true })
    const dir = `${EXP}/001 - ${day()} - Ground floor`
    expect(tree()).toEqual([...before, EXP, dir, `${dir}/Plan.pdf`, `${dir}/Plan (2).pdf`, `${dir}/Sheets`, `${dir}/Sheets/S1.dwg`, `${dir}/photo.jpg`].sort())
    expect(tables.task_exports[0]).toMatchObject({ state: 'ready', number: 1, items: 4, folder_path: dir, link: expect.stringContaining('https://') })
    // The link opens the export folder and nothing above it.
    expect([...links.values()].map(pathOf)).toEqual([dir])
  })
  it('only what was ticked', async () => {
    await exportAll(['d4'])
    expect(tree().filter((p) => p.startsWith(`${EXP}/001`))).toHaveLength(2)
  })
  it('again: a new number, the old folder stays, the old link stops', async () => {
    await exportAll(); await exportAll(['d1'])
    expect(tables.task_exports.map((e) => [e.number, e.state, !!e.stopped_at])).toEqual([[1, 'ready', true], [2, 'ready', false]])
    expect(links.size).toBe(1)
    expect(tree()).toContain(`${EXP}/001 - ${day()} - Ground floor/Plan.pdf`)
  })
  it('without a project it goes to P:\\CVI\\EXP', async () => {
    tables.tasks[0].project_id = null
    await exportAll(['d1'])
    expect(tree()).toContain(`/CVI/EXP/001 - ${day()} - Ground floor/Plan.pdf`)
  })
  it('refuses, making nothing: a member, an unfinished task, no project folder, a file outside the top, a file of another task', async () => {
    const before = tree()
    me = 'kid'; expect((await exportAll()).error).toBe('not-allowed'); me = 'boss'
    tables.tasks[0].status = 'in_review'; expect((await exportAll()).error).toBe('not-done'); tables.tasks[0].status = 'done'
    tables.projects[0].folder_path = null; expect((await exportAll()).error).toBe('no-project-folder')
    tables.projects[0].folder_path = 'P:\\CVI\\gone'; expect((await exportAll()).error).toBe('no-project-folder')
    tables.projects[0].folder_path = 'P:\\CVI\\#2 Residential\\003-KSH'
    tables.task_deliverables[0].pcloud_id = 51; expect((await exportAll()).error).toBe('outside'); tables.task_deliverables[0].pcloud_id = 5
    tables.task_deliverables[2].task_id = 't2'; expect((await exportAll()).error).toBe('files-changed')
    expect(tree()).toEqual(before)
    expect(tables.task_exports).toEqual([])
  })
  it('refuses a handed-in folder that has EXP inside it (it would copy every old export)', async () => {
    tables.task_deliverables[2].pcloud_id = 3
    expect((await exportAll()).error).toBe('folder-holds-exports')
  })
  it('pCloud refusing halfway: marked failed, no link left open, and it can be tried again', async () => {
    refuse = 'copyfolder'
    expect(await exportAll()).toMatchObject({ error: 'export-failed', detail: '2003 Access denied' })
    expect(tables.task_exports[0]).toMatchObject({ state: 'failed', error: '2003 Access denied' })
    expect(links.size).toBe(0)
    refuse = null
    expect((await exportAll()).ok).toBe(true)
    expect(tables.task_exports[1]).toMatchObject({ state: 'ready', number: 2 })
  })
  it('a second tap while it runs is refused', async () => {
    tables.task_exports.push({ id: 'r', task_id: 't1', state: 'running', number: 9, exp_folder_id: 1, created_at: new Date().toISOString() })
    expect((await exportAll()).error).toBe('busy')
  })
})

describe('stopping a link', () => {
  it('a manager stops it; a member cannot', async () => {
    await exportAll(['d1'])
    const id = tables.task_exports[0].id
    me = 'kid'; expect((await send({ action: 'export-stop', id })).error).toBe('not-allowed'); expect(links.size).toBe(1)
    me = 'boss'; expect((await send({ action: 'export-stop', id })).ok).toBe(true)
    expect(links.size).toBe(0)
    expect(tables.task_exports[0]).toMatchObject({ stopped_by: 'boss', stopped_at: expect.any(String) })
  })
  it('a task opened again: the marked link stops, whoever is asking', async () => {
    await exportAll(['d1'])
    tables.task_exports[0].stop_wanted_at = 'now'
    me = 'kid'; await send({ action: 'export-sweep' })
    expect(links.size).toBe(0)
    expect(tables.task_exports[0].stopped_at).toBeTruthy()
  })
  it('is not called stopped while pCloud refuses; the next call tries again', async () => {
    await exportAll(['d1'])
    refuse = 'deletepublink'
    expect((await send({ action: 'export-stop', id: tables.task_exports[0].id })).error).toBeTruthy()
    expect(tables.task_exports[0].stopped_at).toBeUndefined()
    refuse = null; await send({ action: 'export-sweep' })
    expect(tables.task_exports[0].stopped_at).toBeTruthy()
  })
  it('a link already removed in pCloud counts as stopped', async () => {
    await exportAll(['d1']); links.clear()
    expect((await send({ action: 'export-stop', id: tables.task_exports[0].id })).ok).toBe(true)
  })
})
