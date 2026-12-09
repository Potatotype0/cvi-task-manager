import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0022: the manager answers "more time" with their own date.
let db: Db
const u: Record<string, string> = {}
let task: string
const ask = async (days: number) => (await as<{ id: string }>(db, u.m1,
  `select public.request_extension($1, now() + ($2 || ' days')::interval, 'need more') as id`, [task, String(days)]))[0].id

beforeAll(async () => {
  db = await freshDb()
  u.office = await addUser(db, 'adel', 'manager', ['Office'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  task = (await as<{ id: string }>(db, u.office,
    `insert into public.tasks (title, created_by, assignee_id, due_at) values ('Facade', $1, $2, now() + interval '2 days') returning id`,
    [u.office, u.m1]))[0].id
})

describe('set a different deadline', () => {
  it('the manager sets their own date: the deadline moves and the request is closed', async () => {
    const id = await ask(10)
    await as(db, u.office, `select public.set_extension_date($1, now() + interval '4 days')`, [id])
    const [r] = await as<{ status: string; set_due_at: string | null }>(db, u.office, `select status, set_due_at from public.extension_requests where id = $1`, [id])
    expect(r.status).toBe('changed')
    expect(r.set_due_at).not.toBeNull()
    const [t] = await as<{ days: number }>(db, u.office, `select round(extract(epoch from due_at - now()) / 86400) as days from public.tasks where id = $1`, [task])
    expect(Number(t.days)).toBe(4)
  })
  it('the person who asked cannot set it', async () => {
    const id = await ask(9)
    await expect(as(db, u.m1, `select public.set_extension_date($1, now() + interval '9 days')`, [id])).rejects.toThrow(/only the person/)
  })
  it('a date in the past is refused', async () => {
    const [{ id }] = await as<{ id: string }>(db, u.office, `select id from public.extension_requests where status = 'pending' limit 1`)
    await expect(as(db, u.office, `select public.set_extension_date($1, now() - interval '1 day')`, [id])).rejects.toThrow(/future/)
  })
  it('a closed request cannot be changed again', async () => {
    const [{ id }] = await as<{ id: string }>(db, u.office, `select id from public.extension_requests where status = 'changed' limit 1`)
    await expect(as(db, u.office, `select public.set_extension_date($1, now() + interval '3 days')`, [id])).rejects.toThrow(/not found/)
  })
})
