/**
 * The red number on a task: how many chat messages (and mentions) I have not read there yet.
 * Over 9 it shows "9+". Opening the task reads them (0042).
 */
import { useQuery, type QueryClient } from '@tanstack/react-query'
import { useMe } from '@/features/auth/AuthProvider'
import { cn } from '@/lib/cn'
import { supabase } from '@/lib/supabase'

const KEY = 'unread-chat'

/** Unread count per task id, for the signed-in person. */
export function useUnreadChat() {
  const me = useMe()
  return useQuery({
    queryKey: [KEY, me.id], staleTime: 30_000, refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('unread_chat')
      if (error) throw error
      return new Map(((data ?? []) as { task_id: string; n: number }[]).map((r) => [r.task_id, r.n]))
    },
  })
}

/** Read this task's chat notifications: the red number goes away. */
export async function markChatRead(qc: QueryClient, taskId: string) {
  const { error } = await supabase.rpc('mark_chat_read', { p_task: taskId })
  if (!error) qc.invalidateQueries({ queryKey: [KEY] })
  qc.invalidateQueries({ queryKey: ['mentions'] })
}

export const refreshUnreadChat = (qc: QueryClient) => qc.invalidateQueries({ queryKey: [KEY] })

/** "3", or "9+" past nine. */
export const unreadLabel = (n: number) => (n > 9 ? '9+' : String(n))

export function UnreadBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null
  return (
    <span dir="ltr" aria-label={`${count}`}
      className={cn('inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#DC2626] px-1.5 font-num text-[11px] font-bold leading-none text-white shadow-sm', className)}>
      {unreadLabel(count)}
    </span>
  )
}

/** The badge for one task, read from the shared count. */
export function TaskUnread({ taskId, className }: { taskId: string; className?: string }) {
  const { data } = useUnreadChat()
  return <UnreadBadge count={data?.get(taskId) ?? 0} className={className} />
}
