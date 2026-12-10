import { describe, expect, it } from 'vitest'
import { arrowHead, bounds, defaultBox, distToSegment, grip, isMark, keepInside, leaderStart, markedName, moved, noteColors, noteLayout, sizeName, sizes, topHit, wrapNote, type Note, type Shape } from '@/features/markup/shapes'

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

  const note = (over: Partial<Note> = {}): Note => ({ kind: 'note', color: red, size: 20, tx: 100, ty: 300, bx: 300, by: 100, text: 'Widen this window', ...over })

  it('a note has a box around its text and a pointer to its spot', () => {
    const n = note()
    const b = noteLayout(n)
    expect(b.x + b.w / 2).toBeCloseTo(300)
    expect(grip(n, 300, 100, 0)).toBe('box')
    expect(grip(n, 101, 299, 0)).toBe('tip')
    expect(grip(n, 600, 600, 0)).toBeNull()
    expect(leaderStart(n)).not.toBeNull()
    // The spot under the box: no pointer.
    expect(leaderStart(note({ tx: 300, ty: 100 }))).toBeNull()
  })

  it('moving a note moves its box and keeps it pointing; the spot moves on its own', () => {
    const n = note()
    expect(moved(n, 'box', 10, 5)).toMatchObject({ bx: 310, by: 105, tx: 100, ty: 300 })
    expect(moved(n, 'tip', 10, 5)).toMatchObject({ bx: 300, by: 100, tx: 110, ty: 305 })
    expect(moved({ kind: 'rect', color: red, width: 4, x1: 0, y1: 0, x2: 10, y2: 10 }, 'shape', 5, 5)).toMatchObject({ x1: 5, x2: 15 })
  })

  it('wraps long notes and keeps the writer\'s own line breaks', () => {
    expect(wrapNote('one\ntwo', 20)).toEqual(['one', 'two'])
    expect(wrapNote('word '.repeat(40), 20).length).toBeGreaterThan(1)
  })

  it('a tapped note opens toward the middle, and its box never leaves the picture', () => {
    expect(defaultBox(50, 300, 20, 800, 600).bx).toBeGreaterThan(50)
    expect(defaultBox(750, 300, 20, 800, 600).bx).toBeLessThan(750)
    const n = keepInside(note({ bx: 5, by: 5, text: 'Raise ceiling to 3.6 m' }), 800, 600)
    const b = noteLayout(n)
    expect(b.x).toBeGreaterThanOrEqual(0)
    expect(b.y).toBeGreaterThanOrEqual(0)
    expect([n.tx, n.ty]).toEqual([100, 300])
  })

  it('white and yellow notes stay readable', () => {
    expect(noteColors('#FFFFFF').fill).toBe('#0A0A0A')
    expect(noteColors('#F5B400').text).not.toBe('#F5B400')
  })

  it('the selection box covers the note and its spot', () => {
    const b = bounds(note())
    expect(b.x).toBeLessThanOrEqual(100)
    expect(b.y + b.h).toBeGreaterThanOrEqual(300)
  })

  it('drops a tap that drew nothing', () => {
    expect(isMark({ kind: 'arrow', color: red, width: 4, x1: 5, y1: 5, x2: 6, y2: 6 }, 6)).toBe(false)
    expect(isMark({ kind: 'arrow', color: red, width: 4, x1: 5, y1: 5, x2: 50, y2: 6 }, 6)).toBe(true)
    expect(isMark(note({ text: '  ' }))).toBe(false)
  })

  it('scales lines and text with the picture', () => {
    const small = sizes(400, 300), big = sizes(2000, 1500)
    expect(big.thick).toBeGreaterThan(small.thick)
    expect(big.note.m).toBeGreaterThan(small.note.m)
    expect(sizeName(sizes(2000, 1500).note.l, 2000, 1500)).toBe('l')
    expect(small.thin).toBeGreaterThanOrEqual(2)
  })

  it('names the marked copy after the original', () => {
    expect(markedName('Facade view.png')).toBe('Facade view - marked.jpg')
    expect(markedName('Facade view - marked.jpg')).toBe('Facade view - marked.jpg')
  })
})
