import { describe, expect, it } from 'vitest'
import { createOutbox, memoryStore, type OutboxAction } from '@/features/offline/outbox'

const action = (id: string, kind: OutboxAction['kind'] = 'status'): Omit<OutboxAction, 'createdAt'> =>
  ({ id, kind, taskId: 't1', payload: { n: id } })

describe('weak-signal outbox', () => {
  it('flush sends in order', async () => {
    const box = createOutbox(memoryStore())
    await box.enqueue(action('a'))
    await box.enqueue(action('b', 'checklist'))
    await box.enqueue(action('c', 'comment'))
    const seen: string[] = []
    const r = await box.flush(async (a) => { seen.push(a.id); return 'ok' })
    expect(seen).toEqual(['a', 'b', 'c'])
    expect(r).toEqual({ sent: 3, dropped: 0, left: 0 })
    expect(await box.size()).toBe(0)
  })
  it('gone action is dropped and reported once', async () => {
    const box = createOutbox(memoryStore())
    await box.enqueue(action('a'))
    await box.enqueue(action('b'))
    const r = await box.flush(async (a) => (a.id === 'a' ? 'gone' : 'ok'))
    expect(r).toEqual({ sent: 1, dropped: 1, left: 0 })
    const again = await box.flush(async () => 'ok')
    expect(again).toEqual({ sent: 0, dropped: 0, left: 0 })
  })
  it('retry keeps it queued and stops, so order is kept', async () => {
    const box = createOutbox(memoryStore())
    await box.enqueue(action('a'))
    await box.enqueue(action('b'))
    const seen: string[] = []
    const r = await box.flush(async (a) => { seen.push(a.id); return 'retry' })
    expect(seen).toEqual(['a'])
    expect(r).toEqual({ sent: 0, dropped: 0, left: 2 })
    expect(await box.size()).toBe(2)
  })
  it('a send that throws counts as retry', async () => {
    const box = createOutbox(memoryStore())
    await box.enqueue(action('a'))
    const r = await box.flush(async () => { throw new Error('Failed to fetch') })
    expect(r.left).toBe(1)
  })
  it('runs one flush at a time', async () => {
    const box = createOutbox(memoryStore())
    await box.enqueue(action('a'))
    let calls = 0
    const send = async () => { calls++; await new Promise((ok) => setTimeout(ok, 10)); return 'ok' as const }
    await Promise.all([box.flush(send), box.flush(send)])
    expect(calls).toBe(1)
  })
})

describe('sorting send errors', () => {
  it('waits on network trouble, drops what can never succeed', async () => {
    const { classifyError } = await import('@/features/offline/outbox')
    expect(classifyError(new TypeError('Failed to fetch'))).toBe('retry')
    expect(classifyError({ message: 'NetworkError when attempting to fetch resource.' })).toBe('retry')
    expect(classifyError({ message: 'Load failed' })).toBe('retry') // Safari
    expect(classifyError({ message: 'ROUND_CLOSED' })).toBe('gone')
    expect(classifyError({ message: 'new row violates row-level security policy' })).toBe('gone')
    expect(classifyError({ message: 'missing: link' })).toBe('gone')
  })
})

describe('read cache', () => {
  it('keeps work screens, never the passwords list', async () => {
    const { keepQuery } = await import('@/features/offline/persist')
    expect(keepQuery(['tasks', 'all'])).toBe(true)
    expect(keepQuery(['checklist', 'x'])).toBe(true)
    expect(keepQuery(['account_passwords'])).toBe(false)
    expect(keepQuery(['summary', 'all'])).toBe(false)
  })
})
