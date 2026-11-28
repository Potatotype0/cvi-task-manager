/** Sends what the outbox holds when signal returns, and decides when a change must wait. */
import type { QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { FILES_BUCKET, supabase } from '@/lib/supabase'
import { classifyError, createOutbox, indexedDbStore, isNetworkError, memoryStore, type OutboxAction, type SendResult } from './outbox'

export const outbox = createOutbox(typeof indexedDB === 'undefined' ? memoryStore() : indexedDbStore())

const listeners = new Set<() => void>()
export const onOutboxChange = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
const changed = () => listeners.forEach((fn) => fn())

export interface PhotoPayload { blob: Blob; name: string; type: string; deliverable: boolean }

const failed = (r: { error: unknown } | null | undefined): SendResult | null => (r?.error ? classifyError(r.error) : null)

async function send(a: OutboxAction): Promise<SendResult> {
  const { data: u } = await supabase.auth.getUser()
  if (a.kind === 'status') {
    const r = await supabase.from('tasks').update({ status: (a.payload as { status: string }).status }).eq('id', a.taskId).select('id')
    return failed(r) ?? (r.data?.length ? 'ok' : 'gone')
  }
  if (a.kind === 'checklist') {
    const { id, done } = a.payload as { id: string; done: boolean }
    const r = await supabase.from('checklist_items').update({ done }).eq('id', id).select('id')
    return failed(r) ?? (r.data?.length ? 'ok' : 'gone')
  }
  if (a.kind === 'comment') {
    const r = await supabase.from('comments').insert({ task_id: a.taskId, body: (a.payload as { body: string }).body, author_id: u.user?.id })
    return failed(r) ?? 'ok'
  }
  const p = a.payload as PhotoPayload
  // One fixed path per queued photo: on a retry the file is already there, so it is not uploaded twice.
  const path = `${a.taskId}/${a.id}-${p.name}`
  const up = await supabase.storage.from(FILES_BUCKET).upload(path, p.blob, { contentType: p.type })
  if (up.error && !/exists|duplicate/i.test(up.error.message)) return classifyError(up.error)
  // Reuse the attachment row if an earlier try got this far.
  const found = await supabase.from('attachments').select('id').eq('path', path).maybeSingle()
  const att = found.data ? found : await supabase.from('attachments').insert({ task_id: a.taskId, path, name: p.name, mime: p.type, size_bytes: p.blob.size, uploaded_by: u.user?.id }).select('id').single()
  if (att.error || !att.data) return classifyError(att.error)
  if (p.deliverable) {
    const d = await supabase.from('task_deliverables').insert({ task_id: a.taskId, kind: 'file', attachment_id: (att.data as { id: string }).id, created_by: u.user?.id })
    if (d.error) return classifyError(d.error)
  }
  return 'ok'
}

/**
 * Run a change now, or keep it for later when there is no signal.
 * Returns 'queued' when it was kept; real refusals still throw.
 */
export async function runOrQueue(action: Omit<OutboxAction, 'createdAt'>, run: () => Promise<void>): Promise<'done' | 'queued'> {
  const queue = async () => {
    await outbox.enqueue(action)
    changed()
    toast(i18n.t('offline.saved'))
    return 'queued' as const
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) return queue()
  try {
    await run()
    return 'done'
  } catch (e) {
    if (isNetworkError(e)) return queue()
    throw e
  }
}

export async function flushOutbox(qc: QueryClient) {
  const r = await outbox.flush(send)
  if (r.sent || r.dropped) {
    changed()
    qc.invalidateQueries()
    if (r.dropped) toast.error(i18n.t('offline.dropped', { count: r.dropped }))
    else toast.success(i18n.t('offline.synced', { count: r.sent }))
  }
  return r
}

/** Send on start, whenever signal returns, and every minute as a backstop. */
export function startSync(qc: QueryClient) {
  const go = () => { if (navigator.onLine) void flushOutbox(qc) }
  window.addEventListener('online', go)
  const timer = window.setInterval(go, 60_000)
  go()
  return () => { window.removeEventListener('online', go); window.clearInterval(timer) }
}
