import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

let db: Db
const u: Record<string, string> = {}

const newTask = async () => {
  const [{ id }] = await as<{ id: string }>(db, u.boss,
    `insert into public.tasks (title, created_by, given_by, assignee_id, reviewer_id, approval_required, due_at)
     values ('Facade', $1, $1, $2, $1, true, now() + interval '3 days') returning id`, [u.boss, u.a])
  await as(db, u.boss, `select public.set_task_team($1, $2::uuid[], $3::uuid[])`, [id, [u.a, u.b], [u.boss]])
  return id
}
const status = async (id: string) => (await as<{ status: string }>(db, null, `select status from public.tasks where id = $1`, [id]))[0].status
const handIn = (who: string, task: string) => as(db, who, `select public.hand_in($1, null, '[{"id": 5, "path": "P:\\\\a.pdf", "name": "a.pdf"}]'::jsonb)`, [task])
// The same change the app sends.
const pull = (who: string, task: string) => as(db, who, `update public.tasks set status = 'in_progress' where id = $1 and status = 'in_review' returning id`, [task])

beforeAll(async () => {
  db = await freshDb()
  u.boss = await addUser(db, 'boss', 'manager')
  u.a = await addUser(db, 'aws', 'member')
  u.b = await addUser(db, 'yasser', 'member')
  u.other = await addUser(db, 'other', 'member')
})

describe('taking a hand-in back', () => {
  it('the doer takes it back, keeps what he attached, and can send it again', async () => {
    const task = await newTask()
    await handIn(u.a, task)
    expect(await pull(u.a, task)).toHaveLength(1)
    expect(await status(task)).toBe('in_progress')
    expect(await as(db, u.a, `select id from public.task_deliverables where task_id = $1`, [task])).toHaveLength(1)
    await handIn(u.a, task)
    expect(await status(task)).toBe('in_review')
  })
  it('never undoes an approval that came first', async () => {
    const task = await newTask()
    await handIn(u.a, task)
    await as(db, u.boss, `select public.review_task($1, 'approved', null)`, [task])
    expect(await pull(u.a, task)).toHaveLength(0)
    expect(await status(task)).toBe('done')
  })
  it('is not for someone who is not on the task', async () => {
    const task = await newTask()
    await handIn(u.a, task)
    await pull(u.other, task).catch(() => {})
    expect(await status(task)).toBe('in_review')
  })
})

describe('several files on one step (0049)', () => {
  const more = JSON.stringify([{ path: 'P:\\b.pdf', pcloud_id: 2, pcloud_is_folder: false }, { path: 'P:\\c.pdf', pcloud_id: 3, pcloud_is_folder: false }])
  const step = async (task: string, member: string | null) => (await as<{ id: string; more_places: unknown[] }>(db, u.boss,
    `insert into public.checklist_items (task_id, text, member_id) values ($1, 's', $2) returning id, more_places`, [task, member]))[0]
  const set = (who: string, id: string, v = more) => as<{ more_places: unknown[] }>(db, who,
    `update public.checklist_items set path = 'P:\\a.pdf', pcloud_id = 1, more_places = $2::jsonb where id = $1 returning more_places`, [id, v])

  it('starts empty; the owner of the step sets them, a colleague cannot', async () => {
    const task = await newTask()
    const s = await step(task, u.a)
    expect(s.more_places).toEqual([])
    expect(await set(u.b, s.id)).toHaveLength(0)
    expect((await set(u.a, s.id))[0].more_places).toHaveLength(2)
  })
  it('refuses anything that is not a list', async () => {
    const s = await step(await newTask(), null)
    await expect(set(u.a, s.id, '{"x": 1}')).rejects.toThrow(/checklist_more_places_list/)
  })
})
