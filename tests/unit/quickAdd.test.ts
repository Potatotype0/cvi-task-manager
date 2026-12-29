import { describe, expect, it } from 'vitest'
import { parseQuickAdd } from '@/features/tasks/parseQuickAdd'
import { toTask } from '@/features/tasks/toTask'

const people = [
  { id: 'u1', username: 'karrar', full_name: 'كرار علي' },
  { id: 'u2', username: 'sara', full_name: 'Sara Hassan' },
]
const projects = [
  { id: 'p1', code: 'CVI-25-014', name: 'مجمع الإمام الحسن السكني' },
  { id: 'p2', code: 'CVI-25-021', name: 'Al-Mansour Office Fit-out' },
]
const today = '2026-11-15' // Sunday

describe('quick add', () => {
  it('reads people, project, priority and an Arabic date', () => {
    const r = parseQuickAdd('إظهار اللوبي @كرار #الإمام بكرة !عاجل', people, projects, today)
    expect(r.title).toBe('إظهار اللوبي')
    expect(r.assignees.map((a) => a.id)).toEqual(['u1'])
    expect(r.project?.id).toBe('p1')
    expect(r.priority).toBe('urgent')
    expect(r.due).toBe('2026-11-16')
  })
  it('reads English words and project codes', () => {
    const r = parseQuickAdd('Ceiling layout @sara #021 thursday !high', people, projects, today)
    expect(r.title).toBe('Ceiling layout')
    expect(r.assignees[0].id).toBe('u2')
    expect(r.project?.id).toBe('p2')
    expect(r.priority).toBe('high')
    expect(r.due).toBe('2026-11-19')
  })
  it('skips Friday for tomorrow', () => {
    expect(parseQuickAdd('x بكرة', people, projects, '2026-11-12').due).toBe('2026-11-14') // Thu → Sat
  })
  it('understands "after 3 days" and "day after tomorrow"', () => {
    expect(parseQuickAdd('x بعد 3 أيام', people, projects, today).due).toBe('2026-11-18')
    expect(parseQuickAdd('x بعد بكرة', people, projects, today).due).toBe('2026-11-17')
  })
  it('reads the time of day', () => {
    const at = (s: string) => parseQuickAdd(`x ${s}`, people, projects, today)
    expect(at('بكرة الساعة 4')).toMatchObject({ due: '2026-11-16', time: '16:00', title: 'x' })
    expect(at('الساعة اربعة ونص')).toMatchObject({ due: today, time: '16:30' })
    expect(at('الساعة 10 الصبح')).toMatchObject({ time: '10:00' })
    expect(at('الساعة ١١')).toMatchObject({ time: '11:00' })
    expect(at('9 الصبح')).toMatchObject({ time: '09:00' })
    expect(at('الخميس 2:30')).toMatchObject({ due: '2026-11-19', time: '14:30' })
    expect(at('at 3pm')).toMatchObject({ time: '15:00' })
    expect(at('الساعة 4 الا ربع')).toMatchObject({ time: '15:45' })
  })
  it('understands end of week, next week and Iraqi words', () => {
    const at = (s: string) => parseQuickAdd(`x ${s}`, people, projects, today)
    expect(at('نهاية الأسبوع').due).toBe('2026-11-19') // Thursday
    expect(at('الأسبوع الجاي').due).toBe('2026-11-26')
    expect(at('باچر').due).toBe('2026-11-16')
    expect(at('بعد يومين').due).toBe('2026-11-17')
    expect(parseQuickAdd('x نهاية الأسبوع', people, projects, '2026-11-20').due).toBe('2026-11-26') // Friday → next Thursday
  })
  it('spoken: names, project and urgency without symbols', () => {
    const r = parseQuickAdd('خلي كرار يسوي إظهار اللوبي مشروع الإمام باچر الساعة أربعة عاجل', people, projects, today, { spoken: true })
    expect(r.title).toBe('إظهار اللوبي')
    expect(r.assignees.map((a) => a.id)).toEqual(['u1'])
    expect(r.project?.id).toBe('p1')
    expect(r.priority).toBe('urgent')
    expect(r).toMatchObject({ due: '2026-11-16', time: '16:00' })
    expect(parseQuickAdd('مقاطع الدرج لكرار', people, projects, today, { spoken: true }).assignees[0]?.id).toBe('u1')
  })
  it('typed text keeps bare names in the title', () => {
    expect(parseQuickAdd('اتصل بكرار عاجل', people, projects, today)).toMatchObject({ title: 'اتصل بكرار عاجل', assignees: [], priority: null })
  })
  it('leaves unknown @ and # words in the title', () => {
    const r = parseQuickAdd('email @nobody about #nothing', people, projects, today)
    expect(r.title).toBe('email @nobody about #nothing')
    expect(r.assignees).toEqual([])
    expect(r.project).toBeNull()
  })
})

describe('approval of a quick task (0054)', () => {
  const employee = { id: 'u1', role: 'member' as const, active: true }
  const manager = { id: 'm1', role: 'manager' as const, active: true }
  const line = (s: string) => parseQuickAdd(s, people, projects, today)
  it("an employee's own task needs approval; the database picks the manager", () => {
    expect(toTask(line('Print sheets'), {}, employee, today).task).toMatchObject({ assignees: ['u1'], approval_required: true, reviewer_id: null, due_at: null })
  })
  it("a manager's own to-do needs none, and what he gives is approved by him", () => {
    expect(toTask(line('Call the client'), {}, manager, today).task).toMatchObject({ approval_required: false, reviewer_id: null })
    expect(toTask(line('Plans @sara'), {}, manager, today).task).toMatchObject({ assignees: ['u2'], approval_required: true, reviewer_id: 'm1' })
  })
})

it('reads غدًا and صباحًا in both spellings of the tanween', () => {
  const day = (s: string) => parseQuickAdd(s, [], [], '2026-12-28')
  expect(day('زيارة الموقع غدًا')).toMatchObject({ title: 'زيارة الموقع', due: '2026-12-29' })
  expect(day('زيارة الموقع غدًا الساعة 9 صباحًا')).toEqual(day('زيارة الموقع غداً الساعة 9 صباحاً'))
})
