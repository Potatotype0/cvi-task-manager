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
    expect(await tick(u.b, forA)).toHaveLength(0) // he does not even see it (0047)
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
    expect(await set(u.b)).toHaveLength(0)
  })
  it('a person’s steps are read by him and the managers only (0047)', async () => {
    await as(db, null, `delete from public.checklist_items where task_id = $1`, [task])
    const watcher = await addUser(db, 'watcher', 'member')
    await as(db, null, `insert into public.task_people (task_id, user_id, added_by) values ($1, $2, $3)`, [task, watcher, u.boss])
    const other = await addUser(db, 'otherboss', 'manager')
    await add(u.boss, u.a, 'for a'); await add(u.boss, u.b, 'for b'); await add(u.boss, null, 'shared')
    const sees = async (who: string) => (await as<{ text: string }>(db, who, `select text from public.checklist_items where task_id = $1 order by text`, [task])).map((r) => r.text)
    expect(await sees(u.a)).toEqual(['for a', 'shared'])
    expect(await sees(u.b)).toEqual(['for b', 'shared'])
    expect(await sees(watcher)).toEqual([])
    expect(await sees(u.boss)).toEqual(['for a', 'for b', 'shared'])
    expect(await sees(other)).toEqual(['for a', 'for b', 'shared'])
    const left = async (who: string) => (await as<{ n: number }>(db, who, `select public.checklist_others_left($1) as n`, [task]))[0].n
    expect(await left(u.a)).toBe(1)
    expect(await left(u.boss)).toBe(0)
    // His own are done, a colleague's hidden one is not: the task still waits.
    await as(db, u.a, `update public.checklist_items set done = true where task_id = $1`, [task])
    await expect(as(db, u.a, `select public.hand_in($1, null)`, [task])).rejects.toThrow(/CHECKLIST_INCOMPLETE/)
    const stranger = await addUser(db, 'stranger', 'member')
    expect(await left(stranger)).toBe(0)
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
