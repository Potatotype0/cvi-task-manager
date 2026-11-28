import { describe, expect, it } from 'vitest'
import { buildViews } from '@/features/tasks/myTasksViews'
import type { Task } from '@/lib/types'

const task = (id: string, extra: Partial<Task> = {}) =>
  ({ id, title: id, status: 'todo', priority: 'medium', parent_id: null, assignee_id: null, created_by: 'boss',
     reviewer_id: null, task_people: [], ...extra }) as unknown as Task

describe('My Tasks tabs', () => {
  it('a task you are only tagged on shows under Tagged', () => {
    const v = buildViews([task('t1', { assignee_id: 'admin', task_people: [{ user_id: 'laith' }] })], 'laith')
    expect(v.views.tagged.map((x) => x.id)).toEqual(['t1'])
    expect(v.views.mine).toEqual([])
    expect(v.counts.tagged).toBe(1)
  })
  it('done tagged tasks stay listed but are not counted', () => {
    const v = buildViews([task('t1', { status: 'done', task_people: [{ user_id: 'laith' }] })], 'laith')
    expect(v.views.tagged).toHaveLength(1)
    expect(v.counts.tagged).toBe(0)
  })
  it('keeps the other tabs as before', () => {
    const v = buildViews([
      task('a', { assignee_id: 'me', priority: 'urgent' }),
      task('b', { status: 'in_review', reviewer_id: 'me' }),
      task('c', { created_by: 'me' }),
    ], 'me')
    expect(v.views.mine.map((x) => x.id)).toEqual(['a'])
    expect(v.views.urgent.map((x) => x.id)).toEqual(['a'])
    expect(v.views.review.map((x) => x.id)).toEqual(['b'])
    expect(v.views.created.map((x) => x.id)).toEqual(['c'])
  })
})
