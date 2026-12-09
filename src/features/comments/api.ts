import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { runOrQueue } from '@/features/offline/sync'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { errorKey, supabase } from '@/lib/supabase'
import type { Comment, FileRef, Profile } from '@/lib/types'
import { uploadFile } from '@/features/tasks/api'
import { prepareUpload } from '@/features/tasks/shrink'

const ok = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T }

export function useComments(taskId: string | null) {
  return useQuery({
    queryKey: ['comments', taskId], enabled: !!taskId,
    queryFn: async () =>
      ok(await supabase.from('comments').select('*, comment_reactions(user_id, emoji), attachments(id, name, path, mime, size_bytes)')
        .eq('task_id', taskId!).order('created_at')) as Comment[],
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

/** Send a chat message: text, the message it answers, @mentions, #file tags and pictures. */
export function useSendMessage(taskId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (m: { body: string; replyTo?: string | null; mentions: string[]; refs: FileRef[]; images: File[] }) => {
      // Plain text with nothing else can wait in the outbox when offline.
      if (!navigator.onLine && !m.replyTo && !m.mentions.length && !m.refs.length && !m.images.length) {
        await runOrQueue({ id: crypto.randomUUID(), kind: 'comment', taskId, payload: { body: m.body } }, async () => {})
        return
      }
      const { data: u } = await supabase.auth.getUser()
      const images: string[] = []
      for (const original of m.images) {
        const file = await prepareUpload(original)
        const path = await uploadFile(taskId, file)
        const row = ok(await supabase.from('attachments').insert({
          task_id: taskId, path, name: file.name, mime: file.type || null, size_bytes: file.size, uploaded_by: u.user?.id,
        }).select('id').single()) as { id: string } | null
        if (row?.id) images.push(row.id)
      }
      ok(await supabase.rpc('send_message', {
        p_task: taskId, p_body: m.body, p_reply_to: m.replyTo ?? null, p_mentions: m.mentions, p_file_refs: m.refs, p_images: images,
      }))
    },
    onError: (e) => toast.error(i18n.t(errorKey(e))),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['comments', taskId] })
      qc.invalidateQueries({ queryKey: ['attachments', taskId] })
    },
  })
}

/** Take back one of my messages: it stays in place as "message deleted". */
export function useDeleteMessage(taskId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      ok(await supabase.from('comments').update({ deleted_at: new Date().toISOString(), body: '', file_refs: [] }).eq('id', id))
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
