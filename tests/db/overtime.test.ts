import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0018: a doer says "I worked overtime on this today".
let db: Db
const u: Record<string, string> = {}
let task: string
const today = `(now() at time zone 'Asia/Baghdad')::date`

beforeAll(async () => {
  db = await freshDb()
  u.top = await addUser(db, 'mahmood', 'top_manager')
  u.office = await addUser(db, 'adel', 'manager', ['Office'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'laith', 'member', ['Office'])
  task = (await as<{ id: string }>(db, u.office,
    `insert into public.tasks (title, created_by, assignee_id, due_at) values ('Facade', $1, $2, now() + interval '3 days') returning id`,
    [u.office, u.m1]))[0].id
})

describe('overtime', () => {
  it('the doer logs overtime for today', async () => {
    await as(db, u.m1, `insert into public.task_overtime (task_id, hours, note) values ($1, 2.5, 'site visit')`, [task])
    const rows = await as<{ hours: string; user_id: string }>(db, u.m1, `select hours, user_id from public.task_overtime where task_id = $1`, [task])
    expect(rows).toHaveLength(1)
    expect(Number(rows[0].hours)).toBe(2.5)
    expect(rows[0].user_id).toBe(u.m1)
  })
  it('one row per day: logging again changes the hours', async () => {
    await as(db, u.m1, `insert into public.task_overtime (task_id, hours) values ($1, 3)
      on conflict (task_id, user_id, day) do update set hours = excluded.hours`, [task])
    const rows = await as<{ hours: string }>(db, u.m1, `select hours from public.task_overtime where task_id = $1`, [task])
    expect(rows.map((r) => Number(r.hours))).toEqual([3])
  })
  it('yesterday is fine, tomorrow and last month are not', async () => {
    await as(db, u.m1, `insert into public.task_overtime (task_id, hours, day) values ($1, 1, ${today} - 1)`, [task])
    await expect(as(db, u.m1, `insert into public.task_overtime (task_id, hours, day) values ($1, 1, ${today} + 1)`, [task])).rejects.toThrow(/row-level security/)
    await expect(as(db, u.m1, `insert into public.task_overtime (task_id, hours, day) values ($1, 1, ${today} - 30)`, [task])).rejects.toThrow(/row-level security/)
  })
  it('someone not doing the task cannot log on it, nor for another person', async () => {
    await expect(as(db, u.m2, `insert into public.task_overtime (task_id, hours) values ($1, 1)`, [task])).rejects.toThrow(/row-level security/)
    await expect(as(db, u.m1, `insert into public.task_overtime (task_id, user_id, hours, day) values ($1, $2, 1, ${today} - 2)`, [task, u.m2])).rejects.toThrow(/row-level security/)
  })
  it('hours must be between half an hour and 12', async () => {
    await expect(as(db, u.m1, `insert into public.task_overtime (task_id, hours, day) values ($1, 20, ${today} - 3)`, [task])).rejects.toThrow(/check/)
  })
  it('managers see it; others outside the task do not', async () => {
    expect(await as(db, u.top, `select 1 from public.task_overtime where task_id = $1`, [task])).toHaveLength(2)
    expect(await as(db, u.office, `select 1 from public.task_overtime where task_id = $1`, [task])).toHaveLength(2)
    expect(await as(db, u.m2, `select 1 from public.task_overtime where task_id = $1`, [task])).toHaveLength(0)
  })
  it('only the person who logged it can remove it', async () => {
    await as(db, u.office, `delete from public.task_overtime where task_id = $1`, [task])
    expect(await as(db, u.m1, `select 1 from public.task_overtime where task_id = $1`, [task])).toHaveLength(2)
    await as(db, u.m1, `delete from public.task_overtime where task_id = $1 and day = ${today} - 1`, [task])
    expect(await as(db, u.m1, `select 1 from public.task_overtime where task_id = $1`, [task])).toHaveLength(1)
  })
})
