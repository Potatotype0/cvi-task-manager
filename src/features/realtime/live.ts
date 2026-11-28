/**
 * Live updates: when anyone changes a task, tag, project or request, every open
 * screen refreshes within a second. Changes come through Supabase Realtime
 * (row-level security still applies); a 30-second re-check (main.tsx) covers
 * anything Realtime misses, such as a lost connection.
 */
import type { QueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { LIVE_TABLES, queriesFor } from './liveMap'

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
  channel.subscribe()

  // Signing in or out changes what this person may receive: reconnect with the new identity.
  const { data: auth } = supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'TOKEN_REFRESHED') {
      void supabase.realtime.setAuth()
    }
  })
  return () => { void supabase.removeChannel(channel); auth.subscription.unsubscribe(); window.clearTimeout(timer) }
}
