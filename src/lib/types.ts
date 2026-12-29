// Row shapes of supabase/migrations/ (0001 core + v0.1 changes).
// Replace with `supabase gen types` output once the CLI is linked to staging.

export type Role = 'admin' | 'top_manager' | 'manager' | 'member' | 'guest'
export type TaskStatus = 'todo' | 'in_progress' | 'in_review' | 'done'
export type Priority = 'urgent' | 'high' | 'medium' | 'low'
export type ProjectType = 'residential' | 'commercial' | 'industrial' | 'infrastructure' | 'interior' | 'services'
export type ProjectStatus = 'planning' | 'active' | 'on_hold' | 'completed' | 'cancelled'

export const STATUSES: TaskStatus[] = ['todo', 'in_progress', 'in_review', 'done']
export const PRIORITIES: Priority[] = ['urgent', 'high', 'medium', 'low']
export const PROJECT_TYPES: ProjectType[] = ['residential', 'commercial', 'industrial', 'infrastructure', 'interior', 'services']
export const PROJECT_STATUSES: ProjectStatus[] = ['planning', 'active', 'on_hold', 'completed', 'cancelled']
export const ROLES: Role[] = ['admin', 'top_manager', 'manager', 'member']

export interface Label { id: string; kind: 'team' | 'task'; name_ar: string; name_en: string; manager_id: string | null; position: number }

export interface Department { id: string; name_ar: string; name_en: string; position: number }

export interface Profile {
  id: string
  username: string
  full_name: string
  role: Role
  department_id: string | null
  phone: string | null
  avatar_path: string | null
  locale: 'ar' | 'en'
  theme: 'dark' | 'light' | 'system'
  capacity_hours_week: number
  active: boolean
}

export interface Invite { username: string; full_name: string; role: Role; department_id: string | null; phone: string | null }

export interface Project {
  id: string
  code: string | null
  name: string
  client_name: string | null
  location: string | null
  type: ProjectType
  status: ProjectStatus
  start_date: string | null
  end_date: string | null
  budget_hours: number | null
  cover_path: string | null
  /** Where the project lives in pCloud (path or share link). */
  folder_path?: string | null
  folder_id?: number | null
  lead_id: string | null
  department_id: string | null
  track_hours: boolean
  archived_at: string | null
  paused_at: string | null
  pause_note: string | null
  resumed_at: string | null
  deleted_at: string | null
  created_by: string | null
  created_at: string
  /** The company this project is for (0035). */
  company_id?: string | null
}

/** A folder made for a new project, or for a part of one (0053). Written by the server only. */
export interface ProjectFolder {
  id: string; project_id: string | null; kind: 'small' | 'big' | 'component'; number: number; folder_name: string
  state: 'running' | 'ready' | 'failed' | 'cancelled'; error: string | null
  tracker_state: 'none' | 'waiting' | 'written' | 'gone'; tracker_error: string | null; tracker_checked_at: string | null; created_at: string
}

/** A company the office works with (0035). */
export interface Company { id: string; name: string; phone: string | null; notes: string | null; archived_at: string | null; created_at: string }

/** An unlisted task, seen only by its maker until published (0036). */
export interface TaskDraft {
  id: string; created_by: string; title: string; notes: string | null
  project_id: string | null; company_id: string | null; section: string | null; sub_section: string | null
  position: number; doers: string[]; owners: string[]; due_at: string | null; priority: Priority
  approval_required: boolean; required_deliverables: ('file' | 'link' | 'answer')[]; created_at: string
  /** The rest of the new-task window (0055). */
  form?: import('@/features/drafts/form').DraftForm | null
}

/** One line of a preset: section, sub-section, what, and who usually does it. */
export interface PresetItem { section: string; sub: string; title: string; doers: string[] }
export interface TaskPreset { id: string; name: string; items: PresetItem[]; created_by: string | null; created_at: string; updated_at: string }

export interface Round { id: string; project_id: string; number: number; started_at: string; closed_at: string | null; closed_by: string | null; close_note: string | null }

export interface Phase { id: string; project_id: string; name_ar: string; name_en: string; position: number; start_date: string | null; end_date: string | null }

export interface BoardColumn { id: string; project_id: string; status: TaskStatus; name_ar: string; name_en: string; position: number; is_core: boolean }

export interface Task {
  id: string
  number: number
  title: string
  /** Few words for the week grid (0039); empty = the title. */
  subject?: string | null
  description: unknown | null
  status: TaskStatus
  column_id: string | null
  priority: Priority
  project_id: string | null
  phase_id: string | null
  department_id: string | null
  parent_id: string | null
  reviewer_id: string | null
  approval_required: boolean
  /** Where this task's files are in pCloud (path or share link). */
  folder_path?: string | null
  folder_id?: number | null
  /** The doer's note from the latest hand-in (0025). */
  handin_note?: string | null
  handed_in_at?: string | null
  start_date: string | null
  /** When the work starts, Baghdad day + hour (0041). Empty = when it is given. */
  start_at?: string | null
  due_date: string | null
  due_at: string | null
  assignee_id: string | null
  given_by: string | null
  acknowledged_at: string | null
  required_deliverables: ('file' | 'link' | 'answer')[]
  required_file_types?: FileType[]
  round_id: string | null
  estimate_hours: number | null
  tags: string[]
  sort_order: number
  created_by: string | null
  created_at: string
  updated_at: string
  completed_at: string | null
  deleted_at: string | null
  /** The task's own company; else its project's (0035). */
  company_id?: string | null
  task_people?: { user_id: string }[]
  /** المكلَّفون (doer) and المسؤولون (owner), from task_team. */
  task_team?: { user_id: string; role: 'doer' | 'owner' }[]
  // Counts that come with list queries
  checklist_items?: { done: boolean }[]
  comments?: { count: number }[]
  attachments?: { count: number }[]
  reviews?: { decision: 'approved' | 'changes_requested'; created_at: string }[]
}

/** Sent back by the reviewer and not yet sent again. */
export const changesRequested = (t: Task) => {
  if (t.status === 'in_review' || t.status === 'done' || !t.reviews?.length) return false
  const last = [...t.reviews].sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  return last.decision === 'changes_requested'
}

export const checklistCount = (t: Task) => {
  const items = t.checklist_items ?? []
  return items.length ? `${items.filter((i) => i.done).length}/${items.length}` : null
}
export const countOf = (rel?: { count: number }[]) => rel?.[0]?.count ?? 0

export interface ChecklistItem {
  id: string; task_id: string; position: number; text: string; required: boolean; needs_proof: boolean
  done: boolean; done_by: string | null; done_at: string | null; proof_path: string | null
  /** Whose step it is (null = everyone on the task), who wrote it, and where its file or folder is (0046). */
  member_id?: string | null; created_by?: string | null
  path?: string | null; pcloud_id?: number | null; pcloud_is_folder?: boolean
  /** Its further files and folders (0049). */
  more_places?: { path: string | null; pcloud_id: number | null; pcloud_is_folder: boolean }[]
}

export interface Comment {
  id: string; task_id: string; parent_id: string | null; author_id: string; body: string
  created_at: string; edited_at: string | null; deleted_at: string | null
  comment_reactions?: { user_id: string; emoji: string }[]
  /** #file tags in the message (0026). */
  file_refs?: FileRef[]
  /** Pictures sent with the message. */
  attachments?: { id: string; name: string; path: string; mime: string | null; size_bytes: number | null }[]
}

/** A task file named in a chat message with #. */
export interface FileRef { kind: 'attachment' | 'pcloud'; id: string | number; name: string; path?: string }

export interface Attachment {
  id: string; task_id: string; comment_id: string | null; path: string; name: string
  mime: string | null; size_bytes: number | null; uploaded_by: string | null; created_at: string
  /** Set when the picture was sent back with a review ("send back for edits"). */
  review_id?: string | null
}

export interface Review { id: string; task_id: string; reviewer_id: string | null; decision: 'approved' | 'changes_requested'; comment: string | null; created_at: string }

export interface Activity {
  id: number; task_id: string | null; project_id: string | null; actor_id: string | null
  action: 'created' | 'changed' | 'assigned' | 'unassigned' | 'tagged' | 'untagged' | 'reviewed' | 'commented'
  field: string | null; old_value: string | null; new_value: string | null; created_at: string
}

export type FileType = 'revit' | 'autocad' | 'pdf' | 'pptx' | 'excel' | 'image' | 'video'
export const FILE_TYPES: FileType[] = ['revit', 'autocad', 'pdf', 'pptx', 'excel', 'image', 'video']
/** Usually too big for the app (10 MB): kept on pCloud and handed in as a link. */
export const BIG_FILE_TYPES: FileType[] = ['revit', 'autocad', 'video']

/** Everyone doing the task (المكلَّفون), first doer first. */
export const assigneeIds = (t: Task) => {
  const team = (t.task_team ?? []).filter((m) => m.role === 'doer').map((m) => m.user_id)
  const first = t.assignee_id ? [t.assignee_id] : []
  return [...first, ...team.filter((id) => id !== t.assignee_id)]
}
/** The managers in charge (المسؤولون); the reviewer counts as one. */
export const ownerIds = (t: Task) => {
  const team = (t.task_team ?? []).filter((m) => m.role === 'owner').map((m) => m.user_id)
  const first = t.reviewer_id && (team.length === 0 || team.includes(t.reviewer_id)) ? [t.reviewer_id] : []
  return [...first, ...team.filter((id) => id !== t.reviewer_id)]
}
export const taggedIds = (t: Task) => (t.task_people ?? []).map((p) => p.user_id)
export const taskKey = (t: Pick<Task, 'number'>) => `CVI-${t.number}`
