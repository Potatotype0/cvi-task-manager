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
