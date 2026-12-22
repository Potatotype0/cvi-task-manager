import { describe, expect, it } from 'vitest'
import { addWorkdays, dueBucket, isPastDue, isWorkday, nextWorkday, todayISO, weekEndOf, weekStartOf } from '@/lib/dates'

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

describe('late = the deadline time has passed', () => {
  const at = (iso: string) => Date.parse(iso)
  it('is late the same day, from the deadline on', () => {
    const task = { due_at: '2026-12-22T13:00:00Z', due_date: '2026-12-22' } // 4:00 PM Baghdad
    expect(isPastDue(task, at('2026-12-22T12:59:00Z'))).toBe(false)
    expect(isPastDue(task, at('2026-12-22T13:00:00Z'))).toBe(true)
    expect(isPastDue(task, at('2026-12-22T15:00:00Z'))).toBe(true)
  })
  it('a date with no time counts from 16:00 Baghdad; no deadline is never late', () => {
    expect(isPastDue({ due_date: '2026-12-22' }, at('2026-12-22T12:00:00Z'))).toBe(false)
    expect(isPastDue({ due_date: '2026-12-22' }, at('2026-12-22T14:00:00Z'))).toBe(true)
    expect(isPastDue({ due_at: null, due_date: null })).toBe(false)
  })
  it('moves from the today group to the late group', () => {
    expect(dueBucket('2026-12-22', '2026-12-22', false)).toBe('today')
    expect(dueBucket('2026-12-22', '2026-12-22', true)).toBe('overdue')
  })
})

describe('Baghdad time', () => {
  it('rolls over at Baghdad midnight, not UTC midnight', () => {
    expect(todayISO(new Date('2026-11-12T21:30:00Z'))).toBe('2026-11-13') // 00:30 in Baghdad
    expect(todayISO(new Date('2026-11-12T20:30:00Z'))).toBe('2026-11-12') // 23:30 in Baghdad
  })
})

describe('deadlines with an optional time', () => {
  it('a date alone means 16:00 Baghdad', async () => {
    const { toDueAt } = await import('@/lib/dates')
    expect(toDueAt('2026-12-01')).toBe('2026-12-01T13:00:00.000Z')
  })
  it('keeps a chosen time in Baghdad', async () => {
    const { toDueAt } = await import('@/lib/dates')
    expect(toDueAt('2026-12-01', '09:30')).toBe('2026-12-01T06:30:00.000Z')
  })
  it('shows the Baghdad day and time', async () => {
    const { formatDue } = await import('@/lib/dates')
    expect(formatDue('2026-12-01T13:00:00.000Z', 'en')).toMatch(/Dec.*1.*4:00\s?PM/)
    expect(formatDue('2026-12-01T13:00:00.000Z', 'ar')).toMatch(/4:00/)
  })
})

describe('deadline picker helpers (Friday is never a work day)', () => {
  // 2026-12-02 is a Wednesday; 2026-12-04 is a Friday.
  it('the day strip lists only work days', async () => {
    const { workdayStrip } = await import('@/lib/dates')
    const days = workdayStrip('2026-12-02', 6)
    expect(days).toEqual(['2026-12-02', '2026-12-03', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'])
  })
  it('starting on a Friday begins on Saturday', async () => {
    const { workdayStrip } = await import('@/lib/dates')
    expect(workdayStrip('2026-12-04', 2)).toEqual(['2026-12-05', '2026-12-06'])
  })
  it('6 work days from Wednesday skips Friday', async () => {
    const { addWorkdays } = await import('@/lib/dates')
    // Thu, Sat, Sun, Mon, Tue, Wed
    expect(addWorkdays('2026-12-02', 6)).toBe('2026-12-09')
  })
  it('quick choices: today, next work day, 2 work days, same day next week', async () => {
    const { quickDueDays } = await import('@/lib/dates')
    expect(quickDueDays('2026-12-03')).toEqual({ today: '2026-12-03', tomorrow: '2026-12-05', in2: '2026-12-06', nextWeek: '2026-12-10' })
    expect(quickDueDays('2026-12-04').today).toBe('2026-12-05') // Friday: "today" means Saturday
  })
  it('counts work days between two dates', async () => {
    const { workdaysBetween } = await import('@/lib/dates')
    expect(workdaysBetween('2026-12-02', '2026-12-09')).toBe(6)
    expect(workdaysBetween('2026-12-02', '2026-12-02')).toBe(0)
  })
})
