import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0019: pCloud folders, and sub-tasks seen by the people doing the parent.
let db: Db
const u: Record<string, string> = {}
let task: string
let sub: string

beforeAll(async () => {
  db = await freshDb()
  u.top = await addUser(db, 'mahmood', 'top_manager')
  u.office = await addUser(db, 'adel', 'manager', ['Office'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'laith', 'member', ['Office'])
  u.m3 = await addUser(db, 'nawar', 'member', ['Site'])
  task = (await as<{ id: string }>(db, u.office,
    `insert into public.tasks (title, created_by, assignee_id, due_at, folder_path)
     values ('Facade', $1, $2, now() + interval '3 days', 'P:\\Meow City\\03 Design') returning id`, [u.office, u.m1]))[0].id
  await as(db, u.office, `select public.set_task_team($1, $2::uuid[], '{}')`, [task, [u.m1, u.m2]])
  // The manager adds a sub-task and names nobody on it.
  sub = (await as<{ id: string }>(db, u.office,
    `insert into public.tasks (title, parent_id, created_by) values ('Elevation A', $1, $2) returning id`, [task, u.office]))[0].id
})

describe('folders', () => {
  it('the task and a project keep a folder path', async () => {
    const p = await as<{ folder_path: string }>(db, u.office,
      `insert into public.projects (name, created_by, lead_id, folder_path) values ('Meow City', $1, $1, 'P:\\Meow City') returning folder_path`, [u.office])
    expect(p[0].folder_path).toBe('P:\\Meow City')
    const t = await as<{ folder_path: string }>(db, u.m1, `select folder_path from public.tasks where id = $1`, [task])
    expect(t[0].folder_path).toBe('P:\\Meow City\\03 Design')
  })
  it('only a manager changes the task folder', async () => {
    await expect(as(db, u.m1, `update public.tasks set folder_path = 'X' where id = $1`, [task])).rejects.toThrow(/task owner or a manager/)
    await as(db, u.office, `update public.tasks set folder_path = 'P:\\Meow City\\04 Final' where id = $1`, [task])
  })
  it('a path longer than 500 characters is refused', async () => {
    await expect(as(db, u.office, `update public.tasks set folder_path = repeat('a', 501) where id = $1`, [task])).rejects.toThrow(/check/)
  })
})

describe('sub-tasks', () => {
  it('both doers see a sub-task nobody was named on', async () => {
    expect(await as(db, u.m1, `select 1 from public.tasks where id = $1`, [sub])).toHaveLength(1)
    expect(await as(db, u.m2, `select 1 from public.tasks where id = $1`, [sub])).toHaveLength(1)
  })
  it('someone not on the parent still sees nothing', async () => {
    expect(await as(db, u.m3, `select 1 from public.tasks where id = $1`, [sub])).toHaveLength(0)
  })
  it('a doer adds their own sub-task and the other doer sees it', async () => {
    const id = (await as<{ id: string }>(db, u.m1,
      `insert into public.tasks (title, parent_id, created_by, assignee_id) values ('Details', $1, $2, $2) returning id`, [task, u.m1]))[0].id
    expect(await as(db, u.m2, `select 1 from public.tasks where id = $1`, [id])).toHaveLength(1)
  })
})

describe('folder id (0020)', () => {
  it('a manager saves the pCloud folder id, a doer cannot change it', async () => {
    await as(db, u.office, `update public.tasks set folder_id = 123456 where id = $1`, [task])
    const t = await as<{ folder_id: string }>(db, u.m1, `select folder_id from public.tasks where id = $1`, [task])
    expect(Number(t[0].folder_id)).toBe(123456)
    await expect(as(db, u.m1, `update public.tasks set folder_id = 9 where id = $1`, [task])).rejects.toThrow(/task owner or a manager/)
  })
})
