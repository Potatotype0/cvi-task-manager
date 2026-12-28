import { describe, expect, it } from 'vitest'
import { trackerDue } from '@/features/projects/trackerDue'
import type { ProjectFolder } from '@/lib/types'

const now = Date.parse('2026-12-28T12:00:00Z'), ago = (h: number) => new Date(now - h * 3600e3).toISOString()
const row = (over: Partial<ProjectFolder>) => ({ state: 'ready', tracker_state: 'written', created_at: ago(5), tracker_checked_at: ago(0.5), ...over }) as ProjectFolder

describe('when the app looks at the tracker again', () => {
  it('a waiting row: yes; a component, an unfinished folder or a row just checked: no', () => {
    expect(trackerDue([row({ tracker_state: 'waiting' })], now)).toBe(true)
    for (const r of [row({}), row({ tracker_state: 'none' }), row({ tracker_state: 'gone' }), row({ state: 'failed', tracker_state: 'waiting' })]) expect(trackerDue([r], now)).toBe(false)
  })
  it('a written row: every hour in its first week, then never', () => {
    expect(trackerDue([row({ tracker_checked_at: ago(2) })], now)).toBe(true)
    expect(trackerDue([row({ tracker_checked_at: ago(2), created_at: ago(24 * 8) })], now)).toBe(false)
  })
})
