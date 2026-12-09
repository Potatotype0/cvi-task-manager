/** The pCloud files a giver chose for a task (0021_pcloud_company.sql: task_pcloud_files). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { errorKey, supabase } from '@/lib/supabase'

/** A file picked in the pCloud window, before or after it is saved on a task. */
export interface PickedFile { file_id: number; name: string; path: string; ext: string; size: number }
export interface TaskPcloudFile extends PickedFile { id: string; task_id: string; added_by: string | null; created_at: string }

const fail = (e: unknown) => toast.error(i18n.t(errorKey(e)))

export function useTaskPcloudFiles(taskId: string | null) {
  return useQuery({
    queryKey: ['pcloud-files', taskId], enabled: !!taskId,
    queryFn: async () => {
      const { data, error } = await supabase.from('task_pcloud_files').select('*').eq('task_id', taskId!).order('name')
      if (error) throw error
      return (data as TaskPcloudFile[]).map((f) => ({ ...f, size: Number(f.size), file_id: Number(f.file_id) }))
    },
  })
}

/** Save files on a task; ones already there are skipped. */
export async function addPcloudFiles(taskId: string, files: PickedFile[]) {
  if (!files.length) return
  const { error } = await supabase.from('task_pcloud_files')
    .upsert(files.map((f) => ({ task_id: taskId, ...f })), { onConflict: 'task_id,file_id', ignoreDuplicates: true })
  if (error) throw error
}

export function useAddPcloudFiles(taskId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (files: PickedFile[]) => addPcloudFiles(taskId, files),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pcloud-files', taskId] }),
    onError: fail,
  })
}

export function useRemovePcloudFile(taskId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('task_pcloud_files').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pcloud-files', taskId] }),
    onError: fail,
  })
}
