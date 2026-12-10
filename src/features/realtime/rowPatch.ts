/**
 * When one task changes, the open lists swap in that one task instead of downloading every
 * task again. Pure functions: live.ts fetches the row and applies them to each cached list.
 */
import type { Task } from '@/lib/types'

/** Finished work stays in the all-projects list this many days; older work is in its project and the archive. */
export const RECENT_DONE_DAYS = 30
export const recentSince = (now = Date.now()) => new Date(now - RECENT_DONE_DAYS * 86_400_000).toISOString()

/** Would this task be in the all-projects list? Open, or finished in the last 30 days. */
export const inCurrentWork = (t: Pick<Task, 'status' | 'completed_at' | 'deleted_at'>, since = recentSince()) =>
  !t.deleted_at && (t.status !== 'done' || !t.completed_at || t.completed_at >= since)

/**
 * The list ['tasks', scope] after task `id` changed. `row` is the task as the database now
 * shows it to me, or null when I can no longer see it (deleted, or I was taken off it).
 * scope 'all' = current work in every project; otherwise a project id (all its tasks).
 */
export function placeRow(list: Task[], scope: string, id: string, row: Task | null, since = recentSince()): Task[] {
  const belongs = !!row && !row.deleted_at && (scope === 'all' ? inCurrentWork(row, since) : row.project_id === scope)
  const at = list.findIndex((t) => t.id === id)
  if (!belongs) return at < 0 ? list : list.filter((t) => t.id !== id)
  if (at >= 0) return list.map((t) => (t.id === id ? row! : t))
  // A task new to this list: put it where the database order (sort_order) would.
  const next = [...list, row!]
  return next.sort((a, b) => a.sort_order - b.sort_order)
}
