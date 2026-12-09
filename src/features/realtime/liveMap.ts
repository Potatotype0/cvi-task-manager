/** Which screens (query keys) to refresh when a table changes. */
const TASK_VIEWS = ['tasks', 'task', 'subtasks', 'summary', 'activity', 'projects', 'stalled']

const MAP: Record<string, string[]> = {
  tasks: TASK_VIEWS,
  // Adding or removing a person changes what they can see.
  task_people: TASK_VIEWS,
  task_team: TASK_VIEWS,
  projects: ['projects', 'summary', 'stalled', 'tasks'],
  project_rounds: ['rounds', 'projects', 'tasks'],
  comments: ['comments', 'activity'],
  attachments: ['attachments', 'comments'],
  comment_reactions: ['comments'],
  checklist_items: ['checklist', 'tasks'],
  task_deliverables: ['deliverables', 'task'],
  extension_requests: ['extensions', 'task', 'tasks'],
  task_overtime: ['overtime'],
  task_pcloud_files: ['pcloud-files'],
  task_labels: ['task-labels', 'summary'],
  profiles: ['profiles', 'summary'],
}

export const LIVE_TABLES = Object.keys(MAP)
export const queriesFor = (table: string) => MAP[table] ?? []
