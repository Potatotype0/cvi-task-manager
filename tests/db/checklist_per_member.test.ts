import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

let db: Db
const u: Record<string, string> = {}
let task: string
const add = async (who: string, member: string | null, text = 'step') =>
  (await as<{ id: string }>(db, who, `insert into public.checklist_items (task_id, text, member_id) values ($1, $2, $3) returning id`, [task, text, member]))[0].id
const tick = (who: string, id: string) => as(db, who, `update public.checklist_items set done = true where id = $1 returning done_by`, [id])

beforeAll(async () => {
  db = await freshDb()
  u.boss = await addUser(db, 'boss', 'manager')
  u.a = await addUser(db, 'aaa', 'member')
  u.b = await addUser(db, 'bbb', 'member')
  task = (await as<{ id: string }>(db, u.boss,
    `insert into public.tasks (title, assignee_id, created_by, due_at) values ('Facade', $1, $2, now() + interval '3 days') returning id`, [u.a, u.boss]))[0].id
  await as(db, u.boss, `select public.set_task_team($1, array[$2, $3]::uuid[], array[$4]::uuid[])`, [task, u.a, u.b, u.boss])
})

describe('a checklist for each member (0046)', () => {
  it('a member ticks his own step, not a colleague’s; a manager ticks any', async () => {
    const forA = await add(u.boss, u.a)
    await expect(tick(u.b, forA)).rejects.toThrow(/Only the person/)
    expect(await tick(u.a, forA)).toEqual([{ done_by: u.a }])
    const forB = await add(u.boss, u.b)
    expect(await tick(u.boss, forB)).toEqual([{ done_by: u.boss }])
  })
  it('a member adds steps for himself or everyone, not for a colleague', async () => {
    await add(u.a, u.a)
    const shared = await add(u.a, null)
    expect(await tick(u.b, shared)).toHaveLength(1)
    await expect(add(u.a, u.b)).rejects.toThrow()
  })
  it('a member edits and deletes only what he wrote', async () => {
    const mine = await add(u.a, u.a), given = await add(u.boss, u.a)
    await as(db, u.a, `update public.checklist_items set text = 'better' where id = $1`, [mine])
    await expect(as(db, u.a, `update public.checklist_items set text = 'x' where id = $1`, [given])).rejects.toThrow(/Only the task owner/)
    await expect(as(db, u.a, `update public.checklist_items set member_id = $2 where id = $1`, [mine, u.b])).rejects.toThrow(/Only the task owner/)
    expect(await as(db, u.a, `delete from public.checklist_items where id = $1 returning id`, [given])).toHaveLength(0)
    expect(await as(db, u.a, `delete from public.checklist_items where id = $1 returning id`, [mine])).toHaveLength(1)
  })
  it('the owner of a step sets where its file is; a colleague cannot', async () => {
    const id = await add(u.boss, u.a)
    const set = (who: string) => as(db, who, `update public.checklist_items set path = 'P:\\CVI\\x', pcloud_id = 7, pcloud_is_folder = true where id = $1 returning path`, [id])
    expect(await set(u.a)).toEqual([{ path: 'P:\\CVI\\x' }])
    await as(db, u.boss, `update public.checklist_items set path = null where id = $1`, [id])
    await expect(set(u.b)).rejects.toThrow(/Only the person/)
  })
  it('the task waits for every member’s steps, and a step left by someone who went can still be finished', async () => {
    await as(db, null, `delete from public.checklist_items where task_id = $1`, [task])
    const left = await add(u.boss, u.b)
    const send = () => as(db, u.a, `update public.tasks set status = 'in_review' where id = $1 returning id`, [task])
    await expect(send()).rejects.toThrow(/CHECKLIST_INCOMPLETE/)
    await as(db, u.boss, `select public.set_task_team($1, array[$2]::uuid[], array[$3]::uuid[])`, [task, u.a, u.boss])
    expect(await tick(u.a, left)).toHaveLength(1)
    expect(await send()).toHaveLength(1)
  })
})
