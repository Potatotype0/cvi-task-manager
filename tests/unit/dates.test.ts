import { describe, expect, it } from 'vitest'
import { addWorkdays, dueBucket, isWorkday, nextWorkday, todayISO, weekEndOf, weekStartOf } from '@/lib/dates'

// 2026-11-12 is a Thursday, 2026-11-13 a Friday, 2026-11-14 a Saturday.
describe('work week (Saturday–Thursday, Friday off)', () => {
  it('treats only Friday as a day off', () => {
    expect(isWorkday('2026-11-13')).toBe(false)
    expect(isWorkday('2026-11-14')).toBe(true) // Saturday works
    expect(isWorkday('2026-11-12')).toBe(true)
  })
  it('skips Friday when moving forward', () => {
    expect(nextWorkday('2026-11-13')).toBe('2026-11-14')
    expect(addWorkdays('2026-11-12', 1)).toBe('2026-11-14')
    expect(addWorkdays('2026-11-11', 3)).toBe('2026-11-15')
  })
  it('starts weeks on Saturday and ends them on Thursday', () => {
    expect(weekStartOf('2026-11-12')).toBe('2026-11-07')
    expect(weekStartOf('2026-11-14')).toBe('2026-11-14')
    expect(weekStartOf('2026-11-13')).toBe('2026-11-07') // Friday still belongs to the week before
    expect(weekEndOf('2026-11-09')).toBe('2026-11-12')
  })
})

describe('My Tasks groups', () => {
  const today = '2026-11-09' // Monday
  it('sorts due dates into groups', () => {
    expect(dueBucket(null, today)).toBe('none')
    expect(dueBucket('2026-11-08', today)).toBe('overdue')
    expect(dueBucket('2026-11-09', today)).toBe('today')
    expect(dueBucket('2026-11-12', today)).toBe('week')
    expect(dueBucket('2026-11-14', today)).toBe('later')
  })
})

describe('Baghdad time', () => {
  it('rolls over at Baghdad midnight, not UTC midnight', () => {
    expect(todayISO(new Date('2026-11-12T21:30:00Z'))).toBe('2026-11-13') // 00:30 in Baghdad
    expect(todayISO(new Date('2026-11-12T20:30:00Z'))).toBe('2026-11-12') // 23:30 in Baghdad
  })
})
