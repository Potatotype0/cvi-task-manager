/**
 * Weak-signal mode: changes made with no signal wait here, in order, and are
 * sent when the phone is back online. Storage is IndexedDB in the app (photos
 * are Blobs), in memory in tests.
 */
export interface OutboxAction {
  id: string
  kind: 'status' | 'checklist' | 'comment' | 'photo'
  taskId: string
  payload: unknown
  createdAt: string
}

/** ok = sent · gone = the task or item no longer exists, drop it · retry = try again later. */
export type SendResult = 'ok' | 'gone' | 'retry'

export interface OutboxStore {
  all(): Promise<OutboxAction[]>
  put(a: OutboxAction): Promise<void>
  remove(id: string): Promise<void>
}

export function memoryStore(): OutboxStore {
  const rows = new Map<string, OutboxAction>()
  return {
    all: async () => [...rows.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    put: async (a) => { rows.set(a.id, a) },
    remove: async (id) => { rows.delete(id) },
  }
}

export function indexedDbStore(name = 'cvi-outbox'): OutboxStore {
  const open = () => new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open(name, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('actions', { keyPath: 'id' })
    req.onsuccess = () => ok(req.result)
    req.onerror = () => fail(req.error)
  })
  const run = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
    const db = await open()
    return new Promise<T>((ok, fail) => {
      const req = fn(db.transaction('actions', mode).objectStore('actions'))
      req.onsuccess = () => ok(req.result)
      req.onerror = () => fail(req.error)
    })
  }
  return {
    all: async () => ((await run('readonly', (s) => s.getAll())) as OutboxAction[]).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    put: async (a) => { await run('readwrite', (s) => s.put(a)) },
    remove: async (id) => { await run('readwrite', (s) => s.delete(id)) },
  }
}

let seq = 0

export function createOutbox(store: OutboxStore) {
  let running: Promise<{ sent: number; dropped: number; left: number }> | null = null
  return {
    enqueue: async (a: Omit<OutboxAction, 'createdAt'>) => {
      // createdAt keeps the order even when two changes land in the same millisecond.
      await store.put({ ...a, createdAt: `${new Date().toISOString()}#${String(seq++).padStart(6, '0')}` })
    },
    size: async () => (await store.all()).length,
    /** Send everything in order; stop at the first one that must wait. One flush at a time. */
    flush: (send: (a: OutboxAction) => Promise<SendResult>) => {
      running ??= (async () => {
        let sent = 0
        let dropped = 0
        const queue = await store.all()
        for (const a of queue) {
          let r: SendResult
          try { r = await send(a) } catch { r = 'retry' }
          if (r === 'retry') break
          await store.remove(a.id)
          if (r === 'ok') sent++
          else dropped++
        }
        return { sent, dropped, left: (await store.all()).length }
      })().finally(() => { running = null })
      return running
    },
  }
}

/** Network trouble waits for signal; anything else (refused, removed, closed) will never succeed. */
export function classifyError(e: unknown): SendResult {
  const msg = (e as { message?: string })?.message ?? String(e)
  return /Failed to fetch|NetworkError|Load failed|network|timeout/i.test(msg) ? 'retry' : 'gone'
}

export const isNetworkError = (e: unknown) => classifyError(e) === 'retry'
