/**
 * How full the Supabase file storage is (free plan: 1 GB in all).
 * New uploads stop with a clear message just before the plan's limit, so files never fail
 * half way; managers see a warning from 80 %.
 */
import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

export const WARN_AT = 0.8
export const STOP_AT = 0.97
export const DANGER_AT = 0.95

/** ok below 80 %, warn from 80 %, full from 95 % (uploads stop at 97 %). */
export function storageLevel(used: number, limit: number): 'ok' | 'warn' | 'full' {
  const share = limit > 0 ? used / limit : 0
  return share >= DANGER_AT ? 'full' : share >= WARN_AT ? 'warn' : 'ok'
}

export interface Usage { used: number; limit: number }

let cache: (Usage & { at: number }) | null = null

async function fetchUsage(): Promise<Usage> {
  const { data, error } = await supabase.rpc('storage_usage')
  if (error) throw error
  const row = (Array.isArray(data) ? data[0] : data) as { used_bytes: number; limit_bytes: number } | null
  return { used: Number(row?.used_bytes ?? 0), limit: Number(row?.limit_bytes ?? 1024 ** 3) }
}

/** Throws STORAGE_FULL when these bytes would take the storage past the stop line. */
export async function assertRoom(bytes: number) {
  if (!cache || Date.now() - cache.at > 60_000) {
    try { cache = { ...(await fetchUsage()), at: Date.now() } } catch { return } // unknown: let the upload try
  }
  if (cache.used + bytes > cache.limit * STOP_AT) throw new Error('STORAGE_FULL')
  cache.used += bytes
}

export function useStorageUsage(enabled = true) {
  return useQuery({ queryKey: ['storage-usage'], enabled, staleTime: 5 * 60_000, queryFn: fetchUsage })
}

export const mb = (n: number) => `${(n / 1024 / 1024).toFixed(0)} MB`
