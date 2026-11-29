/**
 * The same rules as the database (0003_roles_labels_tags.sql), used only to
 * show or hide controls. The database is what actually enforces them.
 */
import type { Profile, Project, Task } from './types'

type Me = Pick<Profile, 'id' | 'role' | 'active'>

/** Admin and top manager see every task and project. */
export const canSeeEverything = (me: Me) => me.active && (me.role === 'admin' || me.role === 'top_manager')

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

/** May approve or send back. */
export function canReview(me: Me, task: Pick<Task, 'given_by' | 'created_by' | 'reviewer_id'> & Pick<Partial<Task>, 'task_team'>) {
  const owner = task.reviewer_id === me.id || !!task.task_team?.some((m) => m.role === 'owner' && m.user_id === me.id)
  return me.active && (owner || canManageTask(me, task))
}

/** Lower managers give tasks to anyone but the top manager and admin; members only to themselves. */
export function canAssignTo(me: Me, target: Pick<Profile, 'id' | 'role'>) {
  if (!me.active) return false
  if (canSeeEverything(me)) return true
  if (me.role === 'manager') return target.role !== 'admin' && target.role !== 'top_manager'
  return target.id === me.id
}

export const canAssignOthers = (me: Me) => isManagerRole(me)

export const canTagPeople = (me: Me) => isManagerRole(me)

export const canCreateProject = (me: Me) => isManagerRole(me)
