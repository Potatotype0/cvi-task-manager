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

  // supabase-js passes the signed-in token to Realtime by itself. Never call supabase from
  // inside onAuthStateChange: it can lock sign-in and leave the app loading forever.
  return () => { void supabase.removeChannel(channel); window.clearTimeout(timer) }
}
