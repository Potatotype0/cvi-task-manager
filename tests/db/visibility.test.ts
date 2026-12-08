import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// v0.1 rules: admin and top manager see everything; everyone else sees a task
// only when they gave it, do it, review it or are tagged on it.
let db: Db
const u: Record<string, string> = {}
let project: string
let task: string

const see = async (who: string, id: string) =>
  (await as(db, u[who], `select id from public.tasks where id = $1`, [id])).length === 1
const seeProject = async (who: string, id: string) =>
  (await as(db, u[who], `select id from public.projects where id = $1`, [id])).length === 1

beforeAll(async () => {
  db = await freshDb()
  u.admin = (await as<{ id: string }>(db, null,
    `insert into auth.users (email) values ('admin@cvi-tasks.local') returning id`))[0].id
  u.top = await addUser(db, 'top', 'top_manager')
  u.site = await addUser(db, 'mgr.site', 'manager', ['Site'])
  u.office = await addUser(db, 'mgr.office', 'manager', ['Office'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'sara', 'member', ['Site'])

  const [p] = await as<{ id: string }>(db, u.office,
    `insert into public.projects (name, created_by) values ('Imam Hassan Complex', $1) returning id`, [u.office])
  project = p.id
  const [t] = await as<{ id: string }>(db, u.office,
    `insert into public.tasks (title, project_id, created_by, assignee_id, due_at)
     values ('Render lobby', $1, $2, $3, now() + interval '2 days') returning id`, [project, u.office, u.m1])
  task = t.id
})

describe('who sees a task', () => {
  it('top manager sees a task they are not tagged on', async () => {
    expect(await see('top', task)).toBe(true)
    expect(await see('admin', task)).toBe(true)
  })
  it('member sees only tasks they are tagged on, given, or assigned', async () => {
    expect(await see('m1', task)).toBe(true) // assignee
    expect(await see('office', task)).toBe(true) // giver
    expect(await see('m2', task)).toBe(false)
    await as(db, u.office, `select public.tag_person($1, $2)`, [task, u.m2])
    expect(await see('m2', task)).toBe(true)
  })
  it('lower manager sees every task, tagged or not (0016)', async () => {
    expect(await see('site', task)).toBe(true)
  })
  it('untag removes visibility immediately', async () => {
    await as(db, u.office, `select public.untag_person($1, $2)`, [task, u.m2])
    expect(await see('m2', task)).toBe(false)
  })
  it('records the giver when a task is created for someone', async () => {
    const [t] = await as(db, null, `select given_by from public.tasks where id = $1`, [task])
    expect(t.given_by).toBe(u.office)
  })
})

describe('who can give and tag', () => {
  it('lower manager can give tasks to the top manager and admin (0016)', async () => {
    const [t] = await as<{ id: string }>(db, u.office,
      `insert into public.tasks (title, created_by, assignee_id, due_at) values ('x', $1, $2, now()) returning id`, [u.office, u.top])
    await as(db, u.office, `select public.assign_task($1, $2)`, [t.id, u.admin])
    const [row] = await as<{ assignee_id: string }>(db, null, `select assignee_id from public.tasks where id = $1`, [t.id])
    expect(row.assignee_id).toBe(u.admin)
    await as(db, null, `delete from public.tasks where id = $1`, [t.id])
  })
  it('lower manager can assign to a member of the other team', async () => {
    const [t] = await as<{ id: string }>(db, u.office,
      `insert into public.tasks (title, created_by, assignee_id, due_at) values ('Site photos', $1, $2, now()) returning id`,
      [u.office, u.m2])
    expect(await see('m2', t.id)).toBe(true)
  })
  it('top manager can reassign and becomes the giver', async () => {
    const [t] = await as<{ id: string }>(db, u.office,
      `insert into public.tasks (title, created_by, assignee_id, due_at) values ('Draw section', $1, $2, now()) returning id`,
      [u.office, u.m1])
    await as(db, u.top, `select public.assign_task($1, $2)`, [t.id, u.m2])
    const [row] = await as(db, null, `select assignee_id, given_by from public.tasks where id = $1`, [t.id])
    expect(row).toEqual({ assignee_id: u.m2, given_by: u.top })
  })
  it('the other lower manager can edit a task they did not give (0016)', async () => {
    await as(db, u.office, `select public.tag_person($1, $2)`, [task, u.site])
    const [before] = await as<{ title: string }>(db, null, `select title from public.tasks where id = $1`, [task])
    await as(db, u.site, `update public.tasks set title = 'changed' where id = $1`, [task])
    await as(db, u.site, `update public.tasks set title = $2 where id = $1`, [task, before.title])
    await as(db, u.office, `select public.untag_person($1, $2)`, [task, u.site])
  })
  it('a member still cannot edit a task they were given', async () => {
    await expect(as(db, u.m1, `update public.tasks set title = 'changed' where id = $1`, [task]))
      .rejects.toThrow()
  })
  it('member cannot create a task for someone else', async () => {
    await expect(as(db, u.m1,
      `insert into public.tasks (title, created_by, assignee_id, due_at) values ('x', $1, $2, now())`, [u.m1, u.m2]))
      .rejects.toThrow(/members can only create tasks for themselves/)
  })
  it('member can create a task for themselves', async () => {
    const [t] = await as<{ id: string }>(db, u.m1,
      `insert into public.tasks (title, created_by, assignee_id) values ('Print A1 sheets', $1, $1) returning id`, [u.m1])
    expect(await see('m1', t.id)).toBe(true)
    expect(await see('office', t.id)).toBe(true) // every manager level sees it (0016)
    expect(await see('m2', t.id)).toBe(false)
    expect(await see('top', t.id)).toBe(true)
  })
  it('member cannot tag people', async () => {
    await expect(as(db, u.m1, `select public.tag_person($1, $2)`, [task, u.m2]))
      .rejects.toThrow(/only managers can tag/)
  })
  it('lower manager can tag on any task (0016)', async () => {
    await as(db, u.site, `select public.tag_person($1, $2)`, [task, u.m2])
    expect(await see('m2', task)).toBe(true)
    await as(db, u.site, `select public.untag_person($1, $2)`, [task, u.m2])
  })
})

describe('projects and history', () => {
  it('project visible through one tagged task', async () => {
    expect(await seeProject('m2', project)).toBe(false)
    await as(db, u.office, `select public.tag_person($1, $2)`, [task, u.m2])
    expect(await seeProject('m2', project)).toBe(true)
    await as(db, u.office, `select public.untag_person($1, $2)`, [task, u.m2])
    expect(await seeProject('m2', project)).toBe(false)
  })
  it('project lead sees the project', async () => {
    await as(db, u.office, `update public.projects set lead_id = $1 where id = $2`, [u.site, project])
    expect(await seeProject('site', project)).toBe(true)
  })
  it('tagging writes history', async () => {
    const rows = await as(db, u.admin,
      `select action from public.activity_log where task_id = $1 and action in ('tagged','untagged') order by id`, [task])
    expect(rows.map((r: any) => r.action)).toEqual(['tagged', 'untagged', 'tagged', 'untagged', 'tagged', 'untagged', 'tagged', 'untagged'])
  })
  it('people can be given team labels', async () => {
    const rows = await as(db, u.m1,
      `select l.name_en from public.profile_labels pl join public.labels l on l.id = pl.label_id where pl.profile_id = $1`, [u.m2])
    expect(rows).toEqual([{ name_en: 'Site' }])
  })
})
