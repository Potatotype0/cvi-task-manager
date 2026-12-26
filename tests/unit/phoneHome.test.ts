import { describe, expect, it } from 'vitest'
import type { Task } from '@/lib/types'
import { besideList, groupMine } from '@/features/phone/logic'

const now = Date.parse('2026-12-26T06:40:00Z') // Saturday, 9:40 in Baghdad
const task = (id: string, due: string | null, over: Partial<Task> = {}) =>
  ({ id, title: id, status: 'todo', due_date: due, due_at: due ? `${due}T13:00:00Z` : null, assignee_id: 'me', task_team: [{ user_id: 'me', role: 'doer' }], reviews: [], ...over }) as unknown as Task
const ids = (l: Task[]) => l.map((x) => x.id)

describe('the phone\'s first screen for an employee', () => {
  it('starts with the most late task, and puts the rest under the right day', () => {
    const g = groupMine([task('thu', '2026-12-31'), task('today', '2026-12-26'), task('late1', '2026-12-25'), task('late3', '2026-12-23'), task('next', '2027-01-05'), task('none', null)], 'me', '2026-12-26', now)
    expect(g.focus?.id).toBe('late3')
    expect([ids(g.late), ids(g.today), ids(g.week), ids(g.later)]).toEqual([['late3', 'late1'], ['today'], ['thu'], ['next', 'none']])
  })
  it('handed-in work waits on someone else, finished and other people\'s work is not here', () => {
    const g = groupMine([task('sent', '2026-12-23', { status: 'in_review' }), task('done', '2026-12-26', { status: 'done' }), task('hers', '2026-12-26', { assignee_id: 'x', task_team: [{ user_id: 'x', role: 'doer' }] } as Partial<Task>)], 'me', '2026-12-26', now)
    expect(g.focus).toBeUndefined()
    expect(ids(g.waiting)).toEqual(['sent'])
    expect(ids(g.late)).toEqual([])
  })
  it('with nothing late or today, a task sent back comes before the week\'s work', () => {
    const back = task('back', '2026-12-31', { reviews: [{ decision: 'changes_requested', created_at: '2026-12-25T00:00:00Z' }] } as Partial<Task>)
    expect(groupMine([task('mon', '2026-12-28'), back], 'me', '2026-12-26', now).focus?.id).toBe('back')
  })
})

it('an open Fold keeps the list beside the task on the phone\'s own pages only', () => {
  expect(['/my', '/daily', '/tasks', '/projects', '/projects/p1'].every(besideList)).toBe(true)
  expect(['/weekly', '/people', '/companies/c1', '/more'].some(besideList)).toBe(false)
})
