import { describe, expect, it } from 'vitest'
import { acceptFor, fileMatches } from '@/lib/fileTypes'

describe('file types to hand in', () => {
  it('builds the file chooser filter from the chosen types', () => {
    expect(acceptFor(['pdf'])).toBe('.pdf,application/pdf')
    expect(acceptFor(['revit', 'excel'])).toBe('.rvt,.rfa,.rte,.xls,.xlsx,.csv')
    expect(acceptFor([])).toBeUndefined() // any file
    expect(acceptFor(['autocad'])).toBe('.dwg,.dxf')
    expect(acceptFor(['image'])).toContain('image/*')
    expect(acceptFor(['video'])).toContain('.mov')
  })
  it('tells whether a handed-in file is one of the types', () => {
    expect(fileMatches('Plan-R2.RVT', 'revit')).toBe(true)
    expect(fileMatches('deck.pptx', 'pptx')).toBe(true)
    expect(fileMatches('deck.ppt', 'pptx')).toBe(true)
    expect(fileMatches('sheet.pdf', 'excel')).toBe(false)
    expect(fileMatches('site.HEIC', 'image')).toBe(true)
    expect(fileMatches('plan.dwg', 'autocad')).toBe(true)
  })
})
