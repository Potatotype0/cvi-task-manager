import { describe, expect, it } from 'vitest'
import { clampZoom, MAX_ZOOM, MIN_ZOOM } from '@/components/imageZoom'

describe('picture viewer zoom', () => {
  it('never goes below fit-to-screen or above 8x', () => {
    expect(clampZoom(0.2)).toBe(MIN_ZOOM)
    expect(clampZoom(1)).toBe(1)
    expect(clampZoom(3.5)).toBe(3.5)
    expect(clampZoom(99)).toBe(MAX_ZOOM)
    expect(MAX_ZOOM).toBe(8)
  })
})
