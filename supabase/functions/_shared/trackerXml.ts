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
