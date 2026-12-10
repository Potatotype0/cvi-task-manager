import { describe, expect, it } from 'vitest'
import { changedTask, LIVE_TABLES, queriesFor } from '@/features/realtime/liveMap'
import { inCurrentWork, placeRow } from '@/features/realtime/rowPatch'
import type { Task } from '@/lib/types'

describe('live updates', () => {
  it('a task change refreshes the summary and project counts, not every task list', () => {
    const keys = queriesFor('tasks')
    for (const k of ['subtasks', 'summary', 'activity', 'project-counts']) expect(keys).toContain(k)
    // Lists are patched one task at a time (rowPatch), never downloaded again for one change.
    expect(keys).not.toContain('tasks')
  })
  it('removing a tag refreshes what that person can see', () => {
    expect(queriesFor('task_people')).toEqual(expect.arrayContaining(['summary', 'project-counts']))
    expect(changedTask('task_people', { new: { task_id: 't1', user_id: 'u1' } })).toBe('t1')
  })
  it('comments and checklists refresh their own screens', () => {
    expect(queriesFor('comments')).toContain('comments')
    expect(queriesFor('checklist_items')).toContain('checklist')
    expect(changedTask('checklist_items', { new: { id: 'c1', task_id: 't9' } })).toBe('t9')
  })
  it('knows which task changed, or that it cannot tell', () => {
    expect(changedTask('tasks', { new: { id: 't1' }, old: {} })).toBe('t1')
    expect(changedTask('tasks', { new: {}, old: { id: 't2' } })).toBe('t2')
    // A removed person carries only its own row id: every list must be re-read.
    expect(changedTask('task_team', { new: {}, old: { id: 'x' } })).toBeNull()
    expect(changedTask('comments', { new: { task_id: 't1' } })).toBeUndefined()
  })
  it('listens to every table the screens read', () => {
    expect(LIVE_TABLES).toEqual(expect.arrayContaining(['tasks', 'task_people', 'projects', 'project_rounds',
      'comments', 'checklist_items', 'task_deliverables', 'extension_requests', 'task_labels', 'profiles']))
  })
})

const task = (id: string, over: Partial<Task> = {}) =>
  ({ id, status: 'todo', completed_at: null, deleted_at: null, project_id: 'p1', sort_order: 1, title: id, ...over }) as Task

describe('swapping one changed task into a list', () => {
  const since = '2026-11-10T00:00:00.000Z'
  it('replaces the task where it is', () => {
    const list = [task('a', { sort_order: 1 }), task('b', { sort_order: 2 })]
    const out = placeRow(list, 'all', 'a', task('a', { title: 'new name', sort_order: 1 }), since)
    expect(out.map((t) => t.title)).toEqual(['new name', 'b'])
  })
  it('adds a task new to me in sort order', () => {
    const list = [task('a', { sort_order: 1 }), task('c', { sort_order: 3 })]
    expect(placeRow(list, 'all', 'b', task('b', { sort_order: 2 }), since).map((t) => t.id)).toEqual(['a', 'b', 'c'])
  })
  it('removes a task I can no longer see, or that was deleted', () => {
    const list = [task('a'), task('b')]
    expect(placeRow(list, 'all', 'a', null, since).map((t) => t.id)).toEqual(['b'])
    expect(placeRow(list, 'all', 'b', task('b', { deleted_at: '2026-12-01' }), since).map((t) => t.id)).toEqual(['a'])
  })
  it('a project list keeps only that project, finished or not', () => {
    const list = [task('a')]
    expect(placeRow(list, 'p1', 'a', task('a', { project_id: 'p2' }), since)).toEqual([])
    const old = task('a', { status: 'done', completed_at: '2025-01-01T00:00:00Z' })
    expect(placeRow(list, 'p1', 'a', old, since)).toEqual([old])
  })
  it('the all-projects list holds open work and the last 30 days of finished work', () => {
    expect(inCurrentWork(task('a'), since)).toBe(true)
    expect(inCurrentWork(task('a', { status: 'done', completed_at: '2026-12-01T00:00:00Z' }), since)).toBe(true)
    expect(inCurrentWork(task('a', { status: 'done', completed_at: '2026-10-01T00:00:00Z' }), since)).toBe(false)
    expect(placeRow([task('a')], 'all', 'a', task('a', { status: 'done', completed_at: '2026-10-01T00:00:00Z' }), since)).toEqual([])
  })
})
