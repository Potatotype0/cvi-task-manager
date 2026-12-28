import type { Parts } from '../../supabase/functions/_shared/trackerXml'

// A small tracker in both ways it is really saved: by ProjectNamer (texts in the cells) and by Excel (shared texts).
export const HEAD = ['No.', 'Project Name', 'Category', 'City', 'Status', 'Notes', 'Folder Location', 'Last Activity']
export type R = [string, string, string, string, string, string, string, number]
export const ROWS: R[] = [
  ['001', 'Airport & Co', 'Commercial', '', 'Done', 'see <mail>', 'P:\\CVI\\#3 Commercial\\001-COM-KIA-AIRPORT', 46334],
  ['002', 'Housing', 'Residential', 'NAJAF', 'On Hold', '', 'P:\\CVI\\#2 Residential\\002-RES-HOU-HOUSING', 46335],
  ['004', 'Farm', 'Residential', 'baghdad', '', '', 'P:\\CVI\\#2 Residential\\Farms\\004-RES-FAR-FARM', 46336],
]
const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
export function book(excel: boolean, over: { rows?: R[]; head?: string[]; dv?: string; extra?: string } = {}): Parts {
  const rows = over.rows ?? ROWS, strings: string[] = []
  const cell = (ref: string, v: string | number, s: number) => {
    if (v === '') return `<c r="${ref}" s="${s}"/>`
    if (typeof v === 'number') return excel ? `<c r="${ref}" s="${s}"><v>${v}</v></c>` : `<c r="${ref}" s="${s}" t="n"><v>${v}</v></c>`
    if (!excel) return `<c r="${ref}" s="${s}" t="inlineStr"><is><t>${x(v)}</t></is></c>`
    strings.push(v); return `<c r="${ref}" s="${s}" t="s"><v>${strings.length - 1}</v></c>`
  }
  const line = (r: number, vals: (string | number)[]) => `<row r="${r}"${excel ? ' spans="1:8" ht="15"' : ''}>${vals.map((v, i) => cell(`${'ABCDEFGH'[i]}${r}`, v, r === 1 ? 1 : 10 * r + i)).join('')}</row>`
  const n = rows.length + 1
  const sheet = `<worksheet xmlns="m"${excel ? ' xmlns:r="r"' : ''}><dimension ref="A1:H${n}"/><cols><col min="1" max="1" width="8"/></cols><sheetData>${[over.head ?? HEAD, ...rows].map((v, i) => line(i + 1, v)).join('')}</sheetData>`
    + `<autoFilter ref="A1:H${n}"/>${over.extra ?? ''}<dataValidations count="2"><dataValidation type="list" sqref="C2:C${n}"/><dataValidation sqref="${over.dv ?? `E2:E${n}`}" type="list"/></dataValidations>`
    + `<hyperlinks>${rows.map((_, i) => `<hyperlink ref="G${i + 2}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks><pageMargins left="1"/></worksheet>`
  const f = (s: string) => `<f>${s}</f>`
  const sum = `<worksheet><dimension ref="A1:F8"/><sheetData><row r="1">${cell('A1', 'Summary', 5)}</row><row r="4">${cell('A4', 'City', 6)}${cell('B4', 'Projects', 6)}</row>`
    + `<row r="5">${cell('A5', 'baghdad', 7)}<c r="B5" s="8">${f("COUNTIF('SOW Tracker'!$D$2:$D$1000,$A5)")}<v>1</v></c></row><row r="6">${cell('A6', 'NAJAF', 7)}<c r="B6" s="8">${f("COUNTIF('SOW Tracker'!$D$2:$D$1000,$A6)")}</c></row>`
    + `<row r="7">${cell('A7', '(no city yet)', 7)}<c r="B7" s="8">${f("COUNTA('SOW Tracker'!$A$2:$A$1000)-SUM(B5:B6)")}</c></row></sheetData></worksheet>`
  return {
    '[Content_Types].xml': `<Types>${excel ? '<Override PartName="/xl/calcChain.xml" ContentType="c"/>' : ''}</Types>`,
    'xl/workbook.xml': `<workbook><sheets><sheet name="SOW Tracker" sheetId="1" r:id="rId1"/><sheet r:id="rId2" sheetId="2" name="Summary"/></sheets>${excel ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'SOW Tracker'!$A$1:$H$${n}</definedName></definedNames>` : ''}<calcPr calcId="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships><Relationship Id="rId1" Target="${excel ? 'worksheets/sheet1.xml' : '/xl/worksheets/sheet1.xml'}"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/>${excel ? '<Relationship Id="rId9" Target="calcChain.xml"/>' : ''}</Relationships>`,
    'xl/worksheets/sheet1.xml': sheet, 'xl/worksheets/sheet2.xml': sum,
    'xl/worksheets/_rels/sheet1.xml.rels': `<Relationships>${rows.map((r, i) => `<Relationship Id="rId${i + 1}" Target="${x(r[6])}"/>`).join('')}</Relationships>`,
    ...(excel ? { 'xl/sharedStrings.xml': `<sst>${strings.map((s) => `<si><t>${x(s)}</t></si>`).join('')}</sst>`, 'xl/calcChain.xml': '<calcChain/>' } : {}),
  }
}
