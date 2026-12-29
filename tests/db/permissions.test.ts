import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

let db: Db
const u: Record<string, string> = {}
let project: string
let task: string
let item: string

const see = async (who: string, id: string) =>
  (await as(db, u[who], `select id from public.tasks where id = $1`, [id])).length === 1

beforeAll(async () => {
  db = await freshDb()
  u.admin = (await as<{ id: string }>(db, null,
    `insert into auth.users (email) values ('admin@cvi-tasks.local') returning id`))[0].id
  u.mgrA = await addUser(db, 'mgr.arch', 'manager', ['Office'])
  u.mgrM = await addUser(db, 'mgr.mep', 'manager', ['Site'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'sara', 'member', ['Office'])
  u.m3 = await addUser(db, 'ali', 'member', ['Site'])
})

describe('accounts', () => {
  it('turns the admin invite into an admin profile', async () => {
    const [p] = await as(db, null, `select role from public.profiles where id = $1`, [u.admin])
    expect(p.role).toBe('admin')
  })
  it('refuses a sign-up that was not invited', async () => {
    await expect(as(db, null, `insert into auth.users (email) values ('stranger@cvi-tasks.local')`))
      .rejects.toThrow(/not invited/)
  })
  it('shows company passwords to the admin only', async () => {
    await as(db, null, `insert into public.account_passwords values ('karrar', 'secret1')`)
    expect(await as(db, u.admin, `select * from public.account_passwords`)).toHaveLength(1)
    expect(await as(db, u.mgrA, `select * from public.account_passwords`)).toHaveLength(0)
    expect(await as(db, u.m1, `select * from public.account_passwords`)).toHaveLength(0)
  })
  it('stops members from changing their own role', async () => {
    const rows = await as(db, u.m1, `update public.profiles set role = 'admin' where id = $1 returning id`, [u.m1])
    expect(rows).toHaveLength(0)
  })
})

describe('projects', () => {
  it('lets a manager create a project with phases and columns', async () => {
    const [p] = await as<{ id: string }>(db, u.mgrA,
      `insert into public.projects (name, department_id, created_by)
       values ('Imam Hassan Complex', (select id from public.departments where name_en = 'Architecture'), $1)
       returning id`, [u.mgrA])
    project = p.id
    expect(await as(db, u.mgrA, `select * from public.project_phases where project_id = $1`, [project])).toHaveLength(7)
    expect(await as(db, u.mgrA, `select * from public.board_columns where project_id = $1 and is_core`, [project])).toHaveLength(4)
  })
  it('refuses project creation by members', async () => {
    await expect(as(db, u.m1, `insert into public.projects (name, created_by) values ('x', $1)`, [u.m1]))
      .rejects.toThrow(/row-level security/)
  })
  it('hides the project from members with no task in it; every manager sees it (0016)', async () => {
    expect(await as(db, u.m1, `select id from public.projects`)).toHaveLength(0)
    expect(await as(db, u.mgrM, `select id from public.projects`)).toHaveLength(1)
  })
})

describe('task visibility', () => {
  it('lets the manager create and assign a task (insert returning works)', async () => {
    const [t] = await as<{ id: string; reviewer_id: string; status: string }>(db, u.mgrA,
      `insert into public.tasks (title, project_id, created_by, assignee_id, due_at)
       values ('Render lobby', $1, $2, $3, now() + interval '2 days') returning id, reviewer_id, status`, [project, u.mgrA, u.m1])
    task = t.id
    expect(t.reviewer_id).toBe(u.mgrA)
    expect(t.status).toBe('todo')
    const [c] = await as<{ id: string }>(db, u.mgrA,
      `insert into public.checklist_items (task_id, text, needs_proof) values ($1, 'Export 4K image', true) returning id`, [task])
    item = c.id
  })
  it('shows the task to its assignee, every manager and admin, not other members', async () => {
    expect(await see('m1', task)).toBe(true)
    expect(await see('mgrA', task)).toBe(true)
    expect(await see('admin', task)).toBe(true)
    expect(await see('m2', task)).toBe(false)
    expect(await see('mgrM', task)).toBe(true)
    expect(await see('m3', task)).toBe(false)
  })
  it('shows the project to the assignee through their task', async () => {
    expect(await as(db, u.m1, `select id from public.projects`)).toHaveLength(1)
    expect(await as(db, u.m2, `select id from public.projects`)).toHaveLength(0)
  })
  it('shows a project and its tasks to its lead', async () => {
    await as(db, u.mgrA, `update public.projects set lead_id = $1 where id = $2`, [u.mgrM, project])
    expect(await as(db, u.mgrM, `select id from public.projects`)).toHaveLength(1)
    expect(await see('mgrM', task)).toBe(true)
    await as(db, u.admin, `update public.projects set lead_id = null where id = $1`, [project])
  })
  it('does not share the task with someone @mentioned in a comment (only tags do)', async () => {
    const [c] = await as<{ id: string }>(db, u.m1,
      `insert into public.comments (task_id, author_id, body) values ($1, $2, '@sara please check') returning id`, [task, u.m1])
    await as(db, u.m1, `insert into public.comment_mentions (comment_id, user_id, task_id) values ($1, $2, $3)`, [c.id, u.m2, task])
    expect(await see('m2', task)).toBe(false)
  })
  it('stops someone who cannot see a task from mentioning people in it', async () => {
    const [c] = await as<{ id: string }>(db, u.mgrA,
      `insert into public.comments (task_id, author_id, body) values ($1, $2, 'note') returning id`, [task, u.mgrA])
    await expect(as(db, u.m3,
      `insert into public.comment_mentions (comment_id, user_id, task_id) values ($1, $2, $3)`, [c.id, u.m3, task]))
      .rejects.toThrow(/row-level security/)
  })
  it('hides everything from a removed account', async () => {
    await as(db, null, `update public.profiles set active = false where id = $1`, [u.m1])
    expect(await see('m1', task)).toBe(false)
    await as(db, null, `update public.profiles set active = true where id = $1`, [u.m1])
  })
})

describe('working a task', () => {
  it('stops the assignee from editing details', async () => {
    await expect(as(db, u.m1, `update public.tasks set title = 'hack' where id = $1`, [task]))
      .rejects.toThrow(/Only the task owner or a manager/)
  })
  it('lets the assignee start the task', async () => {
    const [t] = await as(db, u.m1, `update public.tasks set status = 'in_progress' where id = $1 returning status, column_id`, [task])
    expect(t.status).toBe('in_progress')
    const [col] = await as(db, null, `select status from public.board_columns where id = $1`, [t.column_id])
    expect(col.status).toBe('in_progress')
  })
  it('blocks review until required checklist items have proof', async () => {
    await expect(as(db, u.m1, `update public.tasks set status = 'in_review' where id = $1`, [task]))
      .rejects.toThrow(/CHECKLIST_INCOMPLETE/)
    await as(db, u.m1, `update public.checklist_items set done = true where id = $1`, [item])
    await expect(as(db, u.m1, `update public.tasks set status = 'in_review' where id = $1`, [task]))
      .rejects.toThrow(/CHECKLIST_INCOMPLETE/)
    const [c] = await as(db, u.m1, `update public.checklist_items set proof_path = $2 where id = $1 returning done_by`, [item, `${task}/photo.jpg`])
    expect(c.done_by).toBe(u.m1)
    await as(db, u.m1, `update public.tasks set status = 'in_review' where id = $1`, [task])
  })
  it('stops the assignee from rewriting the checklist', async () => {
    await expect(as(db, u.m1, `update public.checklist_items set required = false where id = $1`, [item]))
      .rejects.toThrow(/Only the task owner or a manager/)
  })
  it('stops the assignee from approving their own work', async () => {
    await expect(as(db, u.m1, `update public.tasks set status = 'done' where id = $1`, [task]))
      .rejects.toThrow(/NEEDS_APPROVAL/)
    await expect(as(db, u.m1, `select public.review_task($1, 'approved')`, [task]))
      .rejects.toThrow(/Only the reviewer or a manager/)
  })
  it('requires a comment when the reviewer asks for changes', async () => {
    await expect(as(db, u.mgrA, `select public.review_task($1, 'changes_requested', '')`, [task]))
      .rejects.toThrow(/COMMENT_REQUIRED/)
    await as(db, u.mgrA, `select public.review_task($1, 'changes_requested', 'Lighting too warm')`, [task])
    const [t] = await as(db, u.m1, `select status from public.tasks where id = $1`, [task])
    expect(t.status).toBe('in_progress')
  })
  it('closes the task on approval and keeps the review history', async () => {
    await as(db, u.m1, `update public.tasks set status = 'in_review' where id = $1`, [task])
    await as(db, u.mgrA, `select public.review_task($1, 'approved', null)`, [task])
    const [t] = await as(db, u.m1, `select status, completed_at from public.tasks where id = $1`, [task])
    expect(t.status).toBe('done')
    expect(t.completed_at).not.toBeNull()
    const reviews = await as(db, u.m1, `select decision from public.reviews where task_id = $1 order by created_at`, [task])
    expect(reviews.map((r: any) => r.decision)).toEqual(['changes_requested', 'approved'])
  })
  it('logs every status change in the activity history', async () => {
    const rows = await as(db, u.m1,
      `select new_value from public.activity_log where task_id = $1 and field = 'status' order by id`, [task])
    expect(rows.map((r: any) => r.new_value)).toEqual(['in_progress', 'in_review', 'in_progress', 'in_review', 'done'])
  })
  it('moves status with an extra board column', async () => {
    const [col] = await as<{ id: string }>(db, u.mgrA,
      `insert into public.board_columns (project_id, status, name_ar, name_en, position)
       values ($1, 'in_progress', 'بانتظار العميل', 'Waiting for client', 25) returning id`, [project])
    const [t] = await as(db, u.mgrA,
      `update public.tasks set column_id = $2 where id = $1 returning status`, [task, col.id])
    expect(t.status).toBe('in_progress')
  })
  it('protects the four core columns', async () => {
    const rows = await as(db, u.mgrA, `delete from public.board_columns where project_id = $1 and is_core returning id`, [project])
    expect(rows).toHaveLength(0)
  })
})

describe('personal tasks', () => {
  it('lets a member create a task for themselves but not assign others', async () => {
    const [t] = await as<{ id: string }>(db, u.m2,
      `insert into public.tasks (title, created_by, assignee_id, approval_required) values ('Print A1 sheets', $1, $1, false) returning id`, [u.m2])
    await expect(as(db, u.m2, `update public.tasks set assignee_id = $2 where id = $1`, [t.id, u.m1]))
      .rejects.toThrow(/members can only create tasks for themselves/)
    // Closed by a manager, like every other task (0054).
    await expect(as(db, u.m2, `update public.tasks set status = 'done' where id = $1`, [t.id])).rejects.toThrow(/NEEDS_APPROVAL/)
    expect(await see('m1', t.id)).toBe(false)
    expect(await see('mgrA', t.id)).toBe(true) // every manager sees it (0016)
    expect(await see('admin', t.id)).toBe(true)
  })
  it('stops members from adding tasks to projects they cannot see', async () => {
    await expect(as(db, u.m3, `insert into public.tasks (title, project_id, created_by) values ('x', $1, $2)`, [project, u.m3]))
      .rejects.toThrow(/row-level security/)
  })
})
