/** Admin "Export all to Excel": the records backup (Supabase Free keeps none). Files are not included. */
import { buildXlsx, type Cell, type Sheet } from './xlsx'

export const BACKUP_SHEETS = ['Tasks', 'Projects', 'Rounds', 'Requests', 'People', 'Activity'] as const

const TABLES: Record<(typeof BACKUP_SHEETS)[number], { table: string; columns: string[] }> = {
  Tasks: { table: 'tasks', columns: ['number', 'title', 'status', 'priority', 'project_id', 'round_id', 'assignee_id', 'given_by', 'due_at', 'acknowledged_at', 'completed_at', 'created_at', 'deleted_at', 'id'] },
  Projects: { table: 'projects', columns: ['code', 'name', 'client_name', 'location', 'status', 'lead_id', 'start_date', 'end_date', 'pause_note', 'paused_at', 'created_at', 'id'] },
  Rounds: { table: 'project_rounds', columns: ['project_id', 'number', 'started_at', 'closed_at', 'close_note', 'id'] },
  Requests: { table: 'requests', columns: ['title', 'from_id', 'to_id', 'needed_by', 'status', 'reply', 'task_id', 'created_at', 'id'] },
  People: { table: 'profiles', columns: ['username', 'full_name', 'role', 'phone', 'active', 'created_at', 'id'] },
  Activity: { table: 'activity_log', columns: ['created_at', 'action', 'actor_id', 'task_id', 'project_id', 'field', 'old_value', 'new_value'] },
}

const cell = (v: unknown): Cell => (v === null || v === undefined ? null : typeof v === 'number' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v))

/** fetchAll(table, columns) returns every row; paged by the caller so big tables fit. */
export async function exportAll(fetchAll: (table: string, columns: string[]) => Promise<Record<string, unknown>[]>): Promise<Blob> {
  const sheets: Sheet[] = []
  for (const name of BACKUP_SHEETS) {
    const { table, columns } = TABLES[name]
    const rows = await fetchAll(table, columns)
    sheets.push({ name, rows: [columns, ...rows.map((r) => columns.map((c) => cell(r[c])))] })
  }
  return new Blob([buildXlsx(sheets)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
