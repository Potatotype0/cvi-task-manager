import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0054: a task an employee makes for himself is closed by a manager, like every other task.
let db: Db
const u: Record<string, string> = {}

type Row = { id: string; status: string; approval_required: boolean; reviewer_id: string | null }
const row = async (id: string) => (await as<Row>(db, null, `select id, status, approval_required, reviewer_id from public.tasks where id = $1`, [id]))[0]
const make = async (who: string, approval = false, reviewer: string | null = null) => (await as<Row>(db, who,
  `insert into public.tasks (title, created_by, assignee_id, approval_required, reviewer_id) values ('My own', $1, $1, $2, $3) returning id`, [who, approval, reviewer]))[0].id
const handIn = (who: string, task: string) => as(db, who, `select public.hand_in($1, null, '[]'::jsonb)`, [task])
const approve = (who: string, task: string) => as(db, who, `select public.review_task($1, 'approved', null, '{}'::uuid[])`, [task])

beforeAll(async () => {
  db = await freshDb()
  u.top = await addUser(db, 'mahmood', 'top_manager')
  u.adel = await addUser(db, 'adel', 'manager')
  u.reda = await addUser(db, 'reda', 'manager')
  u.inTeam = await addUser(db, 'aws', 'member')
  u.noTeam = await addUser(db, 'yasser', 'member')
  const [team] = await as<{ id: string }>(db, null,
    `insert into public.labels (kind, name_ar, name_en, manager_id) values ('team', 'فريق', 'Test team', $1) returning id`, [u.reda])
  await as(db, null, `delete from public.profile_labels where profile_id = $1`, [u.inTeam])
  await as(db, null, `insert into public.profile_labels (profile_id, label_id) values ($1, $2)`, [u.inTeam, team.id])
})

describe("an employee's own task (0054)", () => {
  it('needs approval even when the app asks for none, from the manager of his team', async () => {
    expect(await row(await make(u.inTeam))).toMatchObject({ approval_required: true, reviewer_id: u.reda })
  })
  it('goes to the head of section when he is in no team', async () => {
    expect(await row(await make(u.noTeam))).toMatchObject({ approval_required: true, reviewer_id: u.top })
  })
  it('keeps the manager he chose, but never himself', async () => {
    expect((await row(await make(u.inTeam, true, u.adel))).reviewer_id).toBe(u.adel)
    expect((await row(await make(u.inTeam, true, u.inTeam))).reviewer_id).toBe(u.reda)
  })
  it('waits for review after the hand-in, and the manager is told', async () => {
    const task = await make(u.inTeam)
    await handIn(u.inTeam, task)
    expect((await row(task)).status).toBe('in_review')
    expect(await as(db, null, `select 1 from public.notifications where user_id = $1 and task_id = $2 and kind = 'handed_in'`, [u.reda, task])).toHaveLength(1)
    await approve(u.adel, task) // any manager may approve
    expect((await row(task)).status).toBe('done')
  })
  it('he cannot close it himself in any way', async () => {
    const task = await make(u.inTeam)
    await expect(as(db, u.inTeam, `update public.tasks set status = 'done' where id = $1`, [task])).rejects.toThrow(/NEEDS_APPROVAL/)
    await expect(as(db, u.inTeam, `update public.tasks set approval_required = false where id = $1`, [task])).rejects.toThrow(/NEEDS_APPROVAL/)
    await handIn(u.inTeam, task)
    await expect(approve(u.inTeam, task)).rejects.toThrow(/NEEDS_APPROVAL/)
    await expect(as(db, u.inTeam, `insert into public.tasks (title, created_by, assignee_id, status) values ('x', $1, $1, 'done')`, [u.inTeam])).rejects.toThrow(/NEEDS_APPROVAL/)
    expect((await row(task)).status).toBe('in_review')
  })
  it('naming himself as reviewer later does not work either', async () => {
    const task = await make(u.inTeam)
    await as(db, u.inTeam, `update public.tasks set reviewer_id = $1 where id = $2`, [u.inTeam, task])
    expect((await row(task)).reviewer_id).toBe(u.reda)
  })
  it('he can still take it back, edit it and work on it', async () => {
    const task = await make(u.inTeam)
    await handIn(u.inTeam, task)
    await as(db, u.inTeam, `update public.tasks set status = 'in_progress' where id = $1`, [task])
    await as(db, u.inTeam, `update public.tasks set title = 'Renamed' where id = $1`, [task])
    expect((await row(task)).status).toBe('in_progress')
  })
})

describe('what stays the same (0054)', () => {
  it("a manager's own to-do still closes without approval", async () => {
    const task = await make(u.adel)
    expect((await row(task)).approval_required).toBe(false)
    await handIn(u.adel, task)
    expect((await row(task)).status).toBe('done')
  })
  it('a manager can still give work that needs no approval', async () => {
    const [{ id }] = await as<Row>(db, u.adel, `insert into public.tasks (title, created_by, assignee_id, approval_required, due_at)
      values ('Given', $1, $2, false, now() + interval '2 days') returning id`, [u.adel, u.inTeam])
    await handIn(u.inTeam, id)
    expect((await row(id)).status).toBe('done')
  })
})

describe('tasks made before 0054', () => {
  it('open ones start needing approval; finished ones and the managers\' stay as they are', async () => {
    const old = async (who: string, status: string) => (await as<Row>(db, null, `insert into public.tasks (title, created_by, given_by, assignee_id, approval_required, status)
      values ('Old', $1, $1, $1, false, $2) returning id`, [who, status]))[0].id
    const [open, done, managers] = [await old(u.inTeam, 'in_progress'), await old(u.inTeam, 'done'), await old(u.adel, 'todo')]
    const sql = readFileSync('supabase/migrations/0054_own_tasks_need_approval.sql', 'utf8')
    await db.exec(sql)
    await db.exec(sql) // safe to run again
    expect(await row(open)).toMatchObject({ approval_required: true, reviewer_id: u.reda, status: 'in_progress' })
    expect(await row(done)).toMatchObject({ approval_required: false, status: 'done' })
    expect(await row(managers)).toMatchObject({ approval_required: false })
  })
})
