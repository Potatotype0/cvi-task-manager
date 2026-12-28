import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readTracker } from '../../supabase/functions/_shared/trackerXml'
import { NAMER_FILES, withNamer } from '../../scripts/sync-functions.mjs'
import { book } from './trackerBook'

// ── The real function (supabase/functions/pcloud/index.ts), run against a pretend pCloud and database. ──
type Node = { id: number; parent: number; name: string; folder: boolean; data?: Uint8Array; hash?: number; modified?: string }
let nodes: Node[], calls: string[], tables: Record<string, any[]>, handler: (r: Request) => Promise<Response>, me: string
/** Answer a call differently: return undefined to let it through. */
let hook: (method: string, q: URLSearchParams) => any
let nextId = 1000
const add = (parent: number, name: string, over: Partial<Node> | false = {}) => {
  const n: Node = { id: nextId++, parent, name, folder: over !== false && !over.data, ...(over || { data: strToU8(name) }) }
  if (!n.folder) n.hash = nextId++
  nodes.push(n); return n.id
}
const kids = (id: number) => nodes.filter((n) => n.parent === id)
const pathOf = (id: number): string => { const n = nodes.find((x) => x.id === id); return n ? `${pathOf(n.parent)}/${n.name}` : '' }
const at = (path: string) => nodes.find((n) => pathOf(n.id) === path)
const under = (path: string) => nodes.map((n) => pathOf(n.id)).filter((p) => p.startsWith(`${path}/`)).map((p) => p.slice(path.length + 1)).sort()
const meta = (n: Node, deep = false): any => ({ isfolder: n.folder, [n.folder ? 'folderid' : 'fileid']: n.id, name: n.name, parentfolderid: n.parent, hash: n.hash, size: n.data?.length,
  modified: n.modified ?? new Date().toUTCString(), ...(deep && n.folder ? { contents: kids(n.id).map((k) => meta(k, true)) } : {}) })

function pcloud(method: string, q: URLSearchParams, file?: Uint8Array): any {
  calls.push(method)
  const other = hook(method, q)
  if (other !== undefined) return other
  const num = (k: string) => Number(q.get(k))
  const copyInto = (from: number, to: number) => { for (const k of kids(from)) { const c = add(to, k.name, k.folder ? {} : { data: k.data }); if (k.folder) copyInto(k.id, c) } }
  switch (method) {
    case 'listfolder': {
      const id = num('folderid'), n = nodes.find((x) => x.id === id && x.folder)
      if (id !== 0 && !n) return { result: 2005 }
      return { result: 0, metadata: { ...(n ? meta(n) : { folderid: 0, name: '/' }), contents: kids(id).filter((k) => k.folder || !q.get('nofiles')).map((k) => meta(k, !!q.get('recursive'))) } }
    }
    case 'createfolder': case 'createfolderifnotexists': {
      const had = kids(num('folderid')).find((k) => k.name === q.get('name'))
      if (had && method === 'createfolder') return { result: 2004, error: 'File or folder already exists.' }
      const id = had?.id ?? add(num('folderid'), q.get('name')!)
      return { result: 0, metadata: meta(nodes.find((n) => n.id === id)!) }
    }
    case 'copyfile': {
      if (q.get('noover') !== '1') throw new Error('copyfile without noover')
      if (kids(num('tofolderid')).some((k) => k.name === q.get('toname'))) return { result: 2004 }
      add(num('tofolderid'), q.get('toname')!, { data: nodes.find((n) => n.id === num('fileid'))!.data }); return { result: 0 }
    }
    case 'copyfolder': {
      if (q.get('noover') !== '1' || q.get('copycontentonly') !== '1') throw new Error('copyfolder without its safeguards')
      copyInto(num('folderid'), num('tofolderid')); return { result: 0 }
    }
    case 'getfilelink': return { result: 0, hosts: ['files.test'], path: `/get/${num('fileid')}` }
    case 'uploadfile': {
      const had = kids(num('folderid')).find((k) => k.name === q.get('filename'))
      if (!had || had.name !== 'CVI_SOW_Tracker.xlsx') throw new Error('only the tracker may be written over')
      had.data = file; had.hash = nextId++; return { result: 0, metadata: [meta(had)] }
    }
  }
  throw new Error(`this must never call ${method}`)
}

/** Just enough of supabase-js for the function. */
function from(table: string) {
  let rows = tables[table] ??= [], one = false, op: null | { set?: any; add?: any } = null
  // Filters are applied when the question is really sent, as in a database.
  const filters: ((r: any) => boolean)[] = []
  const keep = (f: (r: any) => boolean) => { filters.push(f); return b }
  const b: any = {
    select: () => b, order: () => b, limit: () => b, like: () => b, upsert: () => b, delete: () => keep(() => false),
    // Only 'x.is.null,x.lt.date' is used.
    or: (s: string) => { const m = /^(\w+)\.is\.null,\w+\.lt\.(.+)$/.exec(s)!; return keep((r) => r[m[1]] == null || r[m[1]] < m[2]) },
    eq: (k: string, v: any) => keep((r) => r[k] === v), neq: (k: string, v: any) => keep((r) => r[k] !== v), lt: (k: string, v: any) => keep((r) => r[k] < v), gte: (k: string, v: any) => keep((r) => r[k] >= v),
    in: (k: string, v: any[]) => keep((r) => v.includes(r[k])), is: (k: string) => keep((r) => r[k] == null), not: (k: string) => keep((r) => r[k] != null),
    maybeSingle: () => { one = true; return b }, single: () => { one = true; return b },
    update: (v: any) => { op = { set: v }; return b }, insert: (v: any) => { op = { add: v }; return b },
    then: (ok: any, no: any) => {
      rows = tables[table].filter((r) => filters.every((f) => f(r)))
      if (op?.set) rows.forEach((r) => Object.assign(r, op!.set))
      if (op?.add) {
        const clash = table === 'projects' ? tables.projects.some((r) => r.code === op!.add.code)
          : op.add.kind !== 'component' && tables[table].some((r) => r.number === op!.add.number && r.kind !== 'component' && ['running', 'failed'].includes(r.state))
        if (clash) return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate' } }).then(ok, no)
        if (op.add.company_id === 'gone') return Promise.resolve({ data: null, error: { code: '23503', message: 'no company' } }).then(ok, no)
        const r = { id: `r${nextId++}`, created_at: new Date().toISOString(), ...(table === 'project_folders' ? { state: 'running', tracker_state: 'waiting', tracker_adds: 0, busy_until: null, project_id: null, folder_id: null, details: {} } : { deleted_at: null }), ...op.add }
        tables[table].push(r); rows = [r]
      }
      // A copy, like a real answer.
      return Promise.resolve({ data: structuredClone(one ? rows[0] ?? null : rows), error: null }).then(ok, no)
    },
  }
  return b
}

const send = async (body: object) => {
  const res = await handler(new Request('http://x', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify(body) }))
  return { status: res.status, ...(await res.json()) }
}
const FORM = { action: 'project-create', name: 'Kufa Bridge', code: 'kub', city: 'Kufa', number: 3, section: 'services' }
const DIR = '/CVI/#5 Services/003-SER-KUB-KUFA BRIDGE', TRACKER = '/CVI/CVI_SOW_Tracker.xlsx'
const zipOf = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)])))
const partsOf = (u: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(u)).map(([k, v]) => [k, strFromU8(v)]))
const numbers = () => readTracker(partsOf(at(TRACKER)!.data!)).numbers
const job = () => tables.project_folders[0]
const FULL = ['ARC', 'ARC/PLN', 'ARC/PLN/CAD', 'SUP', 'SUP/Observation_Log_EN.xlsx', 'SUP/SOW']
const later = () => new Promise((r) => setTimeout(r, 20))

beforeEach(() => {
  nodes = []; calls = []; hook = () => undefined; me = 'boss'
  const cvi = add(0, 'CVI'), top = add(cvi, '#1 Projects Organizing Template'), res = add(cvi, '#2 Residential'), com = add(cvi, '#3 Commercial'); add(cvi, '#4 Industrial')
  const ser = add(cvi, '#5 Services'); add(ser, 'Mosques and Hussainiyas'); add(cvi, 'Programs')
  const old = add(com, '001-COM-KIA-AIRPORT RESIDENTIAL'); add(old, 'ARC'); add(old, '01-RES-BSH'); add(old, '02-RES-ICT')
  add(res, '002-RES-HOU-HOUSING'); add(add(res, 'Farms'), '004-RES-FAR-FARM'); add(res, 'Villas')
  const m = add(top, 'CVI Tasks - project template'), s = add(m, 'Structure'); add(m, 'SOW_TEMPLATE.xlsx', false)
  add(add(add(s, 'ARC'), 'PLN'), 'CAD'); const sup = add(s, 'SUP'); add(sup, 'SOW'); add(sup, 'Observation_Log_EN.xlsx', false)
  add(cvi, 'CVI_SOW_Tracker.xlsx', { data: zipOf(book(true)) })
  tables = {
    profiles: [{ id: 'boss', role: 'manager', active: true, department_id: 'd1' }, { id: 'kid', role: 'member', active: true }],
    pcloud_config: [{ id: 1, token: 'k', host: 'eapi.pcloud.com', top_folder_id: 0, top_cloud_path: '/', indexed_at: '2999-01-01', tracker_busy_until: null }],
    projects: [{ id: 'p1', code: '001-COM-KIA', location: 'Karbala', folder_id: old, folder_path: null, deleted_at: null }], project_folders: [], pcloud_items: [], task_exports: [],
  }
  vi.stubGlobal('fetch', async (u: string, init?: { body?: FormData }) => {
    const url = new URL(u)
    if (url.host === 'files.test') return new Response(nodes.find((n) => n.id === Number(url.pathname.split('/')[2]))!.data as BodyInit)
    const f = init?.body?.get('file') as Blob | undefined
    const j = pcloud(url.pathname.slice(1), url.searchParams, f && new Uint8Array(await f.arrayBuffer()))
    return new Response(JSON.stringify(j))
  })
  const client = { from, auth: { getUser: async () => ({ data: { user: { id: me } } }) } }
  const { code } = transformSync(readFileSync('supabase/functions/pcloud/index.ts', 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, ''), { loader: 'ts' })
  new Function('Deno', 'createClient', 'unzipSync', 'zipSync', code)({ env: { get: () => 'x' }, serve: (h: typeof handler) => { handler = h } }, () => client, unzipSync, zipSync)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

it('index.ts carries exact copies of the shared files (node scripts/sync-functions.mjs)', () => {
  const index = readFileSync('supabase/functions/pcloud/index.ts', 'utf8')
  expect(withNamer(index, NAMER_FILES.map((f: string) => readFileSync(`supabase/functions/_shared/${f}`, 'utf8')))).toBe(index.replace(/\r\n/g, '\n'))
})

describe('what the form gets', () => {
  it('the lowest free number over folders, tracker and app; known projects, cities, places', async () => {
    tables.projects.push({ id: 'p9', code: '003-RES-APP', location: 'karbala' })
    const r = await send({ action: 'namer-info' })
    expect(r).toMatchObject({ used: [1, 2, 3, 4], next: 5, cities: ['baghdad', 'Karbala', 'NAJAF'], master: true, trackerError: null })
    expect(r.known.map((k: any) => k.number).sort()).toEqual([1, 2, 4])
    expect(r.sections).toMatchObject({ farms: '/CVI/#2 Residential/Farms', mosques: '/CVI/#5 Services/Mosques and Hussainiyas', industrial: '/CVI/#4 Industrial' })
  })
  it('a tracker that cannot be read: only past the highest number', async () => {
    at(TRACKER)!.data = strToU8('broken')
    expect(await send({ action: 'namer-info' })).toMatchObject({ next: 5, trackerError: expect.any(String) })
  })
  it('not for a member', async () => {
    me = 'kid'
    for (const action of ['namer-info', 'project-create', 'component-list', 'component-create', 'folder-finish', 'tracker-sync']) expect((await send({ ...FORM, action })).error).toBe('not-allowed')
  })
})

describe('a new project', () => {
  it('folder, structure, templates, SOW, the project in the app and the tracker row', async () => {
    const before = nodes.map((n) => ({ ...n })), old = at(TRACKER)!.data
    expect(await send({ ...FORM, company_id: 'c1', lead_id: 'l1' })).toMatchObject({ status: 200, ok: true })
    expect(under(DIR)).toEqual([...FULL, 'SUP/SOW/003-SER-KUB-KUFA BRIDGE.xlsx'])
    expect(at(`${DIR}/SUP/SOW/003-SER-KUB-KUFA BRIDGE.xlsx`)!.data).toEqual(strToU8('SOW_TEMPLATE.xlsx'))
    expect(tables.projects[1]).toMatchObject({ code: '003-SER-KUB', name: 'Kufa Bridge', type: 'services', status: 'active', location: 'Kufa', created_by: 'boss', company_id: 'c1', lead_id: 'l1', department_id: 'd1',
      folder_id: at(DIR)!.id, folder_path: 'P:\\CVI\\#5 Services\\003-SER-KUB-KUFA BRIDGE' })
    expect(job()).toMatchObject({ state: 'ready', tracker_state: 'written', project_id: tables.projects[1].id, busy_until: null })
    expect(numbers()).toEqual([1, 2, 3, 4])
    // The old tracker is in the backups, and nothing else that was there changed.
    const backups = kids(at('/CVI/_TrackerBackups')!.id)
    expect(backups).toHaveLength(1)
    expect(backups[0].name).toMatch(/^CVI_SOW_Tracker_\d{8}_\d{6}_\d{3}\.xlsx$/); expect(backups[0].data).toEqual(old)
    for (const n of before) if (n.name !== 'CVI_SOW_Tracker.xlsx') expect(nodes.find((x) => x.id === n.id)).toEqual(n)
    expect(tables.pcloud_config[0].tracker_busy_until).toBeNull()
  })
  it('a big project is the empty folder; a villa goes in Villas', async () => {
    await send({ ...FORM, big: true, section: 'villas' })
    expect(under('/CVI/#2 Residential/Villas')).toEqual(['003-RES-KUB-KUFA BRIDGE'])
    expect(numbers()).toEqual([1, 2, 3, 4])
  })
  it('refuses, making nothing', async () => {
    const before = nodes.length
    const no = async (over: object, error: string) => expect((await send({ ...FORM, ...over })).error).toBe(error)
    await no({ name: ' ' }, 'no-name'); await no({ code: 'a b' }, 'bad-code'); await no({ code: 'ABCDE' }, 'bad-code'); await no({ city: '' }, 'no-city')
    await no({ number: 0 }, 'bad-number'); await no({ number: 1000 }, 'bad-number'); await no({ number: 2.5 }, 'bad-number'); await no({ section: 'x' }, 'bad-request')
    expect(await send({ ...FORM, number: 2 })).toMatchObject({ error: 'number-taken', next: 3 })
    expect(await send({ ...FORM, name: 'housing' })).toMatchObject({ error: 'confirm', warnings: [{ kind: 'same-name' }] })
    at('/CVI/#5 Services/Mosques and Hussainiyas')!.name = 'Other'; await no({ section: 'mosques' }, 'no-category')
    at('/CVI/#1 Projects Organizing Template/CVI Tasks - project template/Structure')!.name = 'Moved'; await no({}, 'no-master')
    tables.pcloud_config[0].top_cloud_path = '/Private'; tables.pcloud_config[0].top_folder_id = 7; await no({}, 'outside')
    expect(nodes).toHaveLength(before); expect(tables.project_folders).toEqual([]); expect(tables.projects).toHaveLength(1)
  })
  it('a warning can be accepted', async () => {
    expect((await send({ ...FORM, code: 'HOU', confirmed: true })).ok).toBe(true)
  })
  it('the same number at the same moment: one gets it', async () => {
    const [a, b] = await Promise.all([send(FORM), send({ ...FORM, name: 'Other Thing', code: 'OTH' })])
    expect([a.error, b.error].sort()).toEqual(['number-taken', undefined])
    expect(tables.projects).toHaveLength(2); expect(numbers()).toEqual([1, 2, 3, 4])
  })
  it('a company removed meanwhile does not stop it', async () => {
    expect((await send({ ...FORM, company_id: 'gone' })).job.state).toBe('ready')
  })
})

describe('when pCloud stops halfway', () => {
  it('no folder made: the number is free again', async () => {
    hook = (m) => (m === 'createfolder' ? { result: 2003, error: 'Access denied' } : undefined)
    expect((await send(FORM)).status).toBe(502)
    expect(job().state).toBe('cancelled'); hook = () => undefined
    expect((await send(FORM)).ok).toBe(true)
  })
  it('the structure stops: the project is there, and finishing adds only what is missing', async () => {
    // The copy is cut off after ARC.
    hook = (m, q) => { if (m !== 'copyfolder') return undefined; add(add(Number(q.get('tofolderid')), 'ARC'), 'PLN'); return { result: 5000, error: 'Internal error' } }
    expect((await send(FORM)).job).toMatchObject({ state: 'failed', error: '5000 Internal error', project_id: expect.any(String) })
    expect(numbers()).toEqual([1, 2, 4])
    hook = () => undefined
    const mine = at(`${DIR}/ARC`)!.id
    expect((await send({ action: 'folder-finish', id: job().id })).job.state).toBe('ready')
    expect(under(DIR)).toEqual([...FULL, 'SUP/SOW/003-SER-KUB-KUFA BRIDGE.xlsx']); expect(at(`${DIR}/ARC`)!.id).toBe(mine)
    expect(tables.projects).toHaveLength(2); expect(numbers()).toEqual([1, 2, 3, 4])
    // Finishing again changes nothing.
    const n = nodes.length; await send({ action: 'folder-finish', id: job().id }); expect(nodes).toHaveLength(n)
  })
  it('cut off right after the folder was made: it is taken up again; a folder with work in it is not', async () => {
    hook = (m, q) => { if (m !== 'createfolder') return undefined; add(Number(q.get('folderid')), q.get('name')!); throw new Error('network') }
    expect((await send(FORM)).status).toBe(502); expect(job().state).toBe('failed'); hook = () => undefined
    const id = at(DIR)!.id, file = add(id, 'work.rvt', false)
    expect((await send({ action: 'folder-finish', id: job().id })).error).toBe('folder-exists')
    nodes = nodes.filter((x) => x.id !== file); job().state = 'failed'
    expect((await send({ action: 'folder-finish', id: job().id })).job).toMatchObject({ state: 'ready', folder_id: id })
  })
  it('two people press finish together: one does it', async () => {
    hook = (m) => (m === 'copyfolder' ? { result: 5000 } : undefined); await send(FORM); hook = () => undefined
    const r = await Promise.all([1, 2].map(() => send({ action: 'folder-finish', id: job().id })))
    expect(r.map((x) => x.error).sort()).toEqual(['busy', undefined])
  })
})

describe('the tracker', () => {
  const soon = () => { for (const j of tables.project_folders) j.tracker_checked_at = '2000-01-01' }
  it('open in Excel: the row waits, and goes in by itself once it is closed', async () => {
    const lock = add(at('/CVI')!.id, '~$CVI_SOW_Tracker.xlsx', false)
    expect((await send(FORM)).ok).toBe(true)
    expect(job()).toMatchObject({ state: 'ready', tracker_state: 'waiting', tracker_error: 'open' }); expect(numbers()).toEqual([1, 2, 4])
    nodes = nodes.filter((n) => n.id !== lock); soon()
    me = 'kid'; await send({ action: 'export-sweep' }); await later()
    expect(numbers()).toEqual([1, 2, 3, 4]); expect(job()).toMatchObject({ tracker_state: 'written', tracker_error: null })
  })
  it('a lock file left behind long ago does not count', async () => {
    const id = add(at('/CVI')!.id, '~$CVI_SOW_Tracker.xlsx', false)
    nodes.find((n) => n.id === id)!.modified = 'Wed, 14 Oct 2026 09:09:00 +0000'
    vi.setSystemTime(new Date('2026-12-28T10:00:00Z')); await send(FORM); vi.useRealTimers()
    expect(numbers()).toEqual([1, 2, 3, 4])
  })
  it('saved by somebody while we worked: theirs stays, ours waits', async () => {
    hook = (m) => { if (m === 'copyfile' && calls.filter((c) => c === 'getfilelink').length === 2) at(TRACKER)!.hash = 1; return undefined }
    await send(FORM)
    expect(calls).not.toContain('uploadfile'); expect(job()).toMatchObject({ tracker_state: 'waiting', tracker_error: 'changed' })
    hook = () => undefined; await send({ action: 'tracker-sync' }); expect(numbers()).toEqual([1, 2, 3, 4])
  })
  it('erased by a later save in Excel: put back, but not for ever, and not once the project is deleted', async () => {
    const old = at(TRACKER)!.data; await send(FORM)
    for (let i = 0; i < 3; i++) { at(TRACKER)!.data = old; soon(); await send({ action: 'export-sweep' }); await later(); expect(numbers()).toContain(3) }
    at(TRACKER)!.data = old; soon(); await send({ action: 'export-sweep' }); await later(); expect(numbers()).toEqual([1, 2, 4])
    job().tracker_adds = 1; tables.projects[1].deleted_at = 'now'; soon(); await send({ action: 'export-sweep' }); await later()
    expect(numbers()).toEqual([1, 2, 4]); expect(job().tracker_state).toBe('gone')
  })
  it('a broken or missing tracker never stops the project', async () => {
    at(TRACKER)!.data = zipOf(book(true, { head: ['No.', 'X', 'Y', 'Z', 'a', 'b', 'c', 'd'] }))
    expect((await send({ ...FORM, number: 5 })).job.state).toBe('ready')
    expect(job()).toMatchObject({ tracker_state: 'waiting', tracker_error: 'tracker-columns' }); expect(calls).not.toContain('uploadfile')
  })
})

describe('parts of a project', () => {
  it('lists them and makes the next one with everything in it; no tracker row, no project in the app', async () => {
    expect(await send({ action: 'component-list', projectid: 'p1' })).toMatchObject({ next: 3, known: [{ number: 1, name: 'BSH' }, { number: 2, name: 'ICT' }] })
    const r = await send({ action: 'component-create', projectid: 'p1', name: 'Mosque', number: 3, section: 'services' })
    expect(r.job).toMatchObject({ state: 'ready', kind: 'component', parent_path: '/CVI/#3 Commercial/001-COM-KIA-AIRPORT RESIDENTIAL' })
    expect(under('/CVI/#3 Commercial/001-COM-KIA-AIRPORT RESIDENTIAL/03-SER-MOSQUE')).toEqual([...FULL, 'SUP/SOW/03-SER-MOSQUE.xlsx'])
    expect(numbers()).toEqual([1, 2, 4]); expect(tables.projects).toHaveLength(1)
  })
  it('refuses a used number, a villa, a project without a folder', async () => {
    const c = { action: 'component-create', projectid: 'p1', name: 'Mosque', number: 2, section: 'services' }
    expect(await send(c)).toMatchObject({ error: 'number-taken', next: 3 })
    expect((await send({ ...c, number: 3, section: 'villas' })).error).toBe('bad-request')
    tables.projects[0].folder_id = null; expect((await send({ ...c, number: 3 })).error).toBe('no-project-folder')
  })
})
