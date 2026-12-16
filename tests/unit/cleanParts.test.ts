import { describe, expect, it } from 'vitest'
import { cleanParts } from '@/features/tasks/partsLogic'

describe('parts of a split task', () => {
  it('keeps only typed parts for people still on the task', () => {
    expect(cleanParts({ a: ' Elevations ', b: '   ', c: 'Quantities', gone: 'x' }, ['a', 'b', 'c'])).toEqual({ a: 'Elevations', c: 'Quantities' })
  })
  it('cuts a part at 500 characters', () => {
    expect(cleanParts({ a: 'x'.repeat(900) }, ['a']).a).toHaveLength(500)
  })
})
