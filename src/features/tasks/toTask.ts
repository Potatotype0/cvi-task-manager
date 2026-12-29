import { addWorkdays, toDueAt } from '@/lib/dates'
import { isManagerRole } from '@/lib/permissions'
import type { Priority, Profile } from '@/lib/types'
import type { NewTask } from './api'
import type { QuickTask } from './parseQuickAdd'

/** What was chosen with the buttons; it wins over what was typed. */
export interface Picks { people?: string[]; project?: string | null; dueAt?: string | null; priority?: Priority }

/**
 * The task a parsed line becomes. For the one-line bar the buttons win over the typed
 * words (they were touched last); for pasted lines each line's own words win and the
 * buttons fill the gaps.
 */
export function toTask(p: QuickTask, picks: Picks, me: Pick<Profile, 'id' | 'role' | 'active'>, today: string, typedFirst = false) {
  const typedPeople = p.assignees.length ? p.assignees.map((a) => a.id) : undefined
  const pickedPeople = picks.people?.length ? picks.people : undefined
  const people = (typedFirst ? typedPeople ?? pickedPeople : pickedPeople ?? typedPeople) ?? [me.id]
  const forMeOnly = people.length === 1 && people[0] === me.id
  const typedDue = p.due ? toDueAt(p.due, p.time ?? undefined) : null
  const chosen = typedFirst ? typedDue ?? picks.dueAt : picks.dueAt !== undefined ? picks.dueAt : typedDue
  const typedProject = p.project?.id
  // Work for someone else needs a deadline: suggest two working days.
  const suggested = !chosen && !forMeOnly
  const task: NewTask = {
    title: p.title,
    project_id: (typedFirst ? typedProject ?? picks.project : picks.project !== undefined ? picks.project : typedProject) ?? null,
    priority: (typedFirst ? p.priority ?? picks.priority : picks.priority ?? p.priority) ?? 'medium',
    due_at: chosen ?? (suggested ? toDueAt(addWorkdays(today, 2)) : null),
    assignees: people,
    // Only a manager's to-do for himself needs no approval. An employee's own task goes to a
    // manager like every other one (0054); the database picks which.
    approval_required: !(forMeOnly && isManagerRole(me)), reviewer_id: forMeOnly ? null : me.id,
  }
  return { task, suggested }
}

/** The same line kept as a draft instead (المسودات). */
export const taskToDraft = (x: NewTask) => ({
  title: x.title, project_id: x.project_id ?? null, priority: x.priority ?? 'medium' as const, due_at: x.due_at ?? null,
  doers: x.assignees ?? [], approval_required: x.approval_required ?? true,
})
