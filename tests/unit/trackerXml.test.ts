import { describe, expect, it } from 'vitest'
import { addTrackerRows, distinctCities, readTracker, type Parts, type TrackerRow } from '../../supabase/functions/_shared/trackerXml'
import { HEAD, ROWS, book, type R } from './trackerBook'

const row = (number: number, over: Partial<TrackerRow> = {}): TrackerRow =>
  ({ number, name: 'Bridge <A> & B', category: 'Services', city: 'Hilla', folder: `P:\\CVI\\#5 Services\\00${number}-SER-BRI-BRIDGE`, day: '2026-12-28', ...over })
const S1 = 'xl/worksheets/sheet1.xml', RELS = 'xl/worksheets/_rels/sheet1.xml.rels'
/** Where each project's folder link really goes. */
const links = (p: Parts) => Object.fromEntries([...p[S1].matchAll(/<hyperlink [^>]*?ref="([^"]+)" r:id="([^"]+)"/g)].map((m) => [m[1], new RegExp(`Id="${m[2]}"[^>]*Target="([^"]*)"`).exec(p[RELS])![1].match(/\d{3}-/)![0]]))

describe.each([['ProjectNamer', false], ['Excel', true]])('a tracker saved by %s', (_, excel) => {
  it('reads numbers and cities', () => {
    expect(readTracker(book(excel))).toEqual({ numbers: [1, 2, 4], cities: ['baghdad', 'NAJAF'] })
  })
  it('adds the next project at the bottom: link, dropdowns, filter, date and look', () => {
    const before = book(excel), p = { ...before, ...addTrackerRows(before, [row(5)]) }, s = p[S1]
    expect(readTracker(p)).toEqual({ numbers: [1, 2, 4, 5], cities: ['baghdad', 'Hilla', 'NAJAF'] })
    expect(s).toContain('<c r="A5" s="40" t="inlineStr"><is><t xml:space="preserve">005</t></is></c>')
    expect(s).toContain('Bridge &lt;A&gt; &amp; B')
    expect(s).toContain('Not Started')
    expect(s).toContain('<c r="H5" s="47"><v>46384</v></c>')
    expect(s).toContain('<autoFilter ref="A1:H5"/>'); expect(s).toContain('sqref="C2:C5"'); expect(s).toContain('sqref="E2:E5"'); expect(s).toContain('<dimension ref="A1:H5"/>')
    expect(links(p)).toEqual({ G2: '001-', G3: '002-', G4: '004-', G5: '005-' })
    if (excel) expect(p['xl/workbook.xml']).toContain("'SOW Tracker'!$A$1:$H$5<")
    // The rows that were there are the same, to the letter.
    const old = before[S1]
    expect(s).toContain(old.slice(old.indexOf('<row r="1"'), old.indexOf('</sheetData>')))
  })
  it('a freed number goes in its place, and everything below moves with it', () => {
    const before = book(excel), p = { ...before, ...addTrackerRows(before, [row(3), row(5)]) }
    expect(readTracker(p).numbers).toEqual([1, 2, 3, 4, 5])
    expect(links(p)).toEqual({ G2: '001-', G3: '002-', G4: '003-', G5: '004-', G6: '005-' })
    expect([...p[S1].matchAll(/<row r="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([1, 2, 3, 4, 5, 6])
    expect(p[S1]).toContain('<autoFilter ref="A1:H6"/>')
    // Farm keeps its own colours (style 40) in its new row.
    expect(p[S1]).toContain('<c r="A5" s="40"')
  })
  it('the Summary gets the new city, and the counts are worked out again', () => {
    const before = book(excel), out = addTrackerRows(before, [row(5)]), sum = out['xl/worksheets/sheet2.xml']
    expect(sum).toContain(`Hilla</t></is></c><c r="B6" s="8"><f>COUNTIF('SOW Tracker'!$D$2:$D$1000,$A6)</f></c>`)
    expect(sum).toContain(`<c r="B8" s="8"><f>COUNTA('SOW Tracker'!$A$2:$A$1000)-SUM(B5:B7)</f></c>`)
    expect(out['xl/workbook.xml']).toContain('fullCalcOnLoad="1"')
    if (excel) { expect(out['xl/calcChain.xml']).toBe(''); expect(out['[Content_Types].xml']).not.toContain('calcChain'); expect(out['xl/_rels/workbook.xml.rels']).not.toContain('calcChain') }
  })
  it('a number already there changes nothing', () => {
    expect(addTrackerRows(book(excel), [row(2)])).toEqual({})
  })
})

describe('a tracker changed by hand', () => {
  it('a renamed column is refused, a moved one is followed', () => {
    expect(() => readTracker(book(true, { head: ['No.', 'Name', ...HEAD.slice(2)] }))).toThrow('tracker-columns')
    const swap = (r: (string | number)[]) => [r[1], r[0], ...r.slice(2)] as R
    const b = book(true, { head: swap(HEAD) as unknown as string[], rows: ROWS.map(swap) })
    expect(readTracker({ ...b, ...addTrackerRows(b, [row(5)]) }).numbers).toEqual([1, 2, 4, 5])
  })
  it('a dropdown that stopped too early reaches the new row', () => {
    expect(addTrackerRows(book(false, { dv: 'E2:F3' }), [row(5)])[S1]).toContain('sqref="E2:F3 E5:F5"')
  })
  it('with merged cells nothing is moved: the row goes to the bottom', () => {
    const b = book(true, { extra: '<mergeCells count="1"><mergeCell ref="A2:A2"/></mergeCells>' })
    expect(readTracker({ ...b, ...addTrackerRows(b, [row(3)]) }).numbers).toEqual([1, 2, 4, 3])
  })
  it('no projects yet', () => {
    const b = book(false, { rows: [] })
    expect(readTracker({ ...b, ...addTrackerRows(b, [row(1)]) }).numbers).toEqual([1])
  })
  it('no tracker sheet', () => { expect(() => readTracker({})).toThrow('tracker-sheet') })
  it('one spelling per city', () => { expect(distinctCities(['NAJAF', 'baghdad', ' ', 'BAGHDAD', 'najaf '])).toEqual(['baghdad', 'NAJAF']) })
})
