import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0033: Mahmood (top_manager), Adel and Reda (manager) never get "you don't have access"
// for the work of running tasks, projects and teams.
let db: Db
const u: Record<string, string> = {}

const newTask = async (by: string, title: string, assignee: string | null = null) =>
  (await as<{ id: string }>(db, by,
    `insert into public.tasks (title, created_by, assignee_id, due_at, approval_required)
     values ($1, $2, $3, now() + interval '2 days', true) returning id`, [title, by, assignee]))[0].id

beforeAll(async () => {
  db = await freshDb()
  u.admin = await addUser(db, 'sysadmin', 'admin')
  u.top = await addUser(db, 'mahmood', 'top_manager')
  u.adel = await addUser(db, 'adel', 'manager')
  u.reda = await addUser(db, 'reda', 'manager')
  u.zaid = await addUser(db, 'zaid', 'member')
})

describe('managers have full access (0033)', () => {
  it('Mahmood makes a task, gives it to Adel and puts himself in charge', async () => {
    const id = await newTask(u.top, 'top task', u.adel)
    await as(db, u.top, `select public.set_task_team($1, $2, $3)`, [id, [u.adel, u.zaid], [u.top]])
    const team = await as<{ user_id: string; role: string }>(db, null, `select user_id, role from public.task_team where task_id = $1`, [id])
    expect(team).toEqual(expect.arrayContaining([{ user_id: u.top, role: 'owner' }, { user_id: u.zaid, role: 'doer' }]))
  })

  it('Adel gives a task to Mahmood and to Reda, with Mahmood in charge', async () => {
    const id = await newTask(u.adel, 'adel task', u.top)
    await as(db, u.adel, `select public.set_task_team($1, $2, $3)`, [id, [u.top, u.reda], [u.top, u.adel]])
    const n = await as<{ n: number }>(db, null, `select count(*)::int as n from public.task_team where task_id = $1`, [id])
    expect(n[0].n).toBe(4)
  })

  it('Reda edits, reviews and comments on a task Adel gave', async () => {
    const id = await newTask(u.adel, 'site check', u.zaid)
    await as(db, u.reda, `update public.tasks set title = 'site check 2', due_at = now() + interval '3 days' where id = $1`, [id])
    await as(db, u.reda, `insert into public.checklist_items (task_id, text, position) values ($1, 'step', 0)`, [id])
    await as(db, u.reda, `select public.send_message($1, 'hello')`, [id])
    await as(db, u.reda, `select public.tag_person($1, $2)`, [id, u.top])
  })

  it('Mahmood and Adel decide a time request on a task someone else gave', async () => {
    const id = await newTask(u.reda, 'needs time', u.zaid)
    const [req] = await as<{ id: string }>(db, u.zaid, `select public.request_extension($1, now() + interval '5 days', 'more') as id`, [id])
    await as(db, u.adel, `select public.decide_extension($1, true)`, [req.id])
  })

  it('managers make and run projects, and undo a close', async () => {
    const [p] = await as<{ id: string }>(db, u.top, `insert into public.projects (name, created_by) values ('Tower', $1) returning id`, [u.top])
    await as(db, u.adel, `insert into public.project_phases (project_id, name_ar, name_en, position) values ($1, 'فكرة', 'Concept', 0)`, [p.id])
    await as(db, u.reda, `select public.close_project($1, 'done')`, [p.id])
    await as(db, u.top, `select public.undo_close_project($1)`, [p.id])
  })

  it("Mahmood adds a member to Reda's Site team; Adel still cannot", async () => {
    const [lab] = await as<{ id: string }>(db, null, `select id from public.labels where kind = 'team' and name_en = 'Site'`)
    await as(db, null, `update public.labels set manager_id = $1 where id = $2`, [u.reda, lab.id])
    await expect(as(db, u.adel, `insert into public.profile_labels (profile_id, label_id) values ($1, $2)`, [u.zaid, lab.id])).rejects.toThrow(/row-level security/)
    await as(db, u.top, `insert into public.profile_labels (profile_id, label_id) values ($1, $2)`, [u.zaid, lab.id])
    expect(await as(db, null, `select 1 from public.profile_labels where profile_id = $1 and label_id = $2`, [u.zaid, lab.id])).toHaveLength(1)
  })

  it('a mention of a manager in the chat reaches them', async () => {
    const id = await newTask(u.zaid, 'my own', u.zaid)
    await as(db, u.zaid, `select public.send_message($1, 'look', null, $2)`, [id, [u.reda]])
    expect(await as(db, null, `select 1 from public.comment_mentions where task_id = $1 and user_id = $2`, [id, u.reda])).toHaveLength(1)
  })

  it('Adel deletes for good from the trash', async () => {
    const id = await newTask(u.adel, 'to trash', u.zaid)
    await as(db, u.adel, `update public.tasks set deleted_at = now() where id = $1`, [id])
    await as(db, u.adel, `select public.delete_forever($1, '{}')`, [[id]])
    expect(await as(db, null, `select 1 from public.tasks where id = $1`, [id])).toHaveLength(0)
  })

  it('a member still cannot give tasks to others or put people in charge', async () => {
    await expect(newTask(u.zaid, 'nope', u.reda)).rejects.toThrow(/members can only/)
    const id = await newTask(u.zaid, 'mine', u.zaid)
    await expect(as(db, u.zaid, `select public.set_task_team($1, $2, $3)`, [id, [u.zaid], [u.zaid]])).rejects.toThrow()
  })
})
