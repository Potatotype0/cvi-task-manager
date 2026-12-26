/** Exports of finished tasks for the client (0052_task_exports.sql). The server does the work; managers read the rows. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useMe } from '@/features/auth/AuthProvider'
import i18n from '@/i18n'
import { exportTask, stopExport } from '@/lib/pcloud'
import { isManagerRole } from '@/lib/permissions'
import { supabase } from '@/lib/supabase'
import type { Deliverable } from './workApi'

export interface TaskExport {
  id: string; task_id: string | null; project_id: string | null; number: number; name: string
  state: 'running' | 'ready' | 'failed'; error: string | null; folder_path: string | null; items: number
  link: string | null; created_by: string | null; created_at: string; stop_wanted_at: string | null; stopped_at: string | null
}

/** Exports of one task or one project, newest first. Managers only. */
function useExports(column: 'task_id' | 'project_id', id: string | undefined) {
  const me = useMe()
  return useQuery({
    queryKey: ['exports', column, id], enabled: !!id && isManagerRole(me), retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from('task_exports').select('*').eq(column, id!).order('created_at', { ascending: false })
      if (error) throw error
      return data as TaskExport[]
    },
  })
}
export const useTaskExports = (taskId: string) => useExports('task_id', taskId)
export const useProjectExports = (projectId: string) => useExports('project_id', projectId)

/** What of a hand-in can be copied: uploaded files and pCloud places (not pasted links or written answers). */
export const canExport = (d: Deliverable) => d.kind === 'file' && (!!d.attachments || Number(d.pcloud_id) > 0)

const KNOWN = ['not-allowed', 'no-files', 'not-done', 'files-changed', 'no-project-folder', 'no-cvi-folder', 'outside', 'folder-holds-exports',
  'busy', 'pcloud-full', 'export-failed', 'not-connected', 'token-expired', 'missing', 'bad-request']
export const exportErrorKey = (e: unknown) => {
  const word = (e as Error | null)?.message ?? ''
  return `export.err.${KNOWN.includes(word) ? word : 'other'}`
}

export function useExportTask(taskId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (ids: string[]) => exportTask(taskId, ids),
    onSuccess: () => toast.success(i18n.t('export.doneToast')),
    onSettled: () => qc.invalidateQueries({ queryKey: ['exports'] }),
  })
}

export function useStopExport() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: stopExport,
    onSuccess: () => toast.success(i18n.t('export.stoppedToast')),
    onError: () => toast.error(i18n.t('export.stopFailed')),
    onSettled: () => qc.invalidateQueries({ queryKey: ['exports'] }),
  })
}
