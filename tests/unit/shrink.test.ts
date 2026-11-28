import { describe, expect, it } from 'vitest'
import { fitWithin, MAX_UPLOAD_BYTES } from '@/features/tasks/shrink'

describe('photo shrinking', () => {
  it('keeps the longest side at 2000 px and the shape', () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 2000, height: 1500 })
    expect(fitWithin(3024, 4032)).toEqual({ width: 1500, height: 2000 })
  })
  it('leaves small photos alone', () => {
    expect(fitWithin(1200, 900)).toEqual({ width: 1200, height: 900 })
  })
  it('keeps the 10 MB upload cap', () => {
    expect(MAX_UPLOAD_BYTES).toBe(10 * 1024 * 1024)
  })
})
