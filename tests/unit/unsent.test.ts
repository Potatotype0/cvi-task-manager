import { beforeEach, describe, expect, it, vi } from 'vitest'
import { drop, hold, list, moveToDrafts, put, recover, unsentNotes, type Unsent } from '@/features/drafts/unsent'

const work = (title: string, more = {}): Unsent => ({ rows: [{ id: `id-${title}`, title, project_id: 'p1', company_id: null, ...more }], files: false })

beforeEach(() => {
  const m = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    get length() { return m.size }, key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k),
  })
  vi.stubGlobal('navigator', {}) // no Web Locks: the in-memory guard alone
})

describe('a task that was written but not given', () => {
  it('stays on the device while it is written, each person apart', () => {
    put('ali', 'f1', work('Plan'))
    put('ali', 'f1', work('Plan of the lobby'))
    put('sara', 'f2', work('Hers'))
    expect(list('ali').map((x) => x.work.rows[0].title)).toEqual(['Plan of the lobby'])
    drop('ali', 'f1')
    expect(list('ali')).toEqual([])
    expect(list('sara')).toHaveLength(1)
  })
  it('moves to the drafts and leaves the device', async () => {
    const save = vi.fn(async () => {})
    put('ali', 'f1', work('Plan'))
    expect(await moveToDrafts('ali', 'f1', work('Plan'), save)).toBe(true)
    expect(save).toHaveBeenCalledWith([expect.objectContaining({ id: 'id-Plan', title: 'Plan', project_id: 'p1' })], false)
    expect(list('ali')).toEqual([])
  })
  it('with no signal it stays on the device and moves the next time', async () => {
    const off = vi.fn(async () => { throw new TypeError('Failed to fetch') })
    expect(await moveToDrafts('ali', 'f1', work('Plan'), off)).toBe(false)
    expect(list('ali')).toHaveLength(1)
    const save = vi.fn(async () => {})
    expect(await recover('ali', save)).toEqual({ moved: 1, files: false })
    expect(list('ali')).toEqual([])
    expect(await recover('ali', save)).toEqual({ moved: 0, files: false })
  })
  it('a project deleted meanwhile does not lose the task', async () => {
    const save = vi.fn(async (rows: { project_id?: string | null }[]) => { if (rows[0].project_id) throw { code: '23503' } })
    expect(await moveToDrafts('ali', 'f1', work('Plan'), save)).toBe(true)
    expect(save).toHaveBeenLastCalledWith([expect.objectContaining({ title: 'Plan', project_id: null, company_id: null })], false)
  })
  it('a form still open is left alone', async () => {
    const save = vi.fn(async () => {})
    put('ali', 'f1', work('Still writing'))
    const release = hold('f1')
    expect((await recover('ali', save)).moved).toBe(0)
    release()
    expect((await recover('ali', save)).moved).toBe(1)
  })
  it('a draft that was opened is changed, not added again, also after a closed page', async () => {
    const save = vi.fn(async () => {})
    put('ali', 'f1', { ...work('Plan'), edit: true })
    await recover('ali', save)
    expect(save).toHaveBeenCalledWith([expect.objectContaining({ id: 'id-Plan' })], true)
  })
  it('two saves at once send it once', async () => {
    const save = vi.fn(() => new Promise<void>((r) => setTimeout(r, 5)))
    put('ali', 'f1', work('Plan'))
    await Promise.all([moveToDrafts('ali', 'f1', work('Plan'), save), recover('ali', save)])
    expect(save).toHaveBeenCalledTimes(1)
  })
  it('broken or foreign entries are skipped, and a full or closed storage does not throw', async () => {
    localStorage.setItem('cvi-unsent:ali:x', '{oops')
    localStorage.setItem('cvi-tasks-v3', 'session')
    expect(list('ali')).toEqual([])
    vi.stubGlobal('localStorage', { get length(): number { throw new Error('closed') }, setItem() { throw new Error('full') }, removeItem() { throw new Error('closed') } })
    expect(() => put('ali', 'f', work('x'))).not.toThrow()
    expect(list('ali')).toEqual([])
  })
})

describe('what a draft has no place for goes to its note', () => {
  const names = { subject: 'Subject', steps: 'Checklist' }
  it('keeps the subject and each step once', () => {
    expect(unsentNotes(names, ' Facade ', ['Doors', 'Windows', 'Doors', ' '])).toBe('Subject: Facade · Checklist: Doors، Windows')
    expect(unsentNotes(names, '', [])).toBeNull()
  })
})
