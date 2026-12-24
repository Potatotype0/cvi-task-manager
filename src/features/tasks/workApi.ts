/**
 * v0.1 task pieces: "Got it", tags, labels, deliverables and extensions.
 * The database enforces every rule; these hooks only call it.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { errorKey, supabase } from '@/lib/supabase'
import type { Label } from '@/lib/types'
import { refreshTask, uploadFile } from './api'
import { prepareUpload } from './shrink'
import { runOrQueue } from '@/features/offline/sync'

const ok = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T }
const fail = (e: unknown) => toast.error(i18n.t(errorKey(e)))

export type DeliverableKind = 'file' | 'link' | 'answer'
export const DELIVERABLE_KINDS: DeliverableKind[] = ['file', 'link', 'answer']

export interface Deliverable {
  id: string; task_id: string; kind: DeliverableKind; link: string | null; answer: string | null
  attachment_id: string | null; created_by: string | null; created_at: string
  attachments?: { name: string; path: string } | null
  /** Handed in through pCloud (0025): a folder or a file, with its P: path. */
  pcloud_id?: number | null; pcloud_is_folder?: boolean; path?: string | null; name?: string | null; ext?: string | null; size?: number | null
}

/** One pCloud place in a hand-in. */
export interface HandInItem { id: number; folder: boolean; path: string; name: string; ext?: string; size?: number }

export interface ExtensionRequest {
  id: string; task_id: string; requested_by: string | null; new_due_at: string; reason: string
  status: 'pending' | 'approved' | 'declined'; decided_by: string | null; decided_at: string | null; created_at: string
}

function useRefresh() {
  const qc = useQueryClient()
  return (taskId: string) => {
    // Only this task is re-read, not every task in the lists.
    void refreshTask(qc, taskId)
    qc.invalidateQueries({ queryKey: ['activity'] })
    qc.invalidateQueries({ queryKey: ['deliverables', taskId] })
    qc.invalidateQueries({ queryKey: ['extensions', taskId] })
    qc.invalidateQueries({ queryKey: ['task-labels', taskId] })
  }
}

export function useAcknowledge() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async (taskId: string) => { ok(await supabase.rpc('acknowledge_task', { p_task: taskId })) },
    onError: fail,
    onSettled: (_d, _e, taskId) => refresh(taskId),
  })
}

export function useTagPerson() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async ({ taskId, userId, tag }: { taskId: string; userId: string; tag: boolean }) => {
      ok(await supabase.rpc(tag ? 'tag_person' : 'untag_person', { p_task: taskId, p_user: userId }))
    },
    onError: fail,
    onSettled: (_d, _e, v) => refresh(v.taskId),
  })
}

export function useLabels() {
  return useQuery({
    queryKey: ['labels'], staleTime: 10 * 60_000,
    queryFn: async () => ok(await supabase.from('labels').select('*').order('kind').order('position')) as Label[],
  })
}

export function useTaskLabels(taskId: string | null) {
  return useQuery({
    queryKey: ['task-labels', taskId], enabled: !!taskId,
    queryFn: async () => (ok(await supabase.from('task_labels').select('label_id').eq('task_id', taskId!)) as { label_id: string }[]).map((r) => r.label_id),
  })
}

export async function setTaskLabels(taskId: string, labelIds: string[], current: string[] = []) {
  const add = labelIds.filter((id) => !current.includes(id))
  const remove = current.filter((id) => !labelIds.includes(id))
  if (remove.length) ok(await supabase.from('task_labels').delete().eq('task_id', taskId).in('label_id', remove))
  if (add.length) ok(await supabase.from('task_labels').insert(add.map((label_id) => ({ task_id: taskId, label_id }))))
}

export function useSetTaskLabels() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ taskId, labelIds, current }: { taskId: string; labelIds: string[]; current: string[] }) => setTaskLabels(taskId, labelIds, current),
    onError: fail,
    onSettled: (_d, _e, v) => refresh(v.taskId),
  })
}

export function useDeliverables(taskId: string | null) {
  return useQuery({
    queryKey: ['deliverables', taskId], enabled: !!taskId,
    queryFn: async () => ok(await supabase.from('task_deliverables').select('*, attachments(name, path)').eq('task_id', taskId!).order('created_at')) as Deliverable[],
  })
}

export function useAddDeliverable(taskId: string) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async (input: { kind: 'link'; link: string } | { kind: 'answer'; answer: string } | { kind: 'file'; file: File } | { kind: 'file'; link: string }) => {
      const { data: u } = await supabase.auth.getUser()
      if (input.kind === 'file' && 'link' in input) {
        // A big file kept on pCloud: its link stands in for the upload.
        ok(await supabase.from('task_deliverables').insert({ task_id: taskId, kind: 'file', link: input.link, created_by: u.user?.id }))
      } else if (input.kind === 'file') {
        const file = await prepareUpload(input.file)
        if (!navigator.onLine) {
          await runOrQueue({ id: crypto.randomUUID(), kind: 'photo', taskId, payload: { blob: file, name: file.name, type: file.type, deliverable: true } }, async () => {})
          return
        }
        const path = await uploadFile(taskId, file)
        const att = ok(await supabase.from('attachments').insert({
          task_id: taskId, path, name: file.name, mime: file.type || null, size_bytes: file.size, uploaded_by: u.user?.id,
        }).select('id').single()) as { id: string }
        ok(await supabase.from('task_deliverables').insert({ task_id: taskId, kind: 'file', attachment_id: att.id, created_by: u.user?.id }))
      } else {
        ok(await supabase.from('task_deliverables').insert({ task_id: taskId, created_by: u.user?.id, ...input }))
      }
    },
    onError: fail,
    onSettled: () => refresh(taskId),
  })
}

/** pCloud folders / files picked in the delivery box: kept as 'file' deliverables, each one removable again. */
export function useAddPcloudPlaces(taskId: string) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async (items: HandInItem[]) => {
      const { data: u } = await supabase.auth.getUser()
      const have = ok(await supabase.from('task_deliverables').select('pcloud_id,pcloud_is_folder').eq('task_id', taskId).not('pcloud_id', 'is', null)) as { pcloud_id: number; pcloud_is_folder: boolean }[]
      const rows = items.filter((i) => !have.some((h) => Number(h.pcloud_id) === i.id && h.pcloud_is_folder === i.folder))
        .map((i) => ({ task_id: taskId, kind: 'file', pcloud_id: i.id, pcloud_is_folder: i.folder, path: i.path, name: i.name || null, ext: i.ext?.toLowerCase() || null, size: i.size ?? null, created_by: u.user?.id }))
      if (rows.length) ok(await supabase.from('task_deliverables').insert(rows))
    },
    onError: fail,
    onSettled: () => refresh(taskId),
  })
}

export function useRemoveDeliverable(taskId: string) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async (id: string) => { ok(await supabase.from('task_deliverables').delete().eq('id', id)) },
    onError: fail,
    onSettled: () => refresh(taskId),
  })
}

/** Hand in: where the work is in pCloud plus a note, then off to review (or done). */
export function useHandIn(taskId: string) {
  const refresh = useRefresh()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ note, items }: { note: string; items: HandInItem[] }) =>
      ok(await supabase.rpc('hand_in', { p_task: taskId, p_note: note.trim() || null, p_items: items })) as string,
    onSuccess: (status) => toast.success(i18n.t(status === 'done' ? 'handin.doneToast' : 'handin.sentToast')),
    onError: fail,
    onSettled: () => { refresh(taskId); qc.invalidateQueries({ queryKey: ['comments', taskId] }) },
  })
}

/** Sent by mistake: the doer takes it back to work. What he handed in stays on the task. */
export function usePullBack(taskId: string) {
  const refresh = useRefresh()
  return useMutation({
    // Only while it still waits: an approval that came first must never be undone by an old screen.
    mutationFn: async () => (ok(await supabase.from('tasks').update({ status: 'in_progress' }).eq('id', taskId).eq('status', 'in_review').select('id')) as { id: string }[]).length > 0,
    onSuccess: (pulled) => { if (pulled) toast.success(i18n.t('handin.pulledToast')); else toast(i18n.t('handin.pullTooLate')) },
    onError: fail,
    onSettled: () => refresh(taskId),
  })
}

export function useExtensions(taskId: string | null) {
  return useQuery({
    queryKey: ['extensions', taskId], enabled: !!taskId,
    queryFn: async () => ok(await supabase.from('extension_requests').select('*').eq('task_id', taskId!).order('created_at')) as ExtensionRequest[],
  })
}

export function useRequestExtension(taskId: string) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async ({ newDueAt, reason }: { newDueAt: string; reason: string }) => {
      ok(await supabase.rpc('request_extension', { p_task: taskId, p_new_due: newDueAt, p_reason: reason }))
    },
    onSuccess: () => toast.success(i18n.t('task.extensionSent')),
    onError: fail,
    onSettled: () => refresh(taskId),
  })
}

/** Change my own request while it still waits (0051). */
export function useEditExtension(taskId: string) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async ({ id, newDueAt, reason }: { id: string; newDueAt: string; reason: string }) => {
      ok(await supabase.rpc('edit_extension', { p_request: id, p_new_due: newDueAt, p_reason: reason }))
    },
    onSuccess: () => toast.success(i18n.t('task.extensionEdited')),
    onError: fail,
    onSettled: () => refresh(taskId),
  })
}

export interface Overtime {
  id: string; task_id: string; user_id: string; day: string; hours: number; note: string | null; created_at: string
}

/** Overtime logged on a task, newest day first. */
export function useOvertime(taskId: string | null) {
  return useQuery({
    queryKey: ['overtime', taskId], enabled: !!taskId,
    queryFn: async () => (ok(await supabase.from('task_overtime').select('*').eq('task_id', taskId!).order('day', { ascending: false })) as Overtime[])
      .map((o) => ({ ...o, hours: Number(o.hours) })),
  })
}

/** "I worked overtime": one row per person, task and day; saving again changes it. */
export function useLogOvertime(taskId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ day, hours, note }: { day: string; hours: number; note: string }) => {
      ok(await supabase.from('task_overtime').upsert(
        { task_id: taskId, day, hours, note: note.trim() || null }, { onConflict: 'task_id,user_id,day' }))
    },
    onSuccess: () => toast.success(i18n.t('overtime.saved')),
    onError: fail,
    onSettled: () => qc.invalidateQueries({ queryKey: ['overtime', taskId] }),
  })
}

export function useRemoveOvertime(taskId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => { ok(await supabase.from('task_overtime').delete().eq('id', id)) },
    onError: fail,
    onSettled: () => qc.invalidateQueries({ queryKey: ['overtime', taskId] }),
  })
}

/** The manager answers "more time" with their own date (0022). */
export function useSetExtensionDate(taskId: string) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async ({ id, due }: { id: string; due: string }) => {
      ok(await supabase.rpc('set_extension_date', { p_request: id, p_due: due }))
    },
    onError: fail,
    onSettled: () => refresh(taskId),
  })
}

export function useDecideExtension(taskId: string) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: async ({ id, approve }: { id: string; approve: boolean }) => {
      ok(await supabase.rpc('decide_extension', { p_request: id, p_approve: approve }))
    },
    onError: fail,
    onSettled: () => refresh(taskId),
  })
}
