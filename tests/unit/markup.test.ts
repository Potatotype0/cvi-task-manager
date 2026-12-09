import { describe, expect, it } from 'vitest'
import { arrowHead, distToSegment, hits, isMark, markedName, sizes, topHit, type Shape } from '@/features/markup/shapes'

const red = '#E5484D'

describe('drawing tool shapes', () => {
  it('measures the distance to a segment, ends included', () => {
    expect(distToSegment(5, 3, 0, 0, 10, 0)).toBe(3)
    expect(distToSegment(-4, 3, 0, 0, 10, 0)).toBe(5)
    expect(distToSegment(2, 2, 1, 1, 1, 1)).toBeCloseTo(Math.SQRT2)
  })

  it('puts the arrow head behind the tip, on both sides of the line', () => {
    const [a, b] = arrowHead(0, 0, 100, 0, 4)
    expect(a[0]).toBeLessThan(100)
    expect(b[0]).toBeLessThan(100)
    expect(Math.sign(a[1])).toBe(-Math.sign(b[1]))
  })

  it('finds the top-most mark under the finger for the eraser', () => {
    const shapes: Shape[] = [
      { kind: 'rect', color: red, width: 4, x1: 0, y1: 0, x2: 100, y2: 100 },
      { kind: 'ellipse', color: red, width: 4, x1: 40, y1: 40, x2: 60, y2: 60 },
      { kind: 'pen', color: red, width: 4, points: [[200, 200], [300, 200]] },
    ]
    expect(topHit(shapes, 50, 50, 2)).toBe(1)
    expect(topHit(shapes, 10, 10, 2)).toBe(0)
    expect(topHit(shapes, 250, 203, 2)).toBe(2)
    expect(topHit(shapes, 500, 500, 2)).toBe(-1)
  })

  it('hits text inside its box, Arabic running to the left of where it was placed', () => {
    const en: Shape = { kind: 'text', color: red, size: 20, x: 100, y: 100, text: 'Fix' }
    const ar: Shape = { kind: 'text', color: red, size: 20, x: 100, y: 100, text: 'عدّل' }
    expect(hits(en, 110, 110, 0)).toBe(true)
    expect(hits(en, 80, 110, 0)).toBe(false)
    expect(hits(ar, 80, 110, 0)).toBe(true)
  })

  it('drops a tap that drew nothing', () => {
    expect(isMark({ kind: 'arrow', color: red, width: 4, x1: 5, y1: 5, x2: 6, y2: 6 }, 6)).toBe(false)
    expect(isMark({ kind: 'arrow', color: red, width: 4, x1: 5, y1: 5, x2: 50, y2: 6 }, 6)).toBe(true)
    expect(isMark({ kind: 'text', color: red, size: 20, x: 0, y: 0, text: '  ' })).toBe(false)
  })

  it('scales lines and text with the picture', () => {
    const small = sizes(400, 300), big = sizes(2000, 1500)
    expect(big.thick).toBeGreaterThan(small.thick)
    expect(big.text).toBeGreaterThan(small.text)
    expect(small.thin).toBeGreaterThanOrEqual(2)
  })

  it('names the marked copy after the original', () => {
    expect(markedName('Facade view.png')).toBe('Facade view - marked.jpg')
    expect(markedName('Facade view - marked.jpg')).toBe('Facade view - marked.jpg')
  })
})
