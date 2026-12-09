import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0025: hand in through pCloud (a folder and / or files) with a note.
let db: Db
const u: Record<string, string> = {}

const newTask = async (opts: { needs?: string[]; approval?: boolean } = {}) => (await as<{ id: string }>(db, u.office,
  `insert into public.tasks (title, created_by, assignee_id, due_at, required_deliverables, approval_required)
   values ('Facade', $1, $2, now() + interval '3 days', $3, $4) returning id`,
  [u.office, u.m1, opts.needs ?? [], opts.approval ?? true]))[0].id
const items = JSON.stringify([
  { id: 22, folder: true, path: 'P:\\Meow City\\03 Design', name: '03 Design' },
  { id: 9, folder: false, path: 'P:\\Meow City\\05 Structure\\Columns.rvt', name: 'Columns.rvt', ext: 'RVT', size: 61000000 },
])

beforeAll(async () => {
  db = await freshDb()
  u.office = await addUser(db, 'adel', 'manager', ['Office'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'hiba', 'member', ['Office'])
})

describe('hand in through pCloud', () => {
  it('saves the places and the note, and sends the task for review', async () => {
    const task = await newTask({ needs: ['file'] })
    const [{ s }] = await as<{ s: string }>(db, u.m1, `select public.hand_in($1, 'Sections updated, see 03 Design', $2::jsonb) as s`, [task, items])
    expect(s).toBe('in_review')
    const rows = await as<{ kind: string; pcloud_id: string; pcloud_is_folder: boolean; ext: string | null }>(db, u.office,
      `select kind, pcloud_id, pcloud_is_folder, ext from public.task_deliverables where task_id = $1 order by pcloud_id`, [task])
    expect(rows.map((r) => [Number(r.pcloud_id), r.pcloud_is_folder, r.ext])).toEqual([[9, false, 'rvt'], [22, true, null]])
    expect(rows.every((r) => r.kind === 'file')).toBe(true)
    const [t] = await as<{ status: string; handin_note: string; handed_in_at: string | null }>(db, u.office,
      `select status, handin_note, handed_in_at from public.tasks where id = $1`, [task])
    expect(t).toMatchObject({ status: 'in_review', handin_note: 'Sections updated, see 03 Design' })
    expect(t.handed_in_at).not.toBeNull()
    const [c] = await as<{ n: number }>(db, u.office, `select count(*)::int as n from public.comments where task_id = $1`, [task])
    expect(c.n).toBe(1)
  })

  it('finishes the task when no review is needed', async () => {
    const task = await newTask({ approval: false })
    const [{ s }] = await as<{ s: string }>(db, u.m1, `select public.hand_in($1, null, '[]'::jsonb) as s`, [task])
    expect(s).toBe('done')
  })

  it('still refuses when a required file is missing', async () => {
    const task = await newTask({ needs: ['file'] })
    await expect(as(db, u.m1, `select public.hand_in($1, 'done', '[]'::jsonb)`, [task])).rejects.toThrow(/missing: file/)
  })

  it('keeps a place once when handed in again after a send-back', async () => {
    const task = await newTask()
    await as(db, u.m1, `select public.hand_in($1, null, $2::jsonb)`, [task, items])
    await as(db, u.office, `select public.review_task($1, 'changes_requested', 'Fix the stair')`, [task])
    await as(db, u.m1, `select public.hand_in($1, 'Fixed', $2::jsonb)`, [task, items])
    const [r] = await as<{ n: number }>(db, u.office, `select count(*)::int as n from public.task_deliverables where task_id = $1`, [task])
    expect(r.n).toBe(2)
  })

  it('only the doer (or a manager) can hand in, and only once until it comes back', async () => {
    const task = await newTask()
    await expect(as(db, u.m2, `select public.hand_in($1, null, '[]'::jsonb)`, [task])).rejects.toThrow(/only the assignee/)
    await as(db, u.m1, `select public.hand_in($1, null, '[]'::jsonb)`, [task])
    await expect(as(db, u.m1, `select public.hand_in($1, null, '[]'::jsonb)`, [task])).rejects.toThrow(/ALREADY_HANDED_IN/)
  })
})
