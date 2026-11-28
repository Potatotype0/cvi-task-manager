import { describe, expect, it } from 'vitest'
import { buildSinceYouLeft } from '@/features/projects/sinceYouLeft'
import type { Activity, Attachment, Project, Task } from '@/lib/types'

const project = { id: 'p', paused_at: '2026-10-01T09:00:00Z', pause_note: 'Waiting for the permit' } as Project
const task = (id: string, status: Task['status'], completed_at: string | null = null) =>
  ({ id, title: id, status, completed_at, deleted_at: null, parent_id: null }) as Task
const act = (actor: string, at: string) => ({ actor_id: actor, created_at: at }) as Activity
const file = (name: string, at: string) => ({ id: name, name, created_at: at }) as Attachment

describe('since you left', () => {
  it('done-before uses the paused_at cutoff', () => {
    const r = buildSinceYouLeft({
      project,
      tasks: [task('a', 'done', '2026-09-20T10:00:00Z'), task('b', 'done', '2026-10-05T10:00:00Z'), task('c', 'todo')],
      activity: [], files: [],
    })
    expect(r.doneBefore.map((x) => x.id)).toEqual(['a'])
    expect(r.open.map((x) => x.id)).toEqual(['c'])
    expect(r.pauseNote).toBe('Waiting for the permit')
  })
  it('keeps the latest 5 files, newest first', () => {
    const files = ['1', '2', '3', '4', '5', '6'].map((n) => file(n, `2026-09-0${n}T00:00:00Z`))
    const r = buildSinceYouLeft({ project, tasks: [], activity: [], files })
    expect(r.latestFiles.map((f) => f.name)).toEqual(['6', '5', '4', '3', '2'])
  })
  it('last actor comes from the newest activity', () => {
    const r = buildSinceYouLeft({
      project, tasks: [], files: [],
      activity: [act('sara', '2026-09-01T00:00:00Z'), act('karrar', '2026-09-28T00:00:00Z'), act('ali', '2026-09-10T00:00:00Z')],
    })
    expect(r.lastActor).toBe('karrar')
  })
  it('a project never paused counts everything done as before', () => {
    const r = buildSinceYouLeft({ project: { ...project, paused_at: null, pause_note: null }, tasks: [task('a', 'done', '2026-10-05T10:00:00Z')], activity: [], files: [] })
    expect(r.doneBefore).toHaveLength(1)
    expect(r.pauseNote).toBeNull()
    expect(r.lastActor).toBeNull()
  })
})

describe('trash countdown', () => {
  it('counts down 30 days and never below zero', async () => {
    const { daysLeftInTrash } = await import('@/features/projects/sinceYouLeft')
    const now = new Date('2026-12-01T12:00:00Z')
    expect(daysLeftInTrash('2026-12-01T00:00:00Z', now)).toBe(30)
    expect(daysLeftInTrash('2026-11-21T00:00:00Z', now)).toBe(20)
    expect(daysLeftInTrash('2026-10-01T00:00:00Z', now)).toBe(0)
  })
})

describe('archive search', () => {
  it('matches name, client, code or year', async () => {
    const { matchesArchive } = await import('@/features/projects/sinceYouLeft')
    const p = { name: 'مستشفى الحلة', client_name: 'Ministry of Health', code: 'CVI-25-030', end_date: '2025-06-01', created_at: '2024-01-01' }
    expect(matchesArchive(p, 'الحلة')).toBe(true)
    expect(matchesArchive(p, 'ministry')).toBe(true)
    expect(matchesArchive(p, '25-030')).toBe(true)
    expect(matchesArchive(p, '2025')).toBe(true)
    expect(matchesArchive(p, '2023')).toBe(false)
    expect(matchesArchive(p, '  ')).toBe(true)
  })
})
