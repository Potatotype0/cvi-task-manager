/**
 * The same rules as the database (0001_core.sql), used only to show or hide
 * controls. The database is what actually enforces them.
 */
import type { Profile, Project, Task } from './types'

type Me = Pick<Profile, 'id' | 'role' | 'department_id' | 'active'>

export const isManagerRole = (me: Me) => me.active && (me.role === 'admin' || me.role === 'manager')

export function managesProject(me: Me, project: Pick<Project, 'lead_id' | 'department_id'> | null | undefined) {
  if (!me.active || !project) return false
  if (me.role === 'admin') return true
  if (project.lead_id === me.id) return true
  return me.role === 'manager' && !!project.department_id && project.department_id === me.department_id
}

/** May edit the task's details (title, dates, people, checklist items). */
export function canManageTask(me: Me, task: Pick<Task, 'created_by' | 'department_id'>, project?: Pick<Project, 'lead_id' | 'department_id'> | null) {
  if (!me.active) return false
  if (me.role === 'admin' || task.created_by === me.id) return true
  if (me.role === 'manager' && !!task.department_id && task.department_id === me.department_id) return true
  return managesProject(me, project)
}

/** May approve or request changes. */
export function canReview(me: Me, task: Pick<Task, 'created_by' | 'department_id' | 'reviewer_id'>, project?: Pick<Project, 'lead_id' | 'department_id'> | null) {
  return task.reviewer_id === me.id || canManageTask(me, task, project)
}

/** Members may only assign themselves; managers assign anyone. */
export const canAssignOthers = (me: Me) => isManagerRole(me)

export const canCreateProject = (me: Me) => isManagerRole(me)
