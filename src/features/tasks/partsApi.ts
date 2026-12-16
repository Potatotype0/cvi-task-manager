/**
 * A part for each doer (0043): when several people do one task, each can be given his own part
 * ("the facade drawings", "the quantities"). Stored on task_team.part.
 *
 * The parts are read on their own, never with the task list: until 0043 is run on a database the
 * column is missing, and the list must keep working (the read just returns nothing).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { errorKey, supabase } from '@/lib/supabase'
import type { Parts } from './partsLogic'

const ok = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T }
const fail = (e: unknown) => toast.error(i18n.t(errorKey(e)))

export type { Parts }

/** { person id: part } for one task. */
export function useTaskParts(taskId: string | undefined) {
  return useQuery({
    queryKey: ['task-parts', taskId], enabled: !!taskId, staleTime: 60_000,
    queryFn: async (): Promise<Parts> => {
      const { data, error } = await supabase.from('task_team').select('user_id, part').eq('task_id', taskId!).eq('role', 'doer')
      if (error) return {}
      const out: Parts = {}
      for (const r of (data ?? []) as { user_id: string; part: string | null }[]) if (r.part) out[r.user_id] = r.part
      return out
    },
  })
}

/** Set the parts of a task's doers. An empty text clears a part. */
export async function saveParts(taskId: string, parts: Parts, notify = true) {
  ok(await supabase.rpc('set_task_parts', { p_task: taskId, p_parts: parts, p_notify: notify }))
}

export function useSetParts() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ taskId, parts }: { taskId: string; parts: Parts }) => saveParts(taskId, parts),
    onError: fail,
    onSettled: (_d, _e, v) => qc.invalidateQueries({ queryKey: ['task-parts', v.taskId] }),
  })
}
