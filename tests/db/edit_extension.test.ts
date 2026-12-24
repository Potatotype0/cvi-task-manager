import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0051: whoever asked for more time may change the request while it waits.
let db: Db
const u: Record<string, string> = {}
let task: string
const ask = async (who = u.a) => (await as<{ id: string }>(db, who,
  `select public.request_extension($1, now() + interval '3 days', 'survey late') as id`, [task]))[0].id
const edit = (who: string, id: string, days = 6, reason = 'survey moved to Sunday') => as(db, who,
  `select public.edit_extension($1, date_trunc('day', now()) + ($2 || ' days')::interval, $3)`, [id, String(days), reason])
const row = async (id: string) => (await as<{ reason: string; status: string; days: number }>(db, u.boss,
  `select reason, status, (new_due_at::date - now()::date) as days from public.extension_requests where id = $1`, [id]))[0]
const told = async () => (await as(db, null, `select 1 from public.notifications where user_id = $1 and kind = 'extension_asked'`, [u.boss])).length

beforeAll(async () => {
  db = await freshDb()
  u.boss = await addUser(db, 'adel', 'manager')
  u.a = await addUser(db, 'karrar', 'member')
  u.b = await addUser(db, 'zaid', 'member')
  task = (await as<{ id: string }>(db, u.boss,
    `insert into public.tasks (title, created_by, given_by, assignee_id, due_at) values ('Facade', $1, $1, $2, now() + interval '2 days') returning id`, [u.boss, u.a]))[0].id
  await as(db, u.boss, `select public.set_task_team($1, $2::uuid[], $3::uuid[])`, [task, [u.a, u.b], [u.boss]])
})

describe('editing a request for more time (0051)', () => {
  it('changes the date and reason, tells the manager and keeps both dates in the log', async () => {
    const id = await ask(), before = await told()
    await edit(u.a, id)
    expect(await row(id)).toEqual({ reason: 'survey moved to Sunday', status: 'pending', days: 6 })
    expect(await told()).toBe(before + 1)
    const [log] = await as<{ old_value: string; new_value: string }>(db, u.boss, `select old_value, new_value from public.activity_log where task_id = $1 and action = 'extension_edited'`, [task])
    expect(log.old_value).not.toBe(log.new_value)
    await edit(u.a, id) // nothing changed: nobody is told again
    expect(await told()).toBe(before + 1)
  })
  it('is only for the person who asked, not a colleague on the task or the manager', async () => {
    const id = await ask()
    await expect(edit(u.b, id)).rejects.toThrow(/only the person who asked/)
    await expect(edit(u.boss, id)).rejects.toThrow(/only the person who asked/)
  })
  it('needs a reason and a date in the future', async () => {
    const id = await ask()
    await expect(edit(u.a, id, 6, '  ')).rejects.toThrow(/COMMENT_REQUIRED/)
    await expect(edit(u.a, id, -1)).rejects.toThrow(/future/)
  })
  it('stops once the manager has answered', async () => {
    const id = await ask()
    await as(db, u.boss, `select public.decide_extension($1, true)`, [id])
    await expect(edit(u.a, id)).rejects.toThrow(/EXTENSION_ANSWERED/)
    expect((await row(id)).status).toBe('approved')
  })
})
