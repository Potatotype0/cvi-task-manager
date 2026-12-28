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
//   POST { action: 'namer-info' }                  -> managers: free number, known projects and cities for a new project
//   POST { action: 'project-create', ... }         -> managers: a project, its folder and its tracker row
//   POST { action: 'component-list', projectid }   -> managers: the parts (01-RES-...) in a project's folder
//   POST { action: 'component-create', projectid, ... } -> managers: a new part with the full structure
//   POST { action: 'folder-finish', id }           -> managers: finish a folder that stopped halfway
//   POST { action: 'tracker-sync' }                -> managers: try the waiting tracker rows now
//
// In pCloud this only reads, copies, makes folders and makes / stops share links. It never deletes or moves a
// file, and writes over one file only: CVI_SOW_Tracker.xlsx, after copying it to _TrackerBackups.
//
// Needs a signed-in, active CVI Tasks person (deploy WITH JWT verification). Everything stays inside
// the admin's top folder; only the admin may browse from the real root (to choose that top folder).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { unzipSync, zipSync } from 'npm:fflate@0.8.2'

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

// ── ProjectNamer: exact copies of _shared/namerCore.ts, trackerXml.ts and namerServer.ts, put here by
// scripts/sync-functions.mjs. Change those files, not this part. ──
// The rules of ProjectNamer (the desktop app that builds project folders), for the browser and the server.
// Same names, codes, numbers and warnings as project_namer.py; no Deno or browser APIs here.

export const NAMER_BASE = 'CVI'
export const MASTER_PATH = ['#1 Projects Organizing Template', 'CVI Tasks - project template']
export const MASTER_STRUCTURE = 'Structure'
export const MASTER_SOW = 'SOW_TEMPLATE.xlsx'

export type SectionKey = 'residential' | 'villas' | 'farms' | 'commercial' | 'industrial' | 'services' | 'mosques'
export interface Section { key: SectionKey; code: 'RES' | 'COM' | 'IND' | 'SER'; path: string[]; category: string; type: 'residential' | 'commercial' | 'industrial' | 'services' }
/** path = words to follow down from P:\CVI, e.g. residential, then villas -> #2 Residential\Villas. */
export const SECTIONS: Section[] = [
  { key: 'residential', code: 'RES', path: ['residential'], category: 'Residential', type: 'residential' },
  { key: 'villas', code: 'RES', path: ['residential', 'villas'], category: 'Residential', type: 'residential' },
  { key: 'farms', code: 'RES', path: ['residential', 'farms'], category: 'Residential', type: 'residential' },
  { key: 'commercial', code: 'COM', path: ['commercial'], category: 'Commercial', type: 'commercial' },
  { key: 'industrial', code: 'IND', path: ['industrial'], category: 'Industrial', type: 'industrial' },
  { key: 'services', code: 'SER', path: ['services'], category: 'Services', type: 'services' },
  { key: 'mosques', code: 'SER', path: ['services', 'mosque'], category: 'Services', type: 'services' },
]
/** A component goes straight into its project's folder, so only the four plain sections. */
export const COMPONENT_SECTIONS: SectionKey[] = ['residential', 'commercial', 'industrial', 'services']
export const sectionOf = (key: unknown) => SECTIONS.find((s) => s.key === key)

const PROJECT_RE = /^(\d{3})-([A-Za-z]{3})-([A-Za-z0-9]{1,4})-(.+)$/
const COMPONENT_RE = /^(\d{2})-([A-Za-z]{3})-(.+)$/
export const CODE_RE = /^[A-Za-z0-9]{1,4}$/
/** Any folder that starts like a project uses up its number, also one ProjectNamer cannot read (097-NIC-...). */
export const NUMBERED_RE = /^(\d{3})-/

export interface KnownProject { number: number; code: string; name: string; folder: string }
export function parseProject(folder: string): KnownProject | null {
  const m = PROJECT_RE.exec(folder)
  if (m) return { number: Number(m[1]), code: m[3].toUpperCase(), name: m[4], folder }
  const n = NUMBERED_RE.exec(folder)
  return n ? { number: Number(n[1]), code: '', name: folder.slice(4), folder } : null
}
export function parseComponent(folder: string): KnownProject | null {
  const m = COMPONENT_RE.exec(folder)
  return m ? { number: Number(m[1]), code: '', name: m[3], folder } : null
}

/** What Windows refuses in a name is left out; dots and spaces at the end too (Windows drops them by itself). */
export const cleanFolderName = (text: string) =>
  // eslint-disable-next-line no-control-regex
  text.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim().replace(/[ .]+$/, '')

export const projectFolderName = (number: number, section: string, code: string, name: string) =>
  cleanFolderName(`${String(number).padStart(3, '0')}-${section}-${code.toUpperCase()}-${name.trim().toUpperCase()}`)
export const componentFolderName = (number: number, section: string, name: string) =>
  cleanFolderName(`${String(number).padStart(2, '0')}-${section}-${name.trim().toUpperCase()}`)

/** 'Kufa Residential Complex' -> 'KRC'; 'Al Hilla' -> 'AHL'. Letters only, as ProjectNamer does. */
export function suggestCode(name: string) {
  const words = name.toUpperCase().match(/[A-Z]+/g) ?? []
  if (!words.length) return (name.match(/\d/g) ?? []).slice(0, 3).join('')
  let code = words.map((w) => w[0]).join('')
  for (const w of words) for (const ch of w.slice(1)) if (code.length < 3) code += ch
  return code.slice(0, 3)
}

export const normalName = (name: string) => name.trim().toUpperCase().replace(/\s+/g, ' ')

/** 'AL ZAREEF RC' -> 'Al Zareef RC', the way the app lists projects. */
export const listedName = (name: string) => normalName(name.replace(/_/g, ' ')).split(' ').map((w, i) => {
  const low = w.toLowerCase()
  if (i && ['and', 'of', 'the'].includes(low)) return low
  if (['RC', 'CNC', 'MEP'].includes(w)) return w
  if (/^[A-Z0-9]{1,3}$/.test(w) && /\d/.test(w)) return w
  return w.split('-').map((x) => x.slice(0, 1) + x.slice(1).toLowerCase()).join('-')
}).join(' ')

export function lowestFree(used: Iterable<number>) {
  const taken = new Set(used)
  let n = 1
  while (taken.has(n)) n++
  return n
}

/** How alike two texts are, 0 to 1 (Python's difflib ratio: matching pieces, longest first). */
export function likeness(a: string, b: string): number {
  const same = (a0: number, a1: number, b0: number, b1: number): number => {
    let best = 0, ai = a0, bi = b0
    let prev = new Map<number, number>()
    for (let i = a0; i < a1; i++) {
      const now = new Map<number, number>()
      for (let j = b0; j < b1; j++) {
        if (a[i] !== b[j]) continue
        const k = (prev.get(j - 1) ?? 0) + 1
        now.set(j, k)
        if (k > best) { best = k; ai = i - k + 1; bi = j - k + 1 }
      }
      prev = now
    }
    return best ? best + same(a0, ai, b0, bi) + same(ai + best, a1, bi + best, b1) : 0
  }
  return a.length + b.length ? (2 * same(0, a.length, 0, b.length)) / (a.length + b.length) : 1
}

export type NamerWarning = { kind: 'same-name' | 'similar' | 'code'; folder: string; pct?: number }
/** What a person should see before making it. A used number is not here: it is refused. */
export function namerWarnings(name: string, code: string, known: KnownProject[]): NamerWarning[] {
  const mine = normalName(name), out: NamerWarning[] = []
  if (mine) for (const p of known) {
    const other = normalName(p.name)
    if (mine === other) { out.push({ kind: 'same-name', folder: p.folder }); continue }
    const r = likeness(mine, other)
    if (r >= 0.85) out.push({ kind: 'similar', folder: p.folder, pct: Math.floor(r * 100) })
  }
  const c = code.trim().toUpperCase()
  if (c) for (const p of known) if (p.code === c && normalName(p.name) !== mine) out.push({ kind: 'code', folder: p.folder })
  return out
}

// The project tracker (CVI_SOW_Tracker.xlsx): reading it, and adding rows by changing only the parts of the
// file that must change. Everything else in the workbook stays byte for byte. No Deno or browser APIs here.

export const TRACKER_FILE = 'CVI_SOW_Tracker.xlsx'
export const TRACKER_SHEET = 'SOW Tracker'
/** The text parts of the unzipped workbook: 'xl/workbook.xml' -> its XML. */
export type Parts = Record<string, string>
/** day = '2026-12-28' */
export interface TrackerRow { number: number; name: string; category: string; city: string; folder: string; day: string }

const HEADERS = { no: 'no.', name: 'project name', category: 'category', status: 'status', folder: 'folder location', city: 'city', activity: 'last activity' }
type Field = keyof typeof HEADERS
const NEEDED: Field[] = ['no', 'name', 'category', 'status', 'folder']
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const unesc = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e] ?? all)
const attr = (attrs: string, name: string) => { const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs); return m ? unesc(m[1]) : undefined }
const setAttr = (attrs: string, name: string, v: string) => attrs.replace(new RegExp(`((?:^|\\s)${name}=")[^"]*"`), (_, a: string) => `${a}${v}"`)
const texts = (xml: string) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unesc(m[1])).join('')
const colNumber = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)
const colLetters = (n: number): string => (n > 26 ? colLetters(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26))

interface Cell { col: number; attrs: string; body: string; text: string; formula: boolean }
interface Row { r: number; attrs: string; cells: Cell[] }
const stop = (why: string): never => { throw new Error(why) }

function sheetPath(p: Parts, name: string) {
  const tag = [...(p['xl/workbook.xml'] ?? '').matchAll(/<sheet\b([^>]*)\/?>/g)].find((m) => attr(m[1], 'name') === name)
  const id = tag && attr(tag[1], 'r:id')
  const rel = id && [...(p['xl/_rels/workbook.xml.rels'] ?? '').matchAll(/<Relationship\b([^>]*)\/?>/g)].find((m) => attr(m[1], 'Id') === id)
  const target = rel && attr(rel[1], 'Target')
  if (!target) return null
  const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`
  return p[path] === undefined ? null : path
}

function sheetRows(p: Parts, xml: string): Row[] {
  const shared = [...(p['xl/sharedStrings.xml'] ?? '').matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => texts(m[1] ?? ''))
  const data = /<sheetData>([\s\S]*)<\/sheetData>/.exec(xml)?.[1] ?? stop('tracker-shape')
  return [...data.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)].map((m) => ({
    r: Number(attr(m[1], 'r') ?? stop('tracker-shape')), attrs: m[1],
    cells: [...(m[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => {
      const ref = /^([A-Z]+)\d+$/.exec(attr(c[1], 'r') ?? '') ?? stop('tracker-shape')
      const body = c[2] ?? '', type = attr(c[1], 't')
      const v = unesc(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '')
      return { col: colNumber(ref![1]), attrs: c[1], body, formula: /<f[\s>/]/.test(body), text: type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? texts(body) : v }
    }),
  }))
}
const cellAt = (row: Row | undefined, col: number | undefined) => row?.cells.find((c) => c.col === col)
const cellXml = (c: Cell, r: number) => `<c${setAttr(c.attrs, 'r', `${colLetters(c.col)}${r}`)}${c.body ? `>${c.body}</c>` : '/>'}`
const rowXml = (row: Row) => `<row${setAttr(row.attrs, 'r', String(row.r))}>${row.cells.map((c) => cellXml(c, row.r)).join('')}</row>`
const textCell = (ref: string, s: string | undefined, v: string) =>
  `<c r="${ref}"${s ? ` s="${s}"` : ''}${v ? ` t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>` : '/>'}`

function columns(rows: Row[]) {
  const head = rows.find((x) => x.r === 1), map: Partial<Record<Field, number>> = {}
  for (const c of head?.cells ?? []) {
    const f = (Object.keys(HEADERS) as Field[]).find((k) => HEADERS[k] === c.text.trim().toLowerCase())
    if (f && !map[f]) map[f] = c.col
  }
  if (NEEDED.some((f) => !map[f])) stop('tracker-columns')
  return map as Partial<Record<Field, number>> & Record<'no' | 'name' | 'category' | 'status' | 'folder', number>
}
const numberIn = (row: Row, col: number) => { const s = cellAt(row, col)?.text.trim() ?? ''; return /^\d+$/.test(s) ? Number(s) : null }
const dataRows = (rows: Row[], no: number) => rows.filter((x) => x.r > 1 && cellAt(x, no)?.text.trim())

/** One spelling per city ('BAGHDAD' and 'baghdad' are the same), A to Z. */
export function distinctCities(list: string[]) {
  const seen = new Map<string, string>()
  for (const c of list.map((x) => x.trim()).filter(Boolean)) if (!seen.has(c.toLowerCase())) seen.set(c.toLowerCase(), c)
  return [...seen.values()].sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1))
}

export function readTracker(p: Parts): { numbers: number[]; cities: string[] } {
  const path = sheetPath(p, TRACKER_SHEET) ?? stop('tracker-sheet')
  const rows = sheetRows(p, p[path!]), cols = columns(rows), data = dataRows(rows, cols.no)
  return {
    numbers: data.map((x) => numberIn(x, cols.no)).filter((n): n is number => n !== null),
    cities: distinctCities(data.map((x) => cellAt(x, cols.city)?.text ?? '')),
  }
}

/** 'A1:H115' after a row was put in at pos. grow: a range that ends right above the new row takes it in. */
function moveRange(ref: string, pos: number, grow: boolean) {
  const parts = ref.split(':').map((x) => /^(\$?[A-Z]+\$?)(\d+)$/.exec(x))
  if (parts.some((x) => !x)) return ref
  const [a, b] = parts as RegExpExecArray[]
  const from = Number(a[2]), to = Number((b ?? a)[2])
  const start = from >= pos ? from + 1 : from
  const end = to >= pos || (grow && to === pos - 1 && to > 1) ? to + 1 : to
  return b || end !== start ? `${a[1]}${start}:${(b ?? a)[1]}${end}` : `${a[1]}${start}`
}

function addOne(p: Parts, path: string, row: TrackerRow): Parts {
  let xml = p[path]
  const rows = sheetRows(p, xml), cols = columns(rows), data = dataRows(rows, cols.no)
  if (data.some((x) => numberIn(x, cols.no) === row.number)) return p
  const last = data[data.length - 1], end = last?.r ?? 1
  // In number order. Formulas and merged cells would not follow rows that move, so then it goes at the bottom.
  const fixed = rows.some((x) => x.cells.some((c) => c.formula)) || /<(mergeCells|tableParts|legacyDrawing)\b/.test(xml)
  const after = data.find((x) => (numberIn(x, cols.no) ?? Infinity) > row.number)
  const pos = after && !fixed ? after.r : end + 1
  if (fixed && rows.some((x) => x.r >= pos && x.cells.some((c) => c.text || c.formula))) stop('tracker-shape')

  const dated = cols.activity ? [...data].reverse().find((x) => /^\d+(\.\d+)?$/.test(cellAt(x, cols.activity)?.text ?? '')) : undefined
  const values: Partial<Record<Field, string>> = {
    no: String(row.number).padStart(3, '0'), name: row.name, category: row.category, status: 'Not Started', folder: row.folder, city: row.city,
  }
  const width = Math.max(...Object.values(cols), ...(last?.cells.map((c) => c.col) ?? []))
  let cells = ''
  for (let c = 1; c <= width; c++) {
    const f = (Object.keys(cols) as Field[]).find((k) => cols[k] === c), ref = `${colLetters(c)}${pos}`
    const style = (from: Row | undefined) => { const x = cellAt(from, c); return x && attr(x.attrs, 's') }
    if (f === 'activity') {
      const s = style(dated ?? last), serial = Math.round((Date.parse(`${row.day}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 864e5)
      cells += `<c r="${ref}"${s ? ` s="${s}"` : ''}><v>${serial}</v></c>`
    } else cells += textCell(ref, style(last), f ? values[f] ?? '' : '')
  }
  const shape = last ? setAttr(last.attrs, 'r', String(pos)) : ` r="${pos}"`
  const above = rows.filter((x) => x.r < pos), below = rows.filter((x) => x.r >= pos && !(fixed && x.r === pos))
  const body = [...above.map(rowXml), `<row${shape}>${cells}</row>`, ...below.map((x) => rowXml({ ...x, r: fixed ? x.r : x.r + 1 }))].join('')
  const move = (ref: string, grow: boolean) => (fixed && !grow ? ref : moveRange(ref, pos, grow))
  const [before, rest] = [xml.slice(0, xml.indexOf('<sheetData>')), xml.slice(xml.indexOf('</sheetData>') + 12)]
  const many = (sqref: string) => sqref.split(/\s+/).map((r) => move(r, true)).join(' ')
  let tail = rest
    .replace(/(<autoFilter\b[^>]*?\sref=")([^"]*)"/, (_, a, ref) => `${a}${move(ref, true)}"`)
    .replace(/(<(?:conditionalFormatting|dataValidation)\b[^>]*?\ssqref=")([^"]*)"/g, (_, a, ref) => `${a}${many(ref)}"`)
    .replace(/(<hyperlink\b[^>]*?\sref=")([^"]*)"/g, (_, a, ref) => `${a}${move(ref, false)}"`)
  // A dropdown that ended higher up (D2:E99) still has to reach the new row.
  tail = tail.replace(/(<dataValidation\b[^>]*?\ssqref=")([^"]*)"/g, (all, a, sqref: string) => {
    const ranges = sqref.split(/\s+/).map((r) => /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(r)).filter((m): m is RegExpExecArray => !!m)
    const span = ranges.find((m) => [cols.category, cols.status].some((c) => colNumber(m[1]) <= c && c <= colNumber(m[3] ?? m[1])))
    if (!span || ranges.some((m) => Number(m[2]) <= pos && pos <= Number(m[4] ?? m[2]))) return all
    return `${a}${sqref} ${span[1]}${pos}:${span[3] ?? span[1]}${pos}"`
  })
  // The folder as a link, the way ProjectNamer writes it.
  const relPath = path.replace(/([^/]+)$/, '_rels/$1.rels')
  const rels = p[relPath] ?? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
  let id = 1
  while (rels.includes(`"rId${id}"`)) id++
  const rel = `<Relationship Id="rId${id}" Type="${REL}/hyperlink" Target="${esc(row.folder)}" TargetMode="External"/>`
  const link = `<hyperlink xmlns:r="${REL}" ref="${colLetters(cols.folder)}${pos}" r:id="rId${id}"/>`
  if (/<\/hyperlinks>/.test(tail)) tail = tail.replace('</hyperlinks>', () => `${link}</hyperlinks>`)
  else {
    const at = tail.search(/<(printOptions|pageMargins|pageSetup|headerFooter|rowBreaks|colBreaks|customProperties|cellWatches|ignoredErrors|smartTags|drawing|legacyDrawing|picture|oleObjects|controls|webPublishItems|tableParts|extLst)\b|<\/worksheet>/)
    tail = `${tail.slice(0, at)}<hyperlinks>${link}</hyperlinks>${tail.slice(at)}`
  }
  xml = before.replace(/(<dimension\b[^>]*?ref=")([^"]*)"/, (_, a, ref) => `${a}${move(ref, true)}"`) + `<sheetData>${body}</sheetData>` + tail
  const filterEnd = /<autoFilter\b[^>]*?\sref="[^"]*?(\d+)"/.exec(tail)?.[1]
  const book = p['xl/workbook.xml'].replace(/(<definedName\b[^>]*_FilterDatabase[^>]*>)([^<]*)(<)/g, (all, a, ref: string, z) =>
    filterEnd && ref.includes(TRACKER_SHEET) ? `${a}${ref.replace(/\d+$/, filterEnd)}${z}` : all)
  return {
    ...p, [path]: xml, 'xl/workbook.xml': book,
    [relPath]: /<Relationships\b[^>]*\/>/.test(rels) ? rels.replace(/(<Relationships\b[^>]*)\/>/, (_, a) => `${a}>${rel}</Relationships>`) : rels.replace('</Relationships>', () => `${rel}</Relationships>`),
  }
}

/** The Summary sheet's list of cities. Left as it is when the sheet does not look the way ProjectNamer makes it. */
function summaryCities(p: Parts): Parts {
  const path = sheetPath(p, 'Summary'), main = sheetPath(p, TRACKER_SHEET)
  if (!path || !main) return p
  const rows = sheetRows(p, p[path]), cols = columns(sheetRows(p, p[main]))
  const head = rows.find((x) => cellAt(x, 1)?.text === 'City' && cellAt(x, 2)?.text === 'Projects')
  const none = rows.find((x) => head && x.r > head.r && cellAt(x, 1)?.text === '(no city yet)')
  if (!cols.city || !head || !none || rows.some((x) => x.r > none.r && x.cells.some((c) => c.text || c.formula))) return p
  const { cities } = readTracker(p)
  const now = rows.filter((x) => x.r > head.r && x.r < none.r).map((x) => cellAt(x, 1)?.text ?? '')
  if (now.join('\n') === cities.join('\n')) return p
  const range = (c: number) => `'${TRACKER_SHEET}'!$${colLetters(c)}$2:$${colLetters(c)}$1000`
  const style = (c: number) => { const x = cellAt(none, c); return x ? attr(x.attrs, 's') : undefined }
  const line = (r: number, text: string, f: string) => `<row r="${r}">${textCell(`A${r}`, style(1), text)}<c r="B${r}"${style(2) ? ` s="${style(2)}"` : ''}><f>${esc(f)}</f></c></row>`
  const first = head.r + 1, end = head.r + cities.length
  const block = cities.map((c, i) => line(first + i, c, `COUNTIF(${range(cols.city!)},$A${first + i})`)).join('')
    + line(end + 1, '(no city yet)', `COUNTA(${range(cols.no)})${cities.length ? `-SUM(B${first}:B${end})` : ''}`)
  const xml = p[path]
  const out = xml.slice(0, xml.indexOf('<sheetData>') + 11) + rows.filter((x) => x.r <= head.r).map(rowXml).join('') + block + xml.slice(xml.indexOf('</sheetData>'))
  return { ...p, [path]: out.replace(/(<dimension\b[^>]*?ref="[A-Z]+\d+:[A-Z]+)\d+"/, (_, a) => `${a}${end + 1}"`) }
}

/** Put the rows in (a number already there is left alone). Gives back only the parts that changed; '' = take that part out. */
export function addTrackerRows(parts: Parts, add: TrackerRow[]): Parts {
  const path = sheetPath(parts, TRACKER_SHEET) ?? stop('tracker-sheet')
  let p = add.reduce((x, row) => addOne(x, path!, row), parts)
  if (p === parts) return {}
  p = summaryCities(p)
  // The counts in Summary are worked out again when Excel opens the file.
  const book = p['xl/workbook.xml']
  if (!/fullCalcOnLoad="1"/.test(book)) {
    p = { ...p, 'xl/workbook.xml': /<calcPr\b/.test(book) ? book.replace(/<calcPr\b/, '<calcPr fullCalcOnLoad="1"')
      : book.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>') }
  }
  // calcChain lists where the formulas were. Excel makes it again when it is missing, but calls a wrong one an error.
  if (p['xl/calcChain.xml']) {
    p = { ...p, 'xl/calcChain.xml': '',
      '[Content_Types].xml': p['[Content_Types].xml'].replace(/<Override\b[^>]*calcChain[^>]*\/>/, ''),
      'xl/_rels/workbook.xml.rels': p['xl/_rels/workbook.xml.rels'].replace(/<Relationship\b[^>]*calcChain[^>]*\/>/, '') }
  }
  return Object.fromEntries(Object.entries(p).filter(([k, v]) => parts[k] !== v))
}

// Making a project's folder in pCloud and its row in the tracker. The rules are in namerCore.ts, the
// workbook in trackerXml.ts. Every step can run twice: what is already there is kept, only what is missing is added.

export interface NamerTools {
  api(method: string, params: Record<string, string | number>): Promise<any>
  /** A file's bytes. */
  read(fileid: number): Promise<Uint8Array>
  /** Put a file in a folder, over the one with the same name (pCloud keeps the old one as a revision). */
  write(folderid: number, name: string, bytes: Uint8Array): Promise<{ size: number }>
  unzip(bytes: Uint8Array): Record<string, Uint8Array>
  zip(files: Record<string, Uint8Array>): Uint8Array
  /** The database, with the server's rights. */
  db: any
  topPath: string
  /** The folder of a project in the app, as a pCloud id (null: none, or not there). */
  projectFolder(projectId: string): Promise<number | null>
}
export interface FolderJob {
  id: string; project_id: string | null; kind: 'small' | 'big' | 'component'; number: number; section: SectionKey; code: string | null
  full_name: string; city: string | null; folder_name: string; parent_id: number; parent_path: string; folder_id: number | null
  details: Record<string, unknown>; state: 'running' | 'ready' | 'failed' | 'cancelled'; error: string | null
  tracker_state: 'none' | 'waiting' | 'written' | 'gone'; tracker_checked_at: string | null; tracker_adds: number; created_by: string | null; created_at: string
}
/** A refusal the person can act on. */
export const refuse = (error: string, more: Record<string, unknown> = {}) => Object.assign(new Error(error), { refusal: { error, ...more } })
const codeOf = (e: unknown) => (e as { code?: number | string }).code
const why = (e: unknown) => ((e as { detail?: string }).detail ?? (e as Error).message ?? 'error').slice(0, 300)
const EXISTS = 2004, NO_FOLDER = 2005
/** Excel keeps a ~$ file next to an open workbook. An old one was left behind by a crash. */
const LOCK_HOURS = 24
const WATCH_DAYS = 7, MAX_ADDS = 4

type Tree = Map<string, { id: number; folder: boolean; name: string }>
type Item = PcloudItem & { contents?: Item[]; hash?: number | string }

export function makeNamer(t: NamerTools) {
  const { api, db } = t
  const list = async (folderid: number, files = false): Promise<Item[]> =>
    (await api('listfolder', files ? { folderid } : { folderid, nofiles: 1 })).metadata.contents ?? []
  const sub = (items: Item[], name: string) => items.find((c) => c.isfolder && c.name === name) ?? items.find((c) => c.isfolder && c.name.toLowerCase() === name.toLowerCase())
  const done = async (q: PromiseLike<{ data: any; error: any }>) => { const { data, error } = await q; if (error) throw Object.assign(new Error(error.message), { code: error.code }); return data }
  const setJob = async (job: FolderJob, v: Partial<FolderJob> & Record<string, unknown>) => { Object.assign(job, v); await done(db.from('project_folders').update(v).eq('id', job.id)) }
  const inMinutes = (min: number) => new Date(Date.now() + min * 60e3).toISOString()

  /** P:\CVI and what is directly in it. */
  async function base() {
    if (!withinTop(`/${NAMER_BASE}`, t.topPath)) throw refuse('outside')
    const cvi = sub(await list(0), NAMER_BASE)
    if (!cvi) throw refuse('no-cvi-folder')
    const items = await list(cvi.folderid!, true)
    return { id: cvi.folderid!, items }
  }
  type Base = Awaited<ReturnType<typeof base>>
  const isProject = (name: string) => NUMBERED_RE.test(name) || !!parseComponent(name)
  const holders = (items: Item[], word: string) => items.filter((c) => c.isfolder && !isProject(c.name) && c.name.toLowerCase().includes(word)).sort((a, b) => (a.name < b.name ? -1 : 1))

  /** The category folder of a section: residential, then villas -> #2 Residential/Villas. */
  async function sectionFolder(b: Base, path: string[]) {
    const at = { id: b.id, path: `/${NAMER_BASE}` }
    for (const [i, word] of path.entries()) {
      const next = holders(i ? await list(at.id) : b.items, word)[0]
      if (!next) return null
      at.id = next.folderid!
      at.path = childPath(at.path, next.name)
    }
    return at
  }
  /** Every project folder: in P:\CVI, in the category folders, and in the folders inside those. */
  async function allProjects(b: Base): Promise<KnownProject[]> {
    const words = [...new Set(SECTIONS.map((s) => s.path[0]))]
    const found = b.items.filter((c) => c.isfolder && NUMBERED_RE.test(c.name)).map((c) => c.name)
    let level = [...new Map(words.flatMap((w) => holders(b.items, w)).map((c) => [c.folderid!, c])).values()]
    for (let depth = 0; depth < 4 && level.length; depth++) {
      const inside = (await Promise.all(level.map((c) => list(c.folderid!)))).flat().filter((c) => c.isfolder)
      found.push(...inside.filter((c) => NUMBERED_RE.test(c.name)).map((c) => c.name))
      level = inside.filter((c) => !isProject(c.name))
    }
    return found.map((n) => parseProject(n)!)
  }

  const XML = /\.(xml|rels)$/
  async function openTracker(b: Base) {
    const file = b.items.find((c) => !c.isfolder && c.name === TRACKER_FILE)
    if (!file) throw new Error('no-tracker')
    const zip = t.unzip(await t.read(file.fileid!)), text = new TextDecoder()
    const parts: Parts = Object.fromEntries(Object.entries(zip).filter(([k]) => XML.test(k)).map(([k, v]) => [k, text.decode(v)]))
    return { file, zip, parts, ...readTracker(parts) }
  }
  const openInExcel = (b: Base) => b.items.some((c) => !c.isfolder && c.name === `~$${TRACKER_FILE}` && Date.parse(c.modified ?? '') > Date.now() - LOCK_HOURS * 3600e3)

  /** The folder structure and templates every project starts from. */
  async function master(b: Base) {
    let items = b.items
    for (const name of MASTER_PATH) { const f = sub(items, name); if (!f) throw refuse('no-master'); items = await list(f.folderid!, true) }
    const structure = sub(items, MASTER_STRUCTURE), sow = items.find((c) => !c.isfolder && c.name === MASTER_SOW)
    if (!structure || !sow) throw refuse('no-master')
    return { structure: structure.folderid!, sow: sow.fileid! }
  }

  /** What the form needs: numbers in use, the next free one, known projects and cities. */
  async function info() {
    const b = await base()
    const [known, tracker, rows, jobs, places, ready] = await Promise.all([
      allProjects(b), openTracker(b).catch((e) => ({ numbers: null, cities: [] as string[], error: why(e) })),
      done(db.from('projects').select('code, location')) as Promise<{ code: string | null; location: string | null }[]>,
      done(db.from('project_folders').select('number, kind, state').in('state', ['running', 'failed'])) as Promise<FolderJob[]>,
      Promise.all(SECTIONS.map(async (s) => [s.key, (await sectionFolder(b, s.path))?.path ?? null] as const)),
      master(b).then(() => true, (e) => { if (e.refusal) return false; throw e }),
    ])
    const used = [...new Set([...known.map((p) => p.number), ...(tracker.numbers ?? []), ...rows.map((r) => Number(NUMBERED_RE.exec(r.code ?? '')?.[1] ?? 0)),
      ...jobs.filter((j) => j.kind !== 'component').map((j) => j.number)])].filter((n) => n > 0).sort((x, y) => x - y)
    return {
      b, known, used,
      // A tracker that cannot be read may hold numbers nobody else knows: then only past the highest one.
      next: tracker.numbers ? lowestFree(used) : (used[used.length - 1] ?? 0) + 1,
      cities: distinctCities([...tracker.cities, ...rows.map((r) => r.location ?? '')]),
      sections: Object.fromEntries(places) as Record<SectionKey, string | null>, master: ready, trackerError: 'error' in tracker ? tracker.error : null,
    }
  }

  const treeOf = (items: Item[], at = '', out: Tree = new Map()): Tree => {
    for (const c of items) {
      const path = at ? `${at}/${c.name}` : c.name
      out.set(path.toLowerCase(), { id: (c.isfolder ? c.folderid : c.fileid)!, folder: c.isfolder, name: c.name })
      if (c.isfolder) treeOf(c.contents ?? [], path, out)
    }
    return out
  }
  const wholeTree = async (folderid: number) => treeOf((await api('listfolder', { folderid, recursive: 1 })).metadata.contents ?? [])

  /** The standard structure, the templates and the SOW file with the folder's own name. */
  async function fill(job: FolderJob, folder: number, m: { structure: number; sow: number }) {
    const want = await wholeTree(m.structure)
    let have = await wholeTree(folder)
    if (!have.size) {
      await api('copyfolder', { folderid: m.structure, tofolderid: folder, copycontentonly: 1, noover: 1 })
      have = await wholeTree(folder)
    }
    // Anything a cut-off copy left out, folders before what is in them.
    for (const [path, w] of want) {
      if (have.has(path)) continue
      const up = path.includes('/') ? have.get(path.slice(0, path.lastIndexOf('/')))!.id : folder
      if (w.folder) have.set(path, { ...w, id: Number((await api('createfolderifnotexists', { folderid: up, name: w.name })).metadata.folderid) })
      else { await api('copyfile', { fileid: w.id, tofolderid: up, toname: w.name, noover: 1 }).catch((e) => { if (codeOf(e) !== EXISTS) throw e }); have.set(path, w) }
    }
    const sow = have.get('sup/sow'), name = `${job.folder_name}.xlsx`
    if (sow && !have.has(`sup/sow/${name.toLowerCase()}`)) {
      await api('copyfile', { fileid: m.sow, tofolderid: sow.id, toname: name, noover: 1 }).catch((e) => { if (codeOf(e) !== EXISTS) throw e })
    }
  }

  /** Do whatever is still to do for one folder. Stops at the first problem and writes it down. */
  async function finish(job: FolderJob, fresh: boolean): Promise<FolderJob> {
    const mine = await done(db.from('project_folders').update({ busy_until: inMinutes(4) }).eq('id', job.id)
      .or(`busy_until.is.null,busy_until.lt.${new Date().toISOString()}`).select('id'))
    if (!mine?.length) throw refuse('busy')
    try {
      const m = job.kind === 'big' ? null : await master(await base())
      if (!job.folder_id) {
        let id: number
        try { id = Number((await api('createfolder', { folderid: job.parent_id, name: job.folder_name })).metadata.folderid) }
        catch (e) {
          const there = codeOf(e) === EXISTS && !fresh ? sub(await list(job.parent_id), job.folder_name) : undefined
          // Made by us just before we were cut off: still empty. Anything else is somebody's folder.
          if (!there || (await list(there.folderid!, true)).length) throw codeOf(e) === EXISTS ? refuse('folder-exists') : e
          id = there.folderid!
        }
        await setJob(job, { folder_id: id })
      }
      if (job.kind !== 'component' && !job.project_id) {
        const s = sectionOf(job.section)!, code = `${String(job.number).padStart(3, '0')}-${s.code}-${job.code}`
        const path = childPath(job.parent_path, job.folder_name)
        const add = (details: Record<string, unknown>) => done(db.from('projects').insert({
          code, name: listedName(job.full_name), type: s.type, status: 'active', location: job.city, created_by: job.created_by,
          folder_id: job.folder_id, folder_path: `P:${path.replace(/\//g, '\\')}`, ...details,
        }).select('id').single())
        const row = await add(job.details).catch(async (e) => {
          // Added a moment before we were cut off, or by ProjectNamer.
          const had = codeOf(e) === '23505' ? await done(db.from('projects').select('id').eq('code', code).maybeSingle()) : null
          // Or its company or lead was removed meanwhile: the folder is there, so the project goes in without them.
          return had ?? add({})
        })
        await setJob(job, { project_id: row.id })
      }
      if (m) await fill(job, job.folder_id!, m)
      await setJob(job, { state: 'ready', error: null, busy_until: null })
    } catch (e) {
      // No folder was made and pCloud said why: nothing to finish, and the number is free again. Without an answer
      // the folder may be there after all, so that can be finished.
      const refused = (e as any).refusal ?? codeOf(e) !== undefined
      const over = !job.folder_id && refused && (fresh || (e as any).refusal?.error === 'folder-exists')
      await setJob(job, { state: over ? 'cancelled' : 'failed', error: (e as any).refusal?.error ?? why(e), busy_until: null })
      if (!job.folder_id || (job.kind !== 'component' && !job.project_id)) throw e
      console.error('project folder', job.id, why(e))
    }
    return job
  }

  const text = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  const start = async (row: Record<string, unknown>) => {
    try { return await done(db.from('project_folders').insert(row).select('*').single()) as FolderJob }
    catch (e) { throw codeOf(e) === '23505' ? refuse('number-taken') : e }
  }

  async function createProject(q: any, by: { id: string; department_id: string | null }) {
    const name = text(q.name, 150), code = text(q.code, 10).toUpperCase(), city = text(q.city, 60), number = Number(q.number), s = sectionOf(q.section)
    if (!name) throw refuse('no-name')
    if (!CODE_RE.test(code)) throw refuse('bad-code')
    if (!city) throw refuse('no-city')
    if (!s) throw refuse('bad-request')
    if (!Number.isInteger(number) || number < 1 || number > 999) throw refuse('bad-number')
    const now = await info()
    if (now.used.includes(number)) throw refuse('number-taken', { next: now.next })
    const place = await sectionFolder(now.b, s.path)
    if (!place) throw refuse('no-category')
    if (!q.big && !now.master) throw refuse('no-master')
    const warnings = namerWarnings(name, code, now.known)
    if (warnings.length && !q.confirmed) throw refuse('confirm', { warnings })
    const folder_name = projectFolderName(number, s.code, code, name)
    const job = await start({
      kind: q.big ? 'big' : 'small', number, section: s.key, code, full_name: name, city, folder_name, parent_id: place.id, parent_path: place.path, created_by: by.id,
      details: { company_id: q.company_id || null, lead_id: q.lead_id || null, department_id: by.department_id },
    })
    await finish(job, true)
    await syncTracker(true).catch((e) => console.error('tracker', why(e)))
    return job
  }

  async function components(projectId: string) {
    const id = await t.projectFolder(projectId)
    if (!id) throw refuse('no-project-folder')
    const known = (await list(id)).filter((c) => c.isfolder).map((c) => parseComponent(c.name)).filter((c): c is KnownProject => !!c).sort((x, y) => x.number - y.number)
    return { id, known, next: Math.max(0, ...known.map((c) => c.number)) + 1 }
  }
  async function createComponent(q: any, by: { id: string }, pathOf: (id: number) => Promise<string>) {
    const name = text(q.name, 150), number = Number(q.number), s = sectionOf(q.section)
    if (!name) throw refuse('no-name')
    if (!s || !COMPONENT_SECTIONS.includes(s.key)) throw refuse('bad-request')
    if (!Number.isInteger(number) || number < 1 || number > 99) throw refuse('bad-number')
    const at = await components(String(q.projectid ?? ''))
    if (at.known.some((c) => c.number === number)) throw refuse('number-taken', { next: at.next })
    const warnings = namerWarnings(name, '', at.known)
    if (warnings.length && !q.confirmed) throw refuse('confirm', { warnings })
    const job = await start({
      kind: 'component', number, section: s.key, full_name: name, folder_name: componentFolderName(number, s.code, name), parent_id: at.id, parent_path: await pathOf(at.id),
      project_id: String(q.projectid), tracker_state: 'none', created_by: by.id,
    })
    return finish(job, true)
  }

  async function finishById(id: string) {
    const job = await done(db.from('project_folders').select('*').eq('id', id).maybeSingle()) as FolderJob | null
    if (!job || job.state === 'cancelled') throw refuse('missing')
    if (job.state !== 'ready') await finish(job, false)
    await syncTracker(true).catch((e) => console.error('tracker', why(e)))
    return job
  }

  /**
   * Put the waiting rows in the tracker, and look after the new ones for a week: somebody who had the file
   * open in Excel and saves later takes our row out again. Does nothing (one small question) when none is due.
   */
  async function syncTracker(now = false) {
    const ago = (min: number) => new Date(Date.now() - min * 60e3).toISOString()
    const rows = (await done(db.from('project_folders').select('*').eq('state', 'ready').in('tracker_state', ['waiting', 'written'])
      .gte('created_at', ago(60 * 24 * 60)).order('number').limit(200)) as FolderJob[])
    const due = rows.filter((r) => r.tracker_state === 'waiting' ? now || !r.tracker_checked_at || r.tracker_checked_at < ago(5)
      : r.created_at > ago(WATCH_DAYS * 24 * 60) && r.tracker_adds < MAX_ADDS && (r.tracker_checked_at ?? '') < ago(60))
    if (!due.length) return
    const mine = await done(db.from('pcloud_config').update({ tracker_busy_until: inMinutes(2) }).eq('id', 1)
      .or(`tracker_busy_until.is.null,tracker_busy_until.lt.${new Date().toISOString()}`).select('id'))
    if (!mine?.length) return
    const checked = () => ({ tracker_checked_at: new Date().toISOString() })
    try {
      const b = await base()
      if (openInExcel(b)) throw new Error('open')
      const tr = await openTracker(b)
      const add: FolderJob[] = []
      for (const r of due) {
        if (tr.numbers.includes(r.number)) { await setJob(r, { tracker_state: 'written', tracker_error: null, ...checked() }); continue }
        const [project, folder] = await Promise.all([
          r.project_id ? done(db.from('projects').select('id, deleted_at').eq('id', r.project_id).maybeSingle()) : null,
          list(r.folder_id!).then(() => true, (e) => { if (codeOf(e) === NO_FOLDER) return false; throw e }),
        ])
        if (!project || project.deleted_at || !folder) await setJob(r, { tracker_state: 'gone', ...checked() })
        else add.push(r)
      }
      if (!add.length) return
      const changed = addTrackerRows(tr.parts, add.map((r) => ({
        number: r.number, name: r.full_name, category: sectionOf(r.section)!.category, city: r.city ?? '',
        folder: `P:${childPath(r.parent_path, r.folder_name).replace(/\//g, '\\')}`,
        day: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad' }).format(new Date(r.created_at)),
      })))
      const files = { ...tr.zip }, enc = new TextEncoder()
      for (const [k, v] of Object.entries(changed)) { if (v) files[k] = enc.encode(v); else delete files[k] }
      const bytes = t.zip(files)
      // Read the new file back before it goes anywhere: every old number and every new one must be in it.
      const back = t.unzip(bytes), dec = new TextDecoder()
      const seen = readTracker(Object.fromEntries(Object.entries(back).filter(([k]) => XML.test(k)).map(([k, v]) => [k, dec.decode(v)]))).numbers
      if (seen.length !== tr.numbers.length + add.length || [...tr.numbers, ...add.map((r) => r.number)].some((n) => !seen.includes(n))) throw new Error('tracker-check')

      const stamp = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
        .format(new Date()).replace(/[-:]/g, '').replace(/\D+/, '_') + `_${String(Date.now() % 1000).padStart(3, '0')}`
      const backups = Number((await api('createfolderifnotexists', { folderid: b.id, name: '_TrackerBackups' })).metadata.folderid)
      await api('copyfile', { fileid: tr.file.fileid!, tofolderid: backups, toname: TRACKER_FILE.replace('.xlsx', `_${stamp}.xlsx`), noover: 1 })
      // Opened or saved by somebody while we worked: leave it, the next try starts from their version.
      const again = { id: b.id, items: await list(b.id, true) }
      const live = again.items.find((c) => !c.isfolder && c.name === TRACKER_FILE)
      if (openInExcel(again)) throw new Error('open')
      if (String(live?.hash) !== String(tr.file.hash)) throw new Error('changed')
      const put = await t.write(b.id, TRACKER_FILE, bytes)
      if (put.size !== bytes.length) throw new Error('tracker-upload')
      for (const r of add) await setJob(r, { tracker_state: 'written', tracker_error: null, tracker_adds: r.tracker_adds + 1, ...checked() })
    } catch (e) {
      for (const r of due) if (r.tracker_state === 'waiting') await setJob(r, { tracker_error: why(e), ...checked() })
      if (!['open', 'changed'].includes((e as Error).message)) throw e
    } finally {
      await db.from('pcloud_config').update({ tracker_busy_until: null }).eq('id', 1)
    }
  }

  return { info, createProject, components, createComponent, finishById, syncTracker }
}
// ── end of ProjectNamer ──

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
    server.from('profiles').select('role, active, department_id').eq('id', who.user.id).maybeSingle(),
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
  /** A project's folder: by its id while that is still there, else by its saved path. */
  const projectFolder = async (projectId: string): Promise<number | null> => {
    const { data: project } = await server.from('projects').select('folder_id, folder_path').eq('id', projectId).maybeSingle()
    let home = Number(project?.folder_id) || null
    if (home) { try { await livePath(home) } catch (e) { if ((e as { code?: number }).code !== 2005) throw e; home = null } }
    return home ?? folderAt(cloudPath(project?.folder_path))
  }

  let body: { action?: string; folderid?: number; fileid?: number; fromRoot?: boolean; taskid?: string; ids?: string[]; id?: string; projectid?: string }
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

    const namer = makeNamer({
      api, db: server, topPath, projectFolder,
      unzip: (b) => unzipSync(b), zip: (f) => zipSync(f),
      read: async (fileid) => {
        const l = await api('getfilelink', { fileid })
        const r = await fetch(`https://${l.hosts[0]}${l.path}`)
        if (!r.ok) throw new Error(`download ${r.status}`)
        return new Uint8Array(await r.arrayBuffer())
      },
      write: async (folderid, filename, bytes) => {
        const form = new FormData()
        form.append('file', new Blob([bytes as BlobPart]), filename)
        const q = new URLSearchParams({ access_token: cfg.token, folderid: String(folderid), filename, nopartial: '1' })
        const j = await (await fetch(`https://${cfg.host}/uploadfile?${q}`, { method: 'POST', body: form })).json()
        if (j.result !== 0) throw Object.assign(new Error(`pcloud-${j.result}`), { code: j.result, detail: `${j.result} ${j.error ?? ''}`.trim() })
        return { size: Number(j.metadata?.[0]?.size) }
      },
    })
    if (['namer-info', 'project-create', 'component-list', 'component-create', 'folder-finish', 'tracker-sync'].includes(body.action ?? '')) {
      if (!EXPORT_ROLES.includes(me.role)) return reply({ error: 'not-allowed' }, 403)
      const by = { id: who.user.id, department_id: me.department_id as string | null }
      if (body.action === 'namer-info') { const { b: _, ...info } = await namer.info(); return reply(info) }
      if (body.action === 'project-create') return reply({ ok: true, job: await namer.createProject(body, by) })
      if (body.action === 'component-list') { const { id: _, ...parts } = await namer.components(String(body.projectid ?? '')); return reply(parts) }
      if (body.action === 'component-create') return reply({ ok: true, job: await namer.createComponent(body, by, livePath) })
      if (body.action === 'folder-finish') return reply({ ok: true, job: await namer.finishById(String(body.id ?? '')) })
      await namer.syncTracker(true)
      return reply({ ok: true })
    }
    await later(namer.syncTracker().catch((e) => console.error('tracker', (e as Error).message)))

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

      // Where EXP goes: the project's folder, or P:\CVI for a task without a project.
      let home: number | null
      if (task.project_id) {
        home = await projectFolder(task.project_id)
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
    const refusal = (e as { refusal?: Record<string, unknown> }).refusal
    if (refusal) return reply(refusal, 409)
    const code = (e as { code?: number }).code
    console.error('pcloud', body.action, (e as Error).message, cfg.host)
    if (code !== undefined && TOKEN_GONE.includes(code)) return reply({ error: 'token-expired', detail: `pcloud ${code} @ ${cfg.host}` }, 409)
    if (code === 2005 || code === 2009) return reply({ error: 'missing' }, 404)
    return reply({ error: (e as Error).message }, 502)
  }
})
