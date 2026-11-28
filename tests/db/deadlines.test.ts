import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

let db: Db
const u: Record<string, string> = {}
let task: string

const newTask = async (extra = '', vals: unknown[] = []) =>
  (await as<{ id: string }>(db, u.office,
    `insert into public.tasks (title, created_by, assignee_id, due_at${extra ? ', ' + extra : ''})
     values ('Facade sheet', $1, $2, '2026-12-01T13:00:00Z'${vals.map((_, i) => `, $${i + 3}`).join('')}) returning id`,
    [u.office, u.m1, ...vals]))[0].id

beforeAll(async () => {
  db = await freshDb()
  u.admin = (await as<{ id: string }>(db, null,
    `insert into auth.users (email) values ('admin@cvi-tasks.local') returning id`))[0].id
  u.office = await addUser(db, 'mgr.office', 'manager', ['Office'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'sara', 'member', ['Site'])
  task = await newTask()
})

describe('deadlines', () => {
  it('deadline required when given to someone else', async () => {
    await expect(as(db, u.office,
      `insert into public.tasks (title, created_by, assignee_id) values ('x', $1, $2)`, [u.office, u.m1]))
      .rejects.toThrow(/DEADLINE_REQUIRED/)
  })
  it('no deadline needed for a task for yourself', async () => {
    const rows = await as(db, u.m1,
      `insert into public.tasks (title, created_by, assignee_id) values ('note', $1, $1) returning id`, [u.m1])
    expect(rows).toHaveLength(1)
  })
  it('due_date follows due_at in Baghdad time', async () => {
    const [a] = await as(db, null, `select due_date::text as d from public.tasks where id = $1`, [task])
    expect(a.d).toBe('2026-12-01')
    const late = await newTask()
    await as(db, u.office, `update public.tasks set due_at = '2026-12-01T22:00:00Z' where id = $1`, [late])
    const [b] = await as(db, null, `select due_date::text as d from public.tasks where id = $1`, [late])
    expect(b.d).toBe('2026-12-02') // 01:00 on the 2nd in Baghdad
  })
  it('a date with no time means 16:00 Baghdad', async () => {
    const [t] = await as<{ id: string }>(db, u.office,
      `insert into public.tasks (title, created_by, assignee_id, due_date) values ('x', $1, $2, '2026-12-01') returning id`,
      [u.office, u.m1])
    const [r] = await as(db, null, `select to_char(due_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as at from public.tasks where id = $1`, [t.id])
    expect(r.at).toBe('2026-12-01 13:00')
  })
  it('member cannot move deadline', async () => {
    await expect(as(db, u.m1, `update public.tasks set due_at = due_at + interval '3 days' where id = $1`, [task]))
      .rejects.toThrow(/ask for an extension/)
    await expect(as(db, u.m1, `update public.tasks set due_date = due_date + 3 where id = $1`, [task]))
      .rejects.toThrow(/ask for an extension/)
  })
})

describe('extensions', () => {
  let req: string
  it('the assignee asks for more time', async () => {
    const [r] = await as<{ id: string }>(db, u.m1,
      `select public.request_extension($1, '2026-12-04T13:00:00Z', 'Waiting for the survey') as id`, [task])
    req = r.id
    const [row] = await as(db, u.office, `select status from public.extension_requests where id = $1`, [req])
    expect(row.status).toBe('pending')
  })
  it('only the assignee can ask', async () => {
    await expect(as(db, u.m2, `select public.request_extension($1, now(), 'x')`, [task]))
      .rejects.toThrow(/only the assignee/)
  })
  it('only the giver decides', async () => {
    await expect(as(db, u.m1, `select public.decide_extension($1, true)`, [req]))
      .rejects.toThrow(/only the person who gave the task/)
  })
  it('extension approved updates due_at', async () => {
    await as(db, u.office, `select public.decide_extension($1, true)`, [req])
    const [t] = await as(db, null, `select due_date::text as d from public.tasks where id = $1`, [task])
    expect(t.d).toBe('2026-12-04')
    const [r] = await as(db, u.m1, `select status, decided_by from public.extension_requests where id = $1`, [req])
    expect(r).toEqual({ status: 'approved', decided_by: u.office })
  })
})

describe('Got it', () => {
  it('acknowledge sets acknowledged_at only for assignee', async () => {
    await expect(as(db, u.office, `select public.acknowledge_task($1)`, [task]))
      .rejects.toThrow(/only the assignee/)
    await as(db, u.m1, `select public.acknowledge_task($1)`, [task])
    const [t] = await as(db, null, `select acknowledged_at from public.tasks where id = $1`, [task])
    expect(t.acknowledged_at).not.toBeNull()
  })
  it('a new assignee has to tap Got it again', async () => {
    const t = await newTask()
    await as(db, u.m1, `select public.acknowledge_task($1)`, [t])
    await as(db, u.office, `select public.assign_task($1, $2)`, [t, u.m2])
    const [r] = await as(db, null, `select acknowledged_at from public.tasks where id = $1`, [t])
    expect(r.acknowledged_at).toBeNull()
  })
})

describe('deliverables', () => {
  let t: string
  beforeAll(async () => {
    t = await newTask('required_deliverables, approval_required', [['link', 'answer'], false])
  })
  it('cannot finish without required link', async () => {
    await expect(as(db, u.m1, `update public.tasks set status = 'done' where id = $1`, [t]))
      .rejects.toThrow(/missing: link/)
    await as(db, u.m1,
      `insert into public.task_deliverables (task_id, kind, link) values ($1, 'link', 'https://drive.example/sheet.pdf')`, [t])
    await expect(as(db, u.m1, `update public.tasks set status = 'done' where id = $1`, [t]))
      .rejects.toThrow(/missing: answer/)
  })
  it('finishes once link and answer added', async () => {
    await as(db, u.m1, `insert into public.task_deliverables (task_id, kind, answer) values ($1, 'answer', 'Sent to client')`, [t])
    const [r] = await as(db, u.m1, `update public.tasks set status = 'done' where id = $1 returning status`, [t])
    expect(r.status).toBe('done')
  })
  it('only allows known deliverable kinds', async () => {
    await expect(as(db, u.office, `update public.tasks set required_deliverables = '{photo}' where id = $1`, [t]))
      .rejects.toThrow(/check/)
  })
  it('only the assignee hands in deliverables', async () => {
    await as(db, u.office, `select public.tag_person($1, $2)`, [task, u.m2])
    await expect(as(db, u.m2, `insert into public.task_deliverables (task_id, kind, link) values ($1, 'link', 'x')`, [task]))
      .rejects.toThrow(/row-level security/)
  })
})

describe('tagged people', () => {
  it('tagged person can add checklist step but not mark done', async () => {
    const rows = await as(db, u.m2,
      `insert into public.checklist_items (task_id, text, required) values ($1, 'Check levels on site', false) returning id`, [task])
    expect(rows).toHaveLength(1)
    await expect(as(db, u.m2, `update public.tasks set status = 'in_progress' where id = $1`, [task]))
      .rejects.toThrow(/only the assignee/)
  })
})
