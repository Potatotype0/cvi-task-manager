import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0024: "send back for edits" with marked-up pictures.
let db: Db
const u: Record<string, string> = {}
let task: string

const newTask = async () => (await as<{ id: string }>(db, u.office,
  `insert into public.tasks (title, created_by, assignee_id, status, due_at) values ('Facade', $1, $2, 'in_review', now() + interval '3 days') returning id`,
  [u.office, u.m1]))[0].id
const upload = async (who: string, taskId: string, name: string) => (await as<{ id: string }>(db, who,
  `insert into public.attachments (task_id, path, name, mime, uploaded_by) values ($1, $2, $3, 'image/jpeg', $4) returning id`,
  [taskId, `${taskId}/${name}`, name, who]))[0].id

beforeAll(async () => {
  db = await freshDb()
  u.office = await addUser(db, 'adel', 'manager', ['Office'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  task = await newTask()
})

describe('send back with pictures', () => {
  it('ties the reviewer\'s pictures to the review and its comment, and sends the task back', async () => {
    const a = await upload(u.office, task, 'marked-1.jpg')
    const b = await upload(u.office, task, 'marked-2.jpg')
    const [{ id }] = await as<{ id: string }>(db, u.office,
      `select public.review_task($1, 'changes_requested', 'Fix the stair landing', array[$2, $3]::uuid[]) as id`, [task, a, b])
    const rows = await as<{ review_id: string; comment_id: string | null }>(db, u.office,
      `select review_id, comment_id from public.attachments where id = any(array[$1, $2]::uuid[])`, [a, b])
    expect(rows.every((r) => r.review_id === id && r.comment_id)).toBe(true)
    const [t] = await as<{ status: string }>(db, u.office, `select status from public.tasks where id = $1`, [task])
    expect(t.status).toBe('in_progress')
  })
  it('ignores pictures someone else uploaded', async () => {
    const t2 = await newTask()
    const theirs = await upload(u.m1, t2, 'worker.jpg')
    await as(db, u.office, `select public.review_task($1, 'changes_requested', 'Again', array[$2]::uuid[])`, [t2, theirs])
    const [r] = await as<{ review_id: string | null }>(db, u.office, `select review_id from public.attachments where id = $1`, [theirs])
    expect(r.review_id).toBeNull()
  })
  it('still needs a note, and the doer cannot review their own work', async () => {
    const t3 = await newTask()
    await expect(as(db, u.office, `select public.review_task($1, 'changes_requested', '', '{}'::uuid[])`, [t3])).rejects.toThrow(/COMMENT_REQUIRED/)
    await expect(as(db, u.m1, `select public.review_task($1, 'approved', null, '{}'::uuid[])`, [t3])).rejects.toThrow(/Only the reviewer/)
  })
  it('the old three-part review still works', async () => {
    const t4 = await newTask()
    await as(db, u.office, `select public.review_task($1, 'approved')`, [t4])
    const [t] = await as<{ status: string }>(db, u.office, `select status from public.tasks where id = $1`, [t4])
    expect(t.status).toBe('done')
  })
})
