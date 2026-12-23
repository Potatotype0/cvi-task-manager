import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0048: the reviewer is told about a hand-in, and a later change never blocks his approval.
let db: Db
const u: Record<string, string> = {}

const newTask = async (needs: string[] = []) => (await as<{ id: string }>(db, u.boss,
  `insert into public.tasks (title, created_by, given_by, assignee_id, reviewer_id, approval_required, due_at, required_deliverables)
   values ('Facade | round 2', $1, $1, $2, $1, true, now() + interval '3 days', $3) returning id`, [u.boss, u.a, needs]))[0].id
const told = (user: string, task: string) => as<{ detail: string }>(db, null,
  `select detail from public.notifications where user_id = $1 and task_id = $2 and kind = 'handed_in'`, [user, task])
const status = async (id: string) => (await as<{ status: string }>(db, null, `select status from public.tasks where id = $1`, [id]))[0].status
const handIn = (who: string, task: string) => as(db, who, `select public.hand_in($1, null, '[]'::jsonb)`, [task])
const approve = (who: string, task: string) => as(db, who, `select public.review_task($1, 'approved', null)`, [task])
const step = (who: string, task: string, member: string) => as(db, who, `insert into public.checklist_items (task_id, member_id, text) values ($1, $2, 's')`, [task, member])

beforeAll(async () => {
  db = await freshDb()
  u.boss = await addUser(db, 'boss', 'manager')
  u.second = await addUser(db, 'second', 'manager')
  u.a = await addUser(db, 'aws', 'member')
  u.b = await addUser(db, 'yasser', 'member')
})

describe('the reviewer is told (0048)', () => {
  it('everyone in charge hears it once, with who and what; the doers do not', async () => {
    const task = await newTask()
    await as(db, u.boss, `select public.set_task_team($1, $2::uuid[], $3::uuid[])`, [task, [u.a, u.b], [u.boss, u.second]])
    await handIn(u.b, task)
    expect(await told(u.boss, task)).toEqual([{ detail: 'YASSER|Facade / round 2' }])
    expect(await told(u.second, task)).toHaveLength(1)
    expect(await told(u.a, task)).toHaveLength(0)
    expect(await told(u.b, task)).toHaveLength(0)
  })
  it('again after it was sent back, but not when a manager undoes an approval', async () => {
    const task = await newTask()
    await handIn(u.a, task)
    await as(db, u.boss, `select public.review_task($1, 'changes_requested', 'Fix it')`, [task])
    await handIn(u.a, task)
    expect(await told(u.boss, task)).toHaveLength(2)
    await approve(u.boss, task)
    await as(db, u.second, `update public.tasks set status = 'in_review' where id = $1`, [task])
    expect(await told(u.boss, task)).toHaveLength(2)
  })
  it('a manager handing in his own task is not told about himself', async () => {
    const [{ id }] = await as<{ id: string }>(db, u.boss, `insert into public.tasks (title, created_by, given_by, assignee_id, reviewer_id, approval_required) values ('Mine', $1, $1, $1, $1, true) returning id`, [u.boss])
    await handIn(u.boss, id)
    expect(await told(u.boss, id)).toHaveLength(0)
  })
})

describe('approving (0048)', () => {
  it('a step or a requirement added while it waits does not block the approval, nor its undo', async () => {
    const task = await newTask()
    await handIn(u.a, task)
    await step(u.boss, task, u.a)
    await as(db, u.boss, `update public.tasks set required_deliverables = '{file}' where id = $1`, [task])
    await approve(u.boss, task)
    expect(await status(task)).toBe('done')
    await as(db, u.boss, `update public.tasks set status = 'in_review' where id = $1`, [task])
    expect(await status(task)).toBe('in_review')
  })
  it('handing in still needs the steps and the file, also after a send-back', async () => {
    const task = await newTask(['file'])
    await expect(handIn(u.a, task)).rejects.toThrow(/missing: file/)
    await as(db, u.a, `insert into public.task_deliverables (task_id, kind, link, created_by) values ($1, 'file', 'https://x', $2)`, [task, u.a])
    await step(u.boss, task, u.a)
    await expect(handIn(u.a, task)).rejects.toThrow(/CHECKLIST_INCOMPLETE/)
    await as(db, u.a, `update public.checklist_items set done = true where task_id = $1`, [task])
    await handIn(u.a, task)
    await as(db, u.boss, `select public.review_task($1, 'changes_requested', 'More')`, [task])
    await step(u.boss, task, u.a)
    await expect(handIn(u.a, task)).rejects.toThrow(/CHECKLIST_INCOMPLETE/)
  })
  it('the doer still cannot approve his own work', async () => {
    const task = await newTask()
    await handIn(u.a, task)
    await expect(approve(u.a, task)).rejects.toThrow(/Only the reviewer/)
    await expect(as(db, u.a, `update public.tasks set status = 'done' where id = $1`, [task])).rejects.toThrow(/NEEDS_APPROVAL/)
    expect(await status(task)).toBe('in_review')
  })
})
