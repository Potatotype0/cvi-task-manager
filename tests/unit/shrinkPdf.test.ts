import { describe, expect, it } from 'vitest'
import { isPdf, pageScale, PDF_DPI, PDF_MAX_PX, shrinkPdf } from '@/features/tasks/shrinkPdf'

describe('shrinkPdf', () => {
  it('draws A4 at 150 DPI', () => {
    expect(pageScale(595, 842)).toBeCloseTo(PDF_DPI / 72)
  })
  it('caps huge drawing sheets so phones do not run out of memory', () => {
    const s = pageScale(3370, 2384) // A0
    expect(3370 * s).toBeLessThanOrEqual(PDF_MAX_PX + 1)
  })
  it('knows a PDF by type or by name', () => {
    expect(isPdf(new File([''], 'a.PDF'))).toBe(true)
    expect(isPdf(new File([''], 'a.png', { type: 'image/png' }))).toBe(false)
  })
  it('leaves small PDFs and other files alone', async () => {
    const small = new File(['x'], 'a.pdf', { type: 'application/pdf' })
    expect(await shrinkPdf(small)).toBe(small)
    const txt = new File(['x'], 'a.txt')
    expect(await shrinkPdf(txt)).toBe(txt)
  })
})
