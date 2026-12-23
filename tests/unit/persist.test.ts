import { QueryClient } from '@tanstack/react-query'
import { dehydrate } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { restoreCache } from '@/features/offline/persist'

const store = new Map<string, string>()
beforeEach(() => vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) }))
afterEach(() => { store.clear(); vi.unstubAllGlobals() })

it('the saved copy is shown on opening the app, and always read again', () => {
  const before = new QueryClient()
  before.setQueryData(['deliverables', 't1'], [])
  store.set('cvi-cache-v1', JSON.stringify({ at: Date.now(), state: dehydrate(before) }))
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
  restoreCache(qc)
  const q = qc.getQueryCache().find({ queryKey: ['deliverables', 't1'] })!
  expect(q.state.data).toEqual([])
  expect(q.isStaleByTime(60_000)).toBe(true)
})
