import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { sweepExports } from '@/lib/pcloud'
import { errorKey, FILES_BUCKET, supabase } from '@/lib/supabase'
import type { Activity, Attachment, ChecklistItem, Review, Task } from '@/lib/types'
import { prepareUpload } from './shrink'
import { assertRoom } from './storageUsage'
import { runOrQueue } from '@/features/offline/sync'
import { addPcloudFiles, type PickedFile } from './pcloudFilesApi'
import { saveParts } from './partsApi'
import type { stepsToSave } from './checklistLogic'
import { placeRow, recentSince } from '@/features/realtime/rowPatch'
import type { QueryClient } from '@tanstack/react-query'

const ok = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T }
const fail = (e: unknown) => toast.error(i18n.t(errorKey(e)))

const TASK_SELECT = '*, task_people(user_id), task_team(user_id, role)'
// Lists also show checklist progress and comment/file counts on each row.
const LIST_SELECT = '*, task_people(user_id), task_team(user_id, role), checklist_items(done), comments(count), attachments(count), reviews(decision, created_at)'

/**
 * Tasks the signed-in person may see (the database filters).
 * One project: all of its tasks. All projects: only current work (open, or finished in the
 * last 30 days), so the list stays small however many years of work the office builds up.
 */
export function useTasks(projectId?: string) {
  return useQuery({
    queryKey: ['tasks', projectId ?? 'all'],
    queryFn: async () => {
      let q = supabase.from('tasks').select(LIST_SELECT).is('deleted_at', null)
      if (projectId) q = q.eq('project_id', projectId)
      else q = q.or(`status.neq.done,completed_at.is.null,completed_at.gte.${recentSince()}`)
      return ok(await q.order('sort_order')) as Task[]
    },
  })
}

/** Finished tasks I may see, newest first (the "Finished" page). */
export function useDoneTasks() {
  return useQuery({
    queryKey: ['tasks-done'], staleTime: 60_000,
    queryFn: async () => ok(await supabase.from('tasks').select(LIST_SELECT).is('deleted_at', null).eq('status', 'done')
      .order('completed_at', { ascending: false, nullsFirst: false }).limit(1000)) as Task[],
  })
}

/** One task as a list row (with counts), for updating cached lists when only it changed. */
export async function fetchListRow(id: string) {
  return ok(await supabase.from('tasks').select(LIST_SELECT).eq('id', id).maybeSingle()) as Task | null
}

/** Re-read one task and swap it into every cached list; if that fails, re-read the lists. */
export async function refreshTask(qc: QueryClient, id: string) {
  qc.invalidateQueries({ queryKey: ['task', id] })
  qc.invalidateQueries({ queryKey: ['tasks-done'] })
  qc.invalidateQueries({ queryKey: ['company-tasks'] })
  let row: Task | null
  try { row = await fetchListRow(id) } catch { qc.invalidateQueries({ queryKey: ['tasks'] }); return }
  for (const [key, list] of qc.getQueriesData<Task[]>({ queryKey: ['tasks'] })) {
    if (Array.isArray(list)) qc.setQueryData(key, placeRow(list, String(key[1] ?? 'all'), id, row))
  }
}

export function useTask(id: string | null) {
  return useQuery({
    queryKey: ['task', id], enabled: !!id,
    queryFn: async () => ok(await supabase.from('tasks').select(TASK_SELECT).eq('id', id!).maybeSingle()) as Task | null,
  })
}

/** Patch every cached copy of a task so the screen changes instantly. */
function patchCaches(qc: ReturnType<typeof useQueryClient>, id: string, patch: Partial<Task>) {
  const undo: [readonly unknown[], unknown][] = []
  for (const [key, data] of qc.getQueriesData<Task[] | Task | null>({ predicate: (q) => ['tasks', 'task'].includes(q.queryKey[0] as string) })) {
    undo.push([key, data])
    if (Array.isArray(data)) qc.setQueryData(key, data.map((t) => (t.id === id ? { ...t, ...patch } : t)))
    else if (data && data.id === id) qc.setQueryData(key, { ...data, ...patch })
  }
  return () => undo.forEach(([k, d]) => qc.setQueryData<Task[] | Task | null>(k, d as Task[] | Task | null))
}

/** After my own change: re-read just the tasks I changed (all lists if not known). */
const refreshTasks = (qc: ReturnType<typeof useQueryClient>, ids?: (string | undefined)[]) => {
  const known = (ids ?? []).filter((x): x is string => !!x)
  if (known.length && known.length <= 15) known.forEach((id) => void refreshTask(qc, id))
  else {
    qc.invalidateQueries({ queryKey: ['tasks'] }); qc.invalidateQueries({ queryKey: ['task'] })
    qc.invalidateQueries({ queryKey: ['tasks-done'] }); qc.invalidateQueries({ queryKey: ['company-tasks'] })
  }
  qc.invalidateQueries({ queryKey: ['activity'] })
}

export function useUpdateTask() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<Task> }) => {
      // Moving a task works with no signal: it is sent when the phone is back online.
      if (Object.keys(patch).length === 1 && patch.status) {
        await runOrQueue({ id: crypto.randomUUID(), kind: 'status', taskId: id, payload: { status: patch.status } },
          async () => { ok(await supabase.from('tasks').update(patch).eq('id', id)) })
        return null
      }
      return ok(await supabase.from('tasks').update(patch).eq('id', id).select(TASK_SELECT).single()) as Task
    },
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: ['tasks'] })
      return { undo: patchCaches(qc, id, patch) }
    },
    onError: (e, _v, ctx) => { ctx?.undo(); fail(e) },
    // Maybe a finished task was opened again: its client link must stop now, not at the next pCloud call.
    onSuccess: (_d, v) => { if (v.patch.status && v.patch.status !== 'done') void sweepExports().then(() => qc.invalidateQueries({ queryKey: ['exports'] })) },
    onSettled: (_d, _e, v) => refreshTasks(qc, [v.id]),
  })
}

/** Same change on many tasks (bulk edit). */
export function useBulkUpdate() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ ids, patch }: { ids: string[]; patch: Partial<Task> }) => {
      const errors: unknown[] = []
      for (const id of ids) {
        const { error } = await supabase.from('tasks').update(patch).eq('id', id)
        if (error) errors.push(error)
      }
      if (errors.length) throw errors[0]
    },
    onMutate: ({ ids, patch }) => ({ undo: ids.map((id) => patchCaches(qc, id, patch)) }),
    onError: (e, _v, ctx) => { ctx?.undo.forEach((u) => u()); fail(e) },
    onSettled: (_d, _e, v) => refreshTasks(qc, v.ids),
  })
}

export interface NewTask {
  title: string
  subject?: string | null
  /** pCloud files chosen in the New task window (saved after the task exists). */
  pcloud_files?: PickedFile[]
  project_id?: string | null
  /** For work that is not a project (a brochure, a portfolio): the company it is for. */
  company_id?: string | null
  phase_id?: string | null
  parent_id?: string | null
  column_id?: string | null
  status?: Task['status']
  priority?: Task['priority']
  due_date?: string | null
  due_at?: string | null
  required_deliverables?: ('file' | 'link' | 'answer')[]
  required_file_types?: Task['required_file_types']
  start_date?: string | null
  start_at?: string | null
  reviewer_id?: string | null
  approval_required?: boolean
  folder_path?: string | null
  folder_id?: number | null
  description?: unknown
  estimate_hours?: number | null
  tags?: string[]
  assignees?: string[]
  /** المسؤولون: managers in charge; the first one reviews. */
  owners?: string[]
  /** A part for each doer (person id -> text), when the task is split between several. */
  parts?: Record<string, string>
  checklist?: ReturnType<typeof stepsToSave>
  /** The draft it was made from: gone once the task exists. */
  draft_id?: string
}

export function useCreateTask() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ assignees = [], owners = [], parts = {}, checklist = [], pcloud_files = [], draft_id, ...input }: NewTask) => {
      const { data: u } = await supabase.auth.getUser()
      const task = ok(await supabase.from('tasks').insert({ ...input, assignee_id: assignees[0] ?? null, created_by: u.user?.id }).select('id, number').single()) as Pick<Task, 'id' | 'number'>
      if (draft_id) {
        const { error } = await supabase.from('task_drafts').delete().eq('id', draft_id)
        if (error) toast.error(i18n.t('drafts.stillThere'))
      }
      // Several doers or people in charge: the whole team in one call.
      if (assignees.length > 1 || owners.length) ok(await supabase.rpc('set_task_team', { p_task: task.id, p_doers: assignees, p_owners: owners }))
      // Each doer's own part (silent: they are told about the task itself). A missing 0043 must not lose the task.
      if (Object.keys(parts).length) await saveParts(task.id, parts, false).catch(() => toast.error(i18n.t('task.partsFailed')))
      // Like the parts: a checklist that cannot be saved (0046 missing) must not lose the task.
      if (checklist.length) {
        const { error } = await supabase.from('checklist_items').insert(checklist.map((c, i) => ({ ...c, task_id: task.id, position: i })))
        if (error) toast.error(i18n.t('task.checklistFailed'))
      }
      if (pcloud_files.length) await addPcloudFiles(task.id, pcloud_files)
      return task
    },
    onError: fail,
    onSettled: (task, _e, v) => {
      if (v.draft_id) void qc.invalidateQueries({ queryKey: ['drafts'] })
      return refreshTasks(qc, [task?.id])
    },
  })
}

export function useSetAssignees() {
  const qc = useQueryClient()
  return useMutation({
    // One assignee per task: the database records whoever reassigns as the new giver.
    mutationFn: async ({ taskId, userId }: { taskId: string; userId: string | null }) => {
      ok(await supabase.rpc('assign_task', { p_task: taskId, p_user: userId }))
    },
    onError: fail,
    onSettled: (_d, _e, v) => refreshTasks(qc, [v.taskId]),
  })
}

/** Replace the doers and the people in charge of a task. */
export function useSetTeam() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ taskId, doers, owners }: { taskId: string; doers: string[]; owners: string[] }) => {
      ok(await supabase.rpc('set_task_team', { p_task: taskId, p_doers: doers, p_owners: owners }))
    },
    onError: fail,
    onSettled: (_d, _e, v) => refreshTasks(qc, [v.taskId]),
  })
}

export function useReview() {
  const qc = useQueryClient()
  return useMutation({
    /** images: ids of pictures the reviewer just uploaded to the task (marked up), sent back with the note. */
    mutationFn: async (v: { taskId: string; decision: 'approved' | 'changes_requested'; comment?: string; images?: string[] }) =>
      ok(await supabase.rpc('review_task', { p_task: v.taskId, p_decision: v.decision, p_comment: v.comment ?? null, ...(v.images?.length ? { p_images: v.images } : {}) })),
    onError: fail,
    onSettled: (_d, _e, v) => {
      refreshTasks(qc, [v.taskId])
      qc.invalidateQueries({ queryKey: ['reviews', v.taskId] })
      qc.invalidateQueries({ queryKey: ['comments', v.taskId] })
      qc.invalidateQueries({ queryKey: ['attachments', v.taskId] })
    },
  })
}

export function useReviews(taskId: string | null) {
  return useQuery({
    queryKey: ['reviews', taskId], enabled: !!taskId,
    queryFn: async () => ok(await supabase.from('reviews').select('*').eq('task_id', taskId!).order('created_at')) as Review[],
  })
}

/** Latest changes on any task I can see, for the My Tasks side column. */
export function useRecentActivity(limit = 8) {
  return useQuery({
    queryKey: ['activity', 'recent', limit],
    queryFn: async () => ok(await supabase.from('activity_log')
      .select('*').not('task_id', 'is', null).in('action', ['created', 'assigned', 'reviewed', 'changed'])
      .order('created_at', { ascending: false }).limit(40)) as Activity[],
    select: (rows) => rows.filter((a) => a.action !== 'changed' || a.field === 'status').slice(0, limit),
  })
}

export function useActivity(taskId: string | null) {
  return useQuery({
    queryKey: ['activity', taskId], enabled: !!taskId,
    queryFn: async () => ok(await supabase.from('activity_log').select('*').eq('task_id', taskId!).order('created_at', { ascending: false }).limit(100)) as Activity[],
  })
}

// ---------- Checklist ----------
export function useChecklist(taskId: string | null) {
  return useQuery({
    queryKey: ['checklist', taskId], enabled: !!taskId,
    queryFn: async () => ok(await supabase.from('checklist_items').select('*').eq('task_id', taskId!).order('position')) as ChecklistItem[],
  })
}

/** How many steps colleagues still have open. Their lists are private (0047), so only the number is known. */
export function useOthersLeft(taskId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['checklist-others', taskId], enabled, staleTime: 0, refetchInterval: 60_000, retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('checklist_others_left', { p_task: taskId })
      return error ? 0 : Number(data ?? 0) // before 0047 there is nothing to ask
    },
  })
}

export function useChecklistMutations(taskId: string) {
  const qc = useQueryClient()
  const key = ['checklist', taskId]
  const settle = () => qc.invalidateQueries({ queryKey: key })
  const add = useMutation({
    mutationFn: async (item: { text: string; member_id: string | null; required: boolean; needs_proof: boolean; position: number }) =>
      ok(await supabase.from('checklist_items').insert({ ...item, task_id: taskId })),
    onError: fail, onSettled: settle,
  })
  const update = useMutation({
    mutationFn: async ({ id, ...patch }: Partial<ChecklistItem> & { id: string }) => {
      if (Object.keys(patch).length === 1 && typeof patch.done === 'boolean') {
        await runOrQueue({ id: crypto.randomUUID(), kind: 'checklist', taskId, payload: { id, done: patch.done } },
          async () => { ok(await supabase.from('checklist_items').update(patch).eq('id', id)) })
        return
      }
      ok(await supabase.from('checklist_items').update(patch).eq('id', id))
    },
    onMutate: ({ id, ...patch }) => {
      const prev = qc.getQueryData<ChecklistItem[]>(key)
      qc.setQueryData(key, prev?.map((c) => (c.id === id ? { ...c, ...patch } : c)))
      return { prev }
    },
    onError: (e, _v, ctx) => { qc.setQueryData(key, ctx?.prev); fail(e) },
    onSettled: settle,
  })
  const remove = useMutation({
    mutationFn: async (id: string) => ok(await supabase.from('checklist_items').delete().eq('id', id)),
    onError: fail, onSettled: settle,
  })
  return { add, update, remove }
}

// ---------- Files ----------
export function useAttachments(taskId: string | null) {
  return useQuery({
    queryKey: ['attachments', taskId], enabled: !!taskId,
    queryFn: async () => ok(await supabase.from('attachments').select('*').eq('task_id', taskId!).order('created_at')) as Attachment[],
  })
}

const safeName = (name: string) => name.replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(-80)

/** Upload to task-files/<taskId>/<time>-<name>; returns the storage path. */
export async function uploadFile(taskId: string, file: File) {
  await assertRoom(file.size)
  const path = `${taskId}/${Date.now()}-${safeName(file.name)}`
  const { error } = await supabase.storage.from(FILES_BUCKET).upload(path, file, { contentType: file.type || undefined })
  if (error) throw error
  return path
}

/** Upload files to a task's attachments; returns the new files' ids, in order. */
export async function uploadAttachments(taskId: string, files: File[]) {
  const { data: u } = await supabase.auth.getUser()
  const ids: string[] = []
  for (const original of files) {
    const file = await prepareUpload(original)
    const path = await uploadFile(taskId, file)
    const row = ok(await supabase.from('attachments').insert({
      task_id: taskId, path, name: file.name, mime: file.type || null, size_bytes: file.size, uploaded_by: u.user?.id,
    }).select('id').single()) as { id: string } | null
    if (row?.id) ids.push(row.id)
  }
  return ids
}

export function useUploadAttachments(taskId: string) {
  const qc = useQueryClient()
  return useMutation({
    /** Returns the new files' ids, in order. */
    mutationFn: (files: File[]) => uploadAttachments(taskId, files),
    onError: fail,
    onSettled: () => qc.invalidateQueries({ queryKey: ['attachments', taskId] }),
  })
}

export function useDeleteAttachment(taskId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (a: Attachment) => {
      ok(await supabase.from('attachments').delete().eq('id', a.id))
      await supabase.storage.from(FILES_BUCKET).remove([a.path])
    },
    onError: fail,
    onSettled: () => qc.invalidateQueries({ queryKey: ['attachments', taskId] }),
  })
}

/** Short-lived links for private files. */
export function useSignedUrls(paths: string[]) {
  return useQuery({
    queryKey: ['signed', ...paths], enabled: paths.length > 0, staleTime: 50 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(FILES_BUCKET).createSignedUrls(paths, 3600)
      if (error) throw error
      return Object.fromEntries((data ?? []).map((d) => [d.path, d.signedUrl])) as Record<string, string>
    },
  })
}
