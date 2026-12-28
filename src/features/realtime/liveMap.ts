/** Which screens (query keys) to refresh when a table changes. */

// Task lists ('tasks') and the open task ('task', id) are not here: when a task changes,
// live.ts re-reads only that task and swaps it into the lists (see ROW_TABLES).
const TASK_VIEWS = ['summary', 'activity', 'project-counts', 'stalled']

const MAP: Record<string, string[]> = {
  tasks: TASK_VIEWS,
  // Adding or removing a person changes what they can see.
  task_people: TASK_VIEWS,
  task_team: TASK_VIEWS,
  projects: ['projects', 'project-counts', 'summary', 'stalled', 'tasks'],
  project_rounds: ['rounds', 'projects', 'tasks'],
  comments: ['comments', 'activity'],
  attachments: ['attachments', 'comments'],
  comment_reactions: ['comments'],
  checklist_items: ['checklist'],
  task_deliverables: ['deliverables', 'task'],
  // The new due date itself arrives as a task change.
  extension_requests: ['extensions', 'task'],
  task_overtime: ['overtime'],
  task_pcloud_files: ['pcloud-files'],
  task_exports: ['exports'],
  project_folders: ['project-folders'],
  task_labels: ['task-labels', 'summary'],
  profiles: ['profiles', 'summary'],
}

/** Tables whose rows belong to one task, and the column that names it. */
const ROW_TABLES: Record<string, 'id' | 'task_id'> = { tasks: 'id', task_people: 'task_id', task_team: 'task_id', checklist_items: 'task_id' }

export const LIVE_TABLES = Object.keys(MAP)
export const queriesFor = (table: string) => MAP[table] ?? []

/**
 * The task a change belongs to, so only that task is re-read.
 * undefined: the table is not about one task. null: it is, but the change does not say which
 * (a deleted row carries only its own id), so every task list must be re-read.
 */
export function changedTask(table: string, change: { new?: Record<string, unknown>; old?: Record<string, unknown> }): string | null | undefined {
  const col = ROW_TABLES[table]
  if (!col) return undefined
  const id = change.new?.[col] ?? change.old?.[col]
  return typeof id === 'string' ? id : null
}
