import { describe, expect, it } from 'vitest'
import { buildXlsx, crc32, sheetXml } from '@/features/backup/xlsx'
import { BACKUP_SHEETS } from '@/features/backup/exportExcel'

const text = (b: Uint8Array) => new TextDecoder().decode(b)

describe('Excel backup file', () => {
  it('computes the zip checksum', () => {
    expect(crc32(new TextEncoder().encode('hello'))).toBe(0x3610a686)
  })
  it('writes a real xlsx (zip) with one sheet per table', () => {
    const file = buildXlsx([
      { name: 'Tasks', rows: [['Title', 'Due'], ['مخطط الواجهة', '2026-12-01']] },
      { name: 'People', rows: [['Name'], ['Sara']] },
    ])
    expect([...file.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]) // PK..
    const s = text(file)
    for (const part of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml'])
      expect(s).toContain(part)
    expect(s).toContain('name="Tasks"')
    expect(s).toContain('name="People"')
  })
  it('escapes text and keeps Arabic', () => {
    const xml = sheetXml([['A & B <c>', 'مخطط']])
    expect(xml).toContain('A &amp; B &lt;c&gt;')
    expect(xml).toContain('مخطط')
    expect(xml).toContain('t="inlineStr"')
  })
  it('writes numbers as numbers and empty cells as nothing', () => {
    const xml = sheetXml([[3, null, '']])
    expect(xml).toContain('<c r="A1"><v>3</v></c>')
    expect(xml).not.toContain('r="B1"')
  })
  it('backs up every table the owner needs', () => {
    expect(BACKUP_SHEETS).toEqual(['Tasks', 'Projects', 'Rounds', 'Requests', 'People', 'Activity'])
  })
})
