/** v0.1 project life: rounds, close / reopen, pause / resume, stall, trash. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { errorKey, FILES_BUCKET, supabase } from '@/lib/supabase'
import type { Activity, Attachment, Project, Round, Task } from '@/lib/types'

const ok = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T }
const fail = (e: unknown) => toast.error(i18n.t(errorKey(e)))

export function useRounds(projectId: string | undefined) {
  return useQuery({
    queryKey: ['rounds', projectId], enabled: !!projectId,
    queryFn: async () => ok(await supabase.from('project_rounds').select('*').eq('project_id', projectId!).order('number')) as Round[],
  })
}

function useRefreshProject() {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: ['projects'] })
    qc.invalidateQueries({ queryKey: ['rounds'] })
    qc.invalidateQueries({ queryKey: ['stalled'] })
    qc.invalidateQueries({ queryKey: ['tasks'] })
    qc.invalidateQueries({ queryKey: ['activity'] })
  }
}

/** One RPC per life-cycle step; all refresh the same caches. */
function useRpc<V>(fn: string, args: (v: V) => Record<string, unknown>) {
  const refresh = useRefreshProject()
  return useMutation({
    mutationFn: async (v: V) => ok(await supabase.rpc(fn, args(v))),
    onError: fail,
    onSettled: refresh,
  })
}

export const useCloseProject = () => useRpc<{ id: string; note: string }>('close_project', (v) => ({ p_project: v.id, p_note: v.note }))
export const useUndoClose = () => useRpc<string>('undo_close_project', (id) => ({ p_project: id }))
export const useReopenProject = () => useRpc<string>('reopen_project', (id) => ({ p_project: id }))
export const usePauseProject = () => useRpc<{ id: string; note: string }>('pause_project', (v) => ({ p_project: v.id, p_note: v.note }))
export const useResumeProject = () => useRpc<string>('resume_project', (id) => ({ p_project: id }))

export function useStalled() {
  return useQuery({
    queryKey: ['stalled'], staleTime: 10 * 60_000,
    queryFn: async () => (ok(await supabase.rpc('stalled_projects')) as string[] | null) ?? [],
  })
}

/** Everything the "since you left" card reads. */
export function useProjectHistory(projectId: string | undefined) {
  return useQuery({
    queryKey: ['activity', 'project', projectId], enabled: !!projectId,
    queryFn: async () => {
      const activity = ok(await supabase.from('activity_log').select('*').eq('project_id', projectId!)
        .order('created_at', { ascending: false }).limit(50)) as Activity[]
      const files = ok(await supabase.from('attachments').select('*, tasks!inner(project_id)').eq('tasks.project_id', projectId!)
        .order('created_at', { ascending: false }).limit(5)) as Attachment[]
      return { activity, files }
    },
  })
}

export function useTrash() {
  return useQuery({
    queryKey: ['trash'],
    queryFn: async () => {
      const tasks = ok(await supabase.from('tasks').select('id, number, title, deleted_at, deleted_by, project_id').not('deleted_at', 'is', null)
        .order('deleted_at', { ascending: false })) as (Pick<Task, 'id' | 'number' | 'title' | 'deleted_at' | 'project_id'> & { deleted_by: string | null })[]
      const projects = ok(await supabase.from('projects').select('id, name, deleted_at, deleted_by').not('deleted_at', 'is', null)
        .order('deleted_at', { ascending: false })) as (Pick<Project, 'id' | 'name' | 'deleted_at'> & { deleted_by: string | null })[]
      return { tasks, projects }
    },
  })
}

export function useRestore() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ table, id }: { table: 'tasks' | 'projects'; id: string }) => {
      ok(await supabase.from(table).update({ deleted_at: null }).eq('id', id))
    },
    onError: fail,
    onSettled: () => { qc.invalidateQueries({ queryKey: ['trash'] }); qc.invalidateQueries({ queryKey: ['tasks'] }); qc.invalidateQueries({ queryKey: ['projects'] }) },
  })
}

/**
 * Delete trashed tasks and projects for good (admin and top manager, 0030). The database
 * removes the rows and returns the files they held; then the files are removed from storage.
 */
export function useDeleteForever() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ tasks = [], projects = [] }: { tasks?: string[]; projects?: string[] }) => {
      const paths = (ok(await supabase.rpc('delete_forever', { p_tasks: tasks, p_projects: projects })) as string[] | null) ?? []
      // Files: best effort, 100 at a time. A file left behind takes space but shows nowhere.
      for (let i = 0; i < paths.length; i += 100) await supabase.storage.from(FILES_BUCKET).remove(paths.slice(i, i + 100))
      return tasks.length + projects.length
    },
    onSuccess: (n) => toast.success(i18n.t('trash.deletedForever', { count: n })),
    onError: fail,
    onSettled: () => { qc.invalidateQueries({ queryKey: ['trash'] }); qc.invalidateQueries({ queryKey: ['project-counts'] }) },
  })
}

export { daysLeftInTrash } from './sinceYouLeft'
