import { describe, expect, it } from 'vitest'
import { buildViews } from '@/features/tasks/myTasksViews'
import type { Task } from '@/lib/types'

const task = (id: string, extra: Partial<Task> = {}) =>
  ({ id, title: id, status: 'todo', priority: 'medium', parent_id: null, assignee_id: null, created_by: 'boss',
     reviewer_id: null, task_people: [], task_team: [], ...extra }) as unknown as Task

describe('My Tasks tabs (three)', () => {
  it('a task you are only added to shows under Follow, not Mine', () => {
    const v = buildViews([task('t1', { assignee_id: 'admin', task_people: [{ user_id: 'laith' }] })], 'laith')
    expect(v.views.follow.map((x) => x.id)).toEqual(['t1'])
    expect(v.views.mine).toEqual([])
    expect(v.counts.follow).toBe(1)
  })
  it('done tasks stay listed but are not counted', () => {
    const v = buildViews([task('t1', { status: 'done', task_people: [{ user_id: 'laith' }] })], 'laith')
    expect(v.views.follow).toHaveLength(1)
    expect(v.counts.follow).toBe(0)
  })
  it('tasks I gave, or am in charge of, are in Follow', () => {
    const v = buildViews([
      task('gave', { created_by: 'me', assignee_id: 'x' }),
      task('owner', { task_team: [{ user_id: 'me', role: 'owner' }], assignee_id: 'x' }),
    ], 'me')
    expect(v.views.follow.map((x) => x.id).sort()).toEqual(['gave', 'owner'])
  })
  it('a task I do myself stays in Mine only', () => {
    const v = buildViews([task('a', { assignee_id: 'me', created_by: 'me' })], 'me')
    expect(v.views.mine.map((x) => x.id)).toEqual(['a'])
    expect(v.views.follow).toEqual([])
  })
  it('Review holds work waiting for either person in charge', () => {
    const v = buildViews([
      task('b', { status: 'in_review', reviewer_id: 'me' }),
      task('c', { status: 'in_review', reviewer_id: 'other', task_team: [{ user_id: 'me', role: 'owner' }] }),
      task('d', { status: 'in_review', reviewer_id: 'other' }),
    ], 'me')
    expect(v.views.review.map((x) => x.id).sort()).toEqual(['b', 'c'])
    expect(v.counts.review).toBe(2)
  })
})

describe('old sub-tasks are normal tasks', () => {
  it('one given to me is in Mine; one I gave away is in Follow, like any task', () => {
    const v = buildViews([
      task('parent', { assignee_id: 'x', created_by: 'boss' }),
      task('mine', { parent_id: 'parent', assignee_id: 'me' }),
      task('given', { parent_id: 'parent', assignee_id: 'x', created_by: 'me' }),
    ], 'me')
    expect(v.views.mine.map((x) => x.id)).toEqual(['mine'])
    expect(v.views.follow.map((x) => x.id)).toEqual(['given'])
  })
})
