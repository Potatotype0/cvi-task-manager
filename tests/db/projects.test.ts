import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

let db: Db
const u: Record<string, string> = {}
let project: string
let openTask: string

const status = async (id: string) => (await as(db, null, `select status::text from public.projects where id = $1`, [id]))[0].status
const newProject = async (name: string) =>
  (await as<{ id: string }>(db, u.office,
    `insert into public.projects (name, created_by, lead_id) values ($1, $2, $2) returning id`, [name, u.office]))[0].id
const newTask = async (p: string, title = 'Sheet') =>
  (await as<{ id: string }>(db, u.office,
    `insert into public.tasks (title, project_id, created_by, assignee_id, due_at)
     values ($1, $2, $3, $4, now() + interval '3 days') returning id`, [title, p, u.office, u.m1]))[0].id

beforeAll(async () => {
  db = await freshDb()
  u.admin = (await as<{ id: string }>(db, null,
    `insert into auth.users (email) values ('admin@cvi-tasks.local') returning id`))[0].id
  u.top = await addUser(db, 'top', 'top_manager')
  u.office = await addUser(db, 'mgr.office', 'manager', ['Office'])
  u.site = await addUser(db, 'mgr.site', 'manager', ['Site'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  project = await newProject('Hilla Hospital')
  openTask = await newTask(project, 'Fire escape plan')
})

describe('lead', () => {
  it('member cannot be project lead', async () => {
    await expect(as(db, u.office, `update public.projects set lead_id = $1 where id = $2`, [u.m1, project]))
      .rejects.toThrow(/LEAD_MUST_BE_MANAGER/)
  })
})

describe('close and reopen', () => {
  it('every project starts with round 1', async () => {
    const rounds = await as(db, u.office, `select number from public.project_rounds where project_id = $1`, [project])
    expect(rounds).toEqual([{ number: 1 }])
    const [t] = await as(db, null, `select r.number from public.tasks t join public.project_rounds r on r.id = t.round_id where t.id = $1`, [openTask])
    expect(t.number).toBe(1)
  })
  it('close requires note', async () => {
    await expect(as(db, u.office, `select public.close_project($1, '  ')`, [project])).rejects.toThrow(/COMMENT_REQUIRED/)
  })
  it('member cannot close', async () => {
    await expect(as(db, u.m1, `select public.close_project($1, 'done')`, [project])).rejects.toThrow(/only managers/)
  })
  it('close keeps open tasks in round 1 and makes them read-only', async () => {
    await as(db, u.office, `select public.close_project($1, 'Handed over to the client')`, [project])
    expect(await status(project)).toBe('completed')
    const [r] = await as(db, u.office, `select closed_at, close_note from public.project_rounds where project_id = $1`, [project])
    expect(r.close_note).toBe('Handed over to the client')
    expect(r.closed_at).not.toBeNull()
    const [t] = await as(db, null, `select status::text from public.tasks where id = $1`, [openTask])
    expect(t.status).toBe('todo')
    await expect(as(db, u.m1, `update public.tasks set status = 'in_progress' where id = $1`, [openTask]))
      .rejects.toThrow(/ROUND_CLOSED/)
  })
  it('the person who closed, or any manager, can undo it (0033)', async () => {
    await expect(as(db, u.m1, `select public.undo_close_project($1)`, [project])).rejects.toThrow(/only the person who closed/)
    await as(db, u.office, `select public.undo_close_project($1)`, [project])
    expect(await status(project)).toBe('active')
    const [r] = await as(db, null, `select closed_at from public.project_rounds where project_id = $1`, [project])
    expect(r.closed_at).toBeNull()
  })
  it('reopen creates round 2 and new tasks go there', async () => {
    await as(db, u.office, `select public.close_project($1, 'Handed over')`, [project])
    const [{ reopen_project: n }] = await as(db, u.top, `select public.reopen_project($1)`, [project])
    expect(n).toBe(2)
    expect(await status(project)).toBe('active')
    const t2 = await newTask(project, 'R2 revisions')
    const [t] = await as(db, null, `select r.number from public.tasks t join public.project_rounds r on r.id = t.round_id where t.id = $1`, [t2])
    expect(t.number).toBe(2)
    // Round 1 stays history: still read-only.
    await expect(as(db, u.m1, `update public.tasks set status = 'in_progress' where id = $1`, [openTask]))
      .rejects.toThrow(/ROUND_CLOSED/)
  })
  it('closing notifies the top manager (stub until push lands)', async () => {
    const rows = await as(db, u.admin, `select action from public.activity_log where project_id = $1 and task_id is null order by id`, [project])
    expect(rows.map((r: any) => r.action)).toEqual(['project_closed', 'project_close_undone', 'project_closed', 'project_reopened'])
  })
})

describe('pause', () => {
  let p: string
  beforeAll(async () => { p = await newProject('Al-Mansour fit-out') })
  it('pause requires note', async () => {
    await expect(as(db, u.office, `select public.pause_project($1, '')`, [p])).rejects.toThrow(/COMMENT_REQUIRED/)
  })
  it('pause records where we stopped, resume brings it back', async () => {
    await as(db, u.office, `select public.pause_project($1, 'Waiting for the municipality permit')`, [p])
    const [row] = await as(db, u.office, `select status::text, pause_note, paused_at from public.projects where id = $1`, [p])
    expect(row.status).toBe('on_hold')
    expect(row.pause_note).toBe('Waiting for the municipality permit')
    await as(db, u.office, `select public.resume_project($1)`, [p])
    const [after] = await as(db, u.office, `select status::text, pause_note, paused_at, resumed_at from public.projects where id = $1`, [p])
    expect(after.status).toBe('active')
    expect(after.pause_note).toBe('Waiting for the municipality permit') // kept for the since-you-left page
    expect(after.resumed_at).not.toBeNull()
  })
})

describe('stall and trash', () => {
  it('project with no activity for 15 days is stalled', async () => {
    const p = await newProject('Karbala housing')
    await newTask(p)
    expect(await as(db, u.office, `select * from public.stalled_projects() s where s = $1`, [p])).toHaveLength(0)
    await as(db, null, `update public.activity_log set created_at = now() - interval '15 days' where project_id = $1`, [p])
    await as(db, null, `update public.projects set created_at = now() - interval '20 days' where id = $1`, [p])
    expect(await as(db, u.office, `select * from public.stalled_projects() s where s = $1`, [p])).toHaveLength(1)
  })
  it('purge removes 31-day-old trash only', async () => {
    const p = await newProject('Trash test')
    const old = await newTask(p, 'old')
    const recent = await newTask(p, 'recent')
    await as(db, null, `update public.tasks set deleted_at = now() - interval '31 days' where id = $1`, [old])
    await as(db, null, `update public.tasks set deleted_at = now() - interval '5 days' where id = $1`, [recent])
    await expect(as(db, u.office, `select public.purge_trash()`)).rejects.toThrow(/permission denied|Admin only/)
    await as(db, null, `select public.purge_trash()`)
    const left = await as(db, null, `select title from public.tasks where id in ($1, $2)`, [old, recent])
    expect(left).toEqual([{ title: 'recent' }])
  })
  it('managers restore from trash', async () => {
    const p = await newProject('Restore test')
    const t = await newTask(p)
    await as(db, u.office, `update public.tasks set deleted_at = now() where id = $1`, [t])
    await as(db, u.office, `update public.tasks set deleted_at = null where id = $1`, [t])
    const [r] = await as(db, null, `select deleted_at from public.tasks where id = $1`, [t])
    expect(r.deleted_at).toBeNull()
  })
})
