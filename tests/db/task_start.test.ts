import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// Calendar: Tue 1 Dec 2026 … Thu 3, Fri 4 (day off), Sat 5. Baghdad = UTC+3.
let db: Db
const u: Record<string, string> = {}

const give = async (to: string, startAt: string | null, dueAt: string, createdAt = '2026-11-30T09:00:00Z') =>
  (await as<{ id: string }>(db, u.mgr,
    `insert into public.tasks (title, created_by, assignee_id, start_at, due_at, created_at) values ('Sheet', $1, $2, $3, $4, $5) returning id`,
    [u.mgr, u[to], startAt, dueAt, createdAt]))[0].id
const queue = (at: string) => as(db, null, `select public.queue_start_reminders($1::timestamptz) as n`, [at])
const sent = (task: string) => as(db, null, `select user_id from public.notifications where task_id = $1 and kind = 'start_today'`, [task])

beforeAll(async () => {
  db = await freshDb()
  u.mgr = await addUser(db, 'mgr.office', 'manager', ['Office'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
})

describe('task start time', () => {
  it('keeps start_date in step with start_at (Baghdad day)', async () => {
    const t = await give('m1', '2026-12-02T22:30:00Z', '2026-12-05T13:00:00Z') // 01:30 on 3 Dec in Baghdad
    const [row] = await as(db, null, `select start_date::text as d from public.tasks where id = $1`, [t])
    expect(row.d).toBe('2026-12-03')
  })

  it('refuses a start after the deadline', async () => {
    await expect(give('m1', '2026-12-06T05:00:00Z', '2026-12-05T13:00:00Z')).rejects.toThrow(/START_AFTER_DEADLINE/)
  })

  it('the doer cannot move the start; the giver can', async () => {
    const t = await give('m1', '2026-12-02T05:00:00Z', '2026-12-05T13:00:00Z')
    await expect(as(db, u.m1, `update public.tasks set start_at = '2026-12-03T05:00:00Z' where id = $1`, [t]))
      .rejects.toThrow(/Only the task owner or a manager/)
    await as(db, u.mgr, `update public.tasks set start_at = '2026-12-03T05:00:00Z' where id = $1`, [t])
    const [row] = await as(db, null, `select start_date::text as d from public.tasks where id = $1`, [t])
    expect(row.d).toBe('2026-12-03')
  })

  it('reminds the doer once at 08:00 on the start day', async () => {
    const t = await give('m1', '2026-12-03T07:00:00Z', '2026-12-05T13:00:00Z') // starts Thu 3 Dec 10:00
    await queue('2026-12-03T04:50:00Z') // 07:50, too early
    expect(await sent(t)).toHaveLength(0)
    await queue('2026-12-03T05:05:00Z') // 08:05
    await queue('2026-12-03T05:20:00Z')
    expect(await sent(t)).toEqual([{ user_id: u.m1 }])
  })

  it('no reminder for a task given that same day, a done task, or on Friday', async () => {
    const same = await give('m1', '2026-12-03T07:00:00Z', '2026-12-05T13:00:00Z', '2026-12-03T05:00:00Z')
    const done = await give('m1', '2026-12-03T07:00:00Z', '2026-12-05T13:00:00Z')
    await as(db, u.mgr, `update public.tasks set status = 'done' where id = $1`, [done])
    const friday = await give('m1', '2026-12-04T07:00:00Z', '2026-12-05T13:00:00Z')
    await queue('2026-12-03T05:30:00Z')
    await queue('2026-12-04T05:30:00Z')
    expect(await sent(same)).toHaveLength(0)
    expect(await sent(done)).toHaveLength(0)
    expect(await sent(friday)).toHaveLength(0)
  })
})
