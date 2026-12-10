/**
 * Live updates: when anyone changes a task, tag, project or request, every open
 * screen refreshes within a second. Changes come through Supabase Realtime
 * (row-level security still applies); a 30-second re-check (main.tsx) covers
 * anything Realtime misses, such as a lost connection.
 */
import type { QueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { LIVE_TABLES, queriesFor } from './liveMap'

interface LiveNote { kind: string; task_id: string | null; detail: string | null }

/** "Sara mentioned you in: Facade" with a button that opens the task's chat. */
export function showNote(n: LiveNote) {
  if (n.kind !== 'mentioned') return
  const [who = '', title = ''] = (n.detail ?? '').split('|')
  toast(i18n.t('chat.mentionedYou', { name: who, task: title }), {
    duration: 10_000,
    action: n.task_id ? {
      label: i18n.t('chat.open'),
      onClick: () => {
        const [path] = location.hash.replace(/^#/, '').split('?')
        location.hash = `${path || '/'}?task=${n.task_id}`
      },
    } : undefined,
  })
}

export function startLive(qc: QueryClient) {
  const pending = new Set<string>()
  let timer: number | undefined
  // Many rows often change at once (closing a project): refresh once, shortly after.
  const flush = () => {
    for (const key of pending) qc.invalidateQueries({ queryKey: [key] })
    pending.clear()
  }
  const changed = (table: string) => {
    queriesFor(table).forEach((k) => pending.add(k))
    window.clearTimeout(timer)
    timer = window.setTimeout(flush, 300)
  }

  let channel = supabase.channel('cvi-live')
  for (const table of LIVE_TABLES) {
    channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => changed(table))
  }
  // My own notifications (row-level security sends only mine): a mention pops up in the open app too.
  channel = channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' },
    (p) => showNote(p.new as LiveNote))
  channel.subscribe()

  // supabase-js passes the signed-in token to Realtime by itself. Never call supabase from
  // inside onAuthStateChange: it can lock sign-in and leave the app loading forever.
  return () => { void supabase.removeChannel(channel); window.clearTimeout(timer) }
}
