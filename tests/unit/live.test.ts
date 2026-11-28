import { describe, expect, it } from 'vitest'
import { LIVE_TABLES, queriesFor } from '@/features/realtime/liveMap'

describe('live updates', () => {
  it('a task change refreshes task lists, the open task and the summary', () => {
    const keys = queriesFor('tasks')
    for (const k of ['tasks', 'task', 'subtasks', 'summary', 'activity', 'projects']) expect(keys).toContain(k)
  })
  it('removing a tag refreshes what that person can see', () => {
    expect(queriesFor('task_people')).toEqual(expect.arrayContaining(['tasks', 'task', 'projects', 'summary']))
  })
  it('requests, comments and checklists refresh their own screens', () => {
    expect(queriesFor('requests')).toEqual(expect.arrayContaining(['requests', 'summary']))
    expect(queriesFor('comments')).toContain('comments')
    expect(queriesFor('checklist_items')).toContain('checklist')
  })
  it('listens to every table the screens read', () => {
    expect(LIVE_TABLES).toEqual(expect.arrayContaining(['tasks', 'task_people', 'projects', 'project_rounds', 'requests',
      'comments', 'checklist_items', 'task_deliverables', 'extension_requests', 'task_labels', 'profiles']))
  })
})
