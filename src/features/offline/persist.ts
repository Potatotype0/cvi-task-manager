/**
 * Read cache for weak signal: the last loaded tasks, projects and checklists are
 * saved on this device for 7 days, so they still open with no signal.
 * Cleared on sign-out (phones are shared on site).
 */
import { dehydrate, hydrate, type QueryClient } from '@tanstack/react-query'

const KEY = 'cvi-cache-v1'
export const MAX_AGE_MS = 7 * 864e5
// Only what the work screens need; never passwords or the people admin list.
const KEEP = new Set(['tasks', 'task', 'subtasks', 'projects', 'phases', 'columns', 'checklist', 'comments', 'deliverables', 'rounds', 'labels', 'profiles', 'departments', 'task-labels'])

export const keepQuery = (key: readonly unknown[]) => KEEP.has(String(key[0]))

export function restoreCache(qc: QueryClient, now = Date.now()) {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return
    const saved = JSON.parse(raw) as { at: number; state: unknown }
    if (now - saved.at > MAX_AGE_MS) { localStorage.removeItem(KEY); return }
    hydrate(qc, saved.state as Parameters<typeof hydrate>[1])
    // Shown at once, but always read again: what changed while the app was closed (a hand-in,
    // an approval) was not heard live, and a copy under a minute old would count as fresh.
    void qc.invalidateQueries({ refetchType: 'none' })
  } catch { localStorage.removeItem(KEY) }
}

export function startPersisting(qc: QueryClient) {
  let timer: number | undefined
  const save = () => {
    try {
      const state = dehydrate(qc, { shouldDehydrateQuery: (q) => q.state.status === 'success' && keepQuery(q.queryKey) })
      localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), state }))
    } catch { /* storage full: keep working without the cache */ }
  }
  const unsubscribe = qc.getQueryCache().subscribe(() => {
    window.clearTimeout(timer)
    timer = window.setTimeout(save, 2000)
  })
  return () => { unsubscribe(); window.clearTimeout(timer) }
}

export const clearCache = () => { try { localStorage.removeItem(KEY) } catch { /* ignore */ } }
