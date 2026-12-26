import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0052: exports of finished tasks. The server writes them; the managers read them.
let db: Db
const u: Record<string, string> = {}
let task: string

const addExport = (number: number, state = 'ready', over = '') => as<{ id: string }>(db, null,
  `insert into public.task_exports (task_id, exp_folder_id, number, name, state, link, link_id, created_by ${over ? ', stopped_at' : ''})
   values ($1, 900, $2, 'x', $3, 'https://u.pcloud.link/x', 5, $4 ${over ? `, ${over}` : ''}) returning id`, [task, number, state, u.boss])
const status = (who: string, s: string) => as(db, who, `update public.tasks set status = $2 where id = $1`, [task, s])
const rows = () => as<{ number: number; stop_wanted_at: string | null }>(db, null, `select number, stop_wanted_at from public.task_exports order by number`)

beforeAll(async () => {
  db = await freshDb()
  u.boss = await addUser(db, 'adel', 'manager', ['Office'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  task = (await as<{ id: string }>(db, u.boss,
    `insert into public.tasks (title, created_by, assignee_id, approval_required, due_at) values ('Facade', $1, $2, false, now() + interval '3 days') returning id`,
    [u.boss, u.m1]))[0].id
  await status(u.m1, 'done')
})

describe('exports of a finished task', () => {
  it('managers read them, members see none, and nobody writes from the app', async () => {
    await addExport(1)
    expect(await as(db, u.boss, `select id from public.task_exports`)).toHaveLength(1)
    expect(await as(db, u.m1, `select id from public.task_exports`)).toHaveLength(0)
    for (const sql of [
      `insert into public.task_exports (exp_folder_id, number, name) values (1, 1, 'x')`,
      `update public.task_exports set link = 'https://evil.example'`,
      `delete from public.task_exports`,
    ]) await expect(as(db, u.boss, sql)).rejects.toThrow(/permission denied/)
  })
  it('a number is used once in a folder, and a task exports once at a time', async () => {
    await expect(addExport(1)).rejects.toThrow(/task_exports_number_idx/)
    await addExport(2, 'running')
    await expect(addExport(3, 'running')).rejects.toThrow(/task_exports_running_idx/)
  })
  it('opening the task again marks its links to be stopped, even when a member does it', async () => {
    await addExport(4, 'failed')
    await addExport(5, 'ready', 'now()')
    await status(u.m1, 'in_progress')
    expect((await rows()).map((r) => [r.number, !!r.stop_wanted_at])).toEqual([[1, true], [2, true], [4, false], [5, false]])
  })
  it('an export made after finishing it again is left alone until the next reopening', async () => {
    await status(u.m1, 'done')
    await addExport(6)
    await as(db, u.boss, `update public.tasks set title = 'Facade 2' where id = $1`, [task])
    expect((await rows()).find((r) => r.number === 6)!.stop_wanted_at).toBeNull()
  })
  it('deleting the task for good keeps the export, so its link can still be stopped', async () => {
    await as(db, null, `delete from public.tasks where id = $1`, [task])
    expect(await rows()).toHaveLength(5)
  })
})
