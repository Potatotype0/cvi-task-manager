import type { Activity, Attachment, Project, Task } from '@/lib/types'

export interface SinceYouLeft {
  pauseNote: string | null
  doneBefore: Task[]
  open: Task[]
  latestFiles: Attachment[]
  lastActor: string | null
}

/** What someone coming back to a paused project needs first. */
export function buildSinceYouLeft(input: {
  project: Pick<Project, 'paused_at' | 'pause_note'>; activity: Activity[]; tasks: Task[]; files: Attachment[]
}): SinceYouLeft {
  const cutoff = input.project.paused_at
  const live = input.tasks.filter((t) => !t.deleted_at)
  const newest = [...input.activity].sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  return {
    pauseNote: input.project.pause_note ?? null,
    doneBefore: live.filter((t) => t.status === 'done' && (!cutoff || (!!t.completed_at && Date.parse(t.completed_at) <= Date.parse(cutoff)))),
    open: live.filter((t) => t.status !== 'done'),
    latestFiles: [...input.files].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5),
    lastActor: newest?.actor_id ?? null,
  }
}

/** Days left before the 30-day trash removes an item. */
export const daysLeftInTrash = (deletedAt: string, now = new Date()) =>
  Math.max(0, 30 - Math.floor((now.getTime() - new Date(deletedAt).getTime()) / 864e5))

/** True when a closed project matches the search text (name, client, code, year). */
export function matchesArchive(p: Pick<Project, 'name' | 'client_name' | 'code' | 'end_date' | 'created_at'>, q: string) {
  const s = q.trim().toLowerCase()
  if (!s) return true
  const year = (p.end_date ?? p.created_at ?? '').slice(0, 4)
  return [p.name, p.client_name ?? '', p.code ?? '', year].some((v) => v.toLowerCase().includes(s))
}
