import { describe, expect, it } from 'vitest'
import { fitWithin, KEEP_UNDER_BYTES, MAX_SIDE, MAX_UPLOAD_BYTES, QUALITY } from '@/features/tasks/shrink'

describe('photo shrinking', () => {
  it('keeps the longest side at 1600 px and the shape', () => {
    expect(MAX_SIDE).toBe(1600)
    expect(fitWithin(4032, 3024)).toEqual({ width: 1600, height: 1200 })
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600 })
    expect(fitWithin(4000, 1000)).toEqual({ width: 1600, height: 400 })
  })
  it('uses 78% JPEG and keeps photos already under 400 KB', () => {
    expect(QUALITY).toBe(0.78)
    expect(KEEP_UNDER_BYTES).toBe(400 * 1024)
  })
  it('leaves small photos alone', () => {
    expect(fitWithin(1200, 900)).toEqual({ width: 1200, height: 900 })
    expect(fitWithin(1600, 1200)).toEqual({ width: 1600, height: 1200 })
  })
  it('keeps the 10 MB upload cap', () => {
    expect(MAX_UPLOAD_BYTES).toBe(10 * 1024 * 1024)
  })
})
