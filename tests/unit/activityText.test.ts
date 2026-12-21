import { describe, expect, it } from 'vitest'
import { describeActivity, type DescribeCtx } from '@/features/tasks/activityText'
import type { Activity, Review } from '@/lib/types'

const ctx = (reviews: Review[] = []): DescribeCtx => ({
  t: (k, v) => (v ? `${k}${JSON.stringify(v)}` : k),
  lang: 'en',
  person: (id) => (id ? `P:${id}` : '—'),
  department: (id) => `D:${id}`,
  reviews,
})
let n = 0
const row = (o: Partial<Activity>): Activity => ({
  id: ++n, task_id: 't', project_id: 'p', actor_id: 'u1', action: 'changed', field: null, old_value: null, new_value: null,
  created_at: '2026-12-20T12:51:00Z', ...o,
})

describe('describeActivity', () => {
  it('hides the column move that always rides with a status change', () => {
    const v = describeActivity([row({ field: 'column_id', old_value: 'a', new_value: 'b' }), row({ field: 'status', old_value: 'todo', new_value: 'in_progress' })], ctx())
    expect(v).toHaveLength(1)
    expect(v[0].text).toBe('activity.s.started')
  })

  it('says what a status change means, not just the new status', () => {
    const t = (from: string, to: string) => describeActivity([row({ field: 'status', old_value: from, new_value: to })], ctx())[0].text
    expect(t('in_progress', 'in_review')).toBe('activity.s.sentToReview')
    expect(t('in_review', 'done')).toBe('activity.s.approvedDone')
    expect(t('in_review', 'in_progress')).toBe('activity.s.backToWork')
    expect(t('done', 'in_progress')).toBe('activity.s.reopened')
  })

  it('shows the deadline before and after', () => {
    const [v] = describeActivity([row({ field: 'due_date', old_value: '2026-12-21', new_value: '2026-12-24' })], ctx())
    expect(v.text).toBe('activity.s.due')
    expect(v.from).toMatch(/21/)
    expect(v.to).toMatch(/24/)
  })

  it('puts the reviewer note under the matching review', () => {
    const rv: Review = { id: 'r1', task_id: 't', reviewer_id: 'u1', decision: 'changes_requested', comment: ' fix the stairs ', created_at: '2026-12-20T12:51:20Z' }
    const [v] = describeActivity([row({ action: 'reviewed', new_value: 'changes_requested' })], ctx([rv]))
    expect(v.text).toBe('activity.s.changesAsked')
    expect(v.note).toBe('fix the stairs')
    expect(v.tone).toBe('bad')
  })

  it('does not hand one review note to two log lines', () => {
    const rv: Review = { id: 'r1', task_id: 't', reviewer_id: 'u1', decision: 'approved', comment: 'ok', created_at: '2026-12-20T12:51:00Z' }
    const v = describeActivity([row({ action: 'reviewed', new_value: 'approved' }), row({ action: 'reviewed', new_value: 'approved' })], ctx([rv]))
    expect(v.filter((x) => x.note)).toHaveLength(1)
  })

  it('names who was assigned, and who it moved from', () => {
    const [a, b] = describeActivity([row({ action: 'assigned', new_value: 'x' }), row({ action: 'assigned', old_value: 'y', new_value: 'x' })], ctx())
    expect(a.text).toContain('"name":"P:x"')
    expect(b.text).toContain('"from":"P:y"')
  })

  it('shows the date asked for in an extension request', () => {
    const [v] = describeActivity([row({ action: 'extension_asked' as Activity['action'], new_value: '2026-12-25' })], ctx())
    expect(v.text).toBe('activity.s.extAsked')
    expect(v.to).toMatch(/25/)
  })
})
