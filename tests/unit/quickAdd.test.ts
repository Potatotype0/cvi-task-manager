import { describe, expect, it } from 'vitest'
import { parseQuickAdd } from '@/features/tasks/parseQuickAdd'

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
  it('leaves unknown @ and # words in the title', () => {
    const r = parseQuickAdd('email @nobody about #nothing', people, projects, today)
    expect(r.title).toBe('email @nobody about #nothing')
    expect(r.assignees).toEqual([])
    expect(r.project).toBeNull()
  })
})
