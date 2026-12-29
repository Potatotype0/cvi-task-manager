/**
 * The same rules as the database (0003_roles_labels_tags.sql), used only to
 * show or hide controls. The database is what actually enforces them.
 */
import type { Profile, Project, Task } from './types'

type Me = Pick<Profile, 'id' | 'role' | 'active'>

/** Admin, top manager and lower managers see every task and project (0016). */
export const canSeeEverything = (me: Me) => me.active && (me.role === 'admin' || me.role === 'top_manager' || me.role === 'manager')

/** Who can be المراجِع (owner) on a task: the lower managers and the top manager (Mahmood). */
export const canBeReviewer = (p: Pick<Profile, 'role'>) => p.role === 'manager' || p.role === 'top_manager'

/** Any manager level, admin included. */
export const isManagerRole = (me: Me) => me.active && (canSeeEverything(me) || me.role === 'manager')

/** Run a project (phases, columns, close, pause): top level, its lead, or any lower manager who can see it. */
export function managesProject(me: Me, project: Pick<Project, 'lead_id'> | null | undefined) {
  if (!me.active || !project) return false
  return isManagerRole(me) || project.lead_id === me.id
}

/** May edit the task's details: the person who gave it, or the top level. */
export function canManageTask(me: Me, task: Pick<Task, 'given_by' | 'created_by'>) {
  if (!me.active) return false
  return canSeeEverything(me) || (task.given_by ?? task.created_by) === me.id
}

/** May approve or send back: any manager level, or who is in charge of it. An employee never
 *  approves a task he made or does himself (0054). */
export function canReview(me: Me, task: Pick<Task, 'given_by' | 'created_by' | 'reviewer_id'> & Pick<Partial<Task>, 'task_team' | 'assignee_id'>) {
  if (!me.active) return false
  if (isManagerRole(me)) return true
  const on = (role: 'doer' | 'owner') => !!task.task_team?.some((m) => m.role === role && m.user_id === me.id)
  const mine = (task.given_by ?? task.created_by) === me.id || task.assignee_id === me.id || on('doer')
  return !mine && (task.reviewer_id === me.id || on('owner'))
}

/** Every manager level gives tasks to anyone; members only to themselves. */
export function canAssignTo(me: Me, target: Pick<Profile, 'id' | 'role'>) {
  if (!me.active) return false
  if (canSeeEverything(me)) return true
  return target.id === me.id
}

/** Who can be given work (المنفّذ): everyone but the admin account. The head of section (Mahmood)
 *  is a doer again (owner's call 2026-12-15). */
export const canBeDoer = (p: Pick<Profile, 'role'>) => p.role !== 'admin'

export const canAssignOthers = (me: Me) => isManagerRole(me)

export const canTagPeople = (me: Me) => isManagerRole(me)

export const canCreateProject = (me: Me) => isManagerRole(me)

/** Delete from the trash for good (0030, 0033): every manager level. */
export const canDeleteForever = (me: Me) => isManagerRole(me)
