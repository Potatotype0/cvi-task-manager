import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0042: everyone on a task hears about every chat message; the red number counts what is unread.
let db: Db
const u: Record<string, string> = {}
let task: string

const send = (who: string, body: string, mentions: string[] = [], taskId = task) =>
  as(db, who, `select public.send_message($1, $2, null, $3::uuid[], '[]'::jsonb, '{}'::uuid[])`, [taskId, body, mentions])
const chat = (user: string) => as<{ detail: string; read_at: string | null }>(db, null,
  `select detail, read_at from public.notifications where user_id = $1 and kind = 'chat' order by created_at`, [user])
const unread = (who: string) => as<{ task_id: string; n: number }>(db, who, `select * from public.unread_chat()`)

beforeAll(async () => {
  db = await freshDb()
  u.boss = await addUser(db, 'adel', 'manager', ['Office'])
  u.doer = await addUser(db, 'karrar', 'member', ['Office'])
  u.second = await addUser(db, 'hiba', 'member', ['Office'])
  u.tagged = await addUser(db, 'sara', 'member', ['Office'])
  u.outsider = await addUser(db, 'sami', 'member', ['Site'])
  task = (await as<{ id: string }>(db, u.boss,
    `insert into public.tasks (title, created_by, assignee_id, due_at) values ('Facade | round 2', $1, $2, now() + interval '3 days') returning id`,
    [u.boss, u.doer]))[0].id
  await as(db, u.boss, `select public.set_task_team($1, $2::uuid[], $3::uuid[])`, [task, [u.doer, u.second], [u.boss]])
  await as(db, u.boss, `select public.tag_person($1, $2)`, [task, u.tagged])
})

describe('chat notifications', () => {
  it('everyone on the task is told, never the writer, never an outsider', async () => {
    await send(u.doer, 'Uploaded   the\nnew plan')
    expect(await chat(u.boss)).toHaveLength(1)
    expect(await chat(u.second)).toHaveLength(1)
    expect(await chat(u.tagged)).toHaveLength(1)
    expect(await chat(u.doer)).toHaveLength(0)
    expect(await chat(u.outsider)).toHaveLength(0)
    expect((await chat(u.boss))[0].detail).toBe('KARRAR|Facade / round 2|Uploaded the new plan')
  })

  it('a mentioned person gets the mention, not two notifications', async () => {
    await send(u.boss, 'please check @hiba', [u.second])
    expect(await chat(u.second)).toHaveLength(1) // only the first message
    const m = await as(db, null, `select 1 from public.notifications where user_id = $1 and kind = 'mentioned'`, [u.second])
    expect(m).toHaveLength(1)
  })

  it('counts unread per task, mentions included, and opening the task reads them', async () => {
    expect(await unread(u.second)).toEqual([{ task_id: task, n: 2 }])
    expect(await unread(u.doer)).toEqual([{ task_id: task, n: 1 }])
    expect(await unread(u.outsider)).toEqual([])
    await as(db, u.second, `select public.mark_chat_read($1)`, [task])
    expect(await unread(u.second)).toEqual([])
    expect(await unread(u.doer)).toEqual([{ task_id: task, n: 1 }]) // someone else's reading changes nothing
  })

  it('the count keeps growing past 9 (the screen shows 9+); an empty message is refused', async () => {
    for (let i = 0; i < 11; i++) await send(u.doer, `message ${i}`)
    expect((await unread(u.boss)).find((r) => r.task_id === task)!.n).toBeGreaterThan(9)
    await expect(send(u.doer, '   ')).rejects.toThrow(/EMPTY_MESSAGE/)
  })
})
