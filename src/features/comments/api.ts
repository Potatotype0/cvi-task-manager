import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { runOrQueue } from '@/features/offline/sync'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { errorKey, supabase } from '@/lib/supabase'
import type { Comment, Profile } from '@/lib/types'

const ok = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T }

export function useComments(taskId: string | null) {
  return useQuery({
    queryKey: ['comments', taskId], enabled: !!taskId,
    queryFn: async () =>
      ok(await supabase.from('comments').select('*, comment_reactions(user_id, emoji)').eq('task_id', taskId!).order('created_at')) as Comment[],
  })
}

/** @usernames in the text that belong to real people. */
export function findMentions(body: string, byUsername: Map<string, Profile>) {
  const ids = new Set<string>()
  for (const m of body.matchAll(/@([a-z0-9._-]+)/gi)) {
    const p = byUsername.get(m[1].toLowerCase())
    if (p) ids.add(p.id)
  }
  return [...ids]
}

export function useAddComment(taskId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ body, parentId, mentions }: { body: string; parentId?: string | null; mentions: string[] }) => {
      if (!navigator.onLine && !parentId && !mentions.length) {
        await runOrQueue({ id: crypto.randomUUID(), kind: 'comment', taskId, payload: { body } }, async () => {})
        return
      }
      const { data: u } = await supabase.auth.getUser()
      const c = ok(await supabase.from('comments')
        .insert({ task_id: taskId, body, parent_id: parentId ?? null, author_id: u.user?.id })
        .select('id').single()) as { id: string }
      if (mentions.length) {
        ok(await supabase.from('comment_mentions').insert(mentions.map((user_id) => ({ comment_id: c.id, user_id, task_id: taskId }))))
      }
    },
    onError: (e) => toast.error(i18n.t(errorKey(e))),
    onSettled: () => qc.invalidateQueries({ queryKey: ['comments', taskId] }),
  })
}

export function useToggleReaction(taskId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ commentId, emoji, mine }: { commentId: string; emoji: string; mine: boolean }) => {
      if (mine) {
        const { data: u } = await supabase.auth.getUser()
        ok(await supabase.from('comment_reactions').delete().match({ comment_id: commentId, emoji, user_id: u.user?.id }))
      } else {
        ok(await supabase.from('comment_reactions').insert({ comment_id: commentId, emoji }))
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['comments', taskId] }),
  })
}
