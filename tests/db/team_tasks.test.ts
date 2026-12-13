import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0011: several doers (المكلَّفون) and people in charge (المسؤولون) on one shared task.
let db: Db
const u: Record<string, string> = {}

const newTask = async (title: string, approval = true) =>
  (await as<{ id: string }>(db, u.office,
    `insert into public.tasks (title, created_by, assignee_id, due_at, approval_required)
     values ($1, $2, $3, now() + interval '3 days', $4) returning id`, [title, u.office, u.m1, approval]))[0].id
const setTeam = (who: string, task: string, doers: string[], owners: string[]) =>
  as(db, who, `select public.set_task_team($1, $2::uuid[], $3::uuid[])`, [task, doers, owners])
const team = async (task: string) =>
  (await as<{ user_id: string; role: string }>(db, null,
    `select user_id, role from public.task_team where task_id = $1 order by role, user_id`, [task]))

beforeAll(async () => {
  db = await freshDb()
  u.top = await addUser(db, 'mahmood', 'top_manager')
  u.office = await addUser(db, 'adel', 'manager', ['Office'])
  u.site = await addUser(db, 'reda', 'manager', ['Site'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'laith', 'member', ['Office'])
  u.m3 = await addUser(db, 'nawar', 'member', ['Site'])
})

describe('setting the team', () => {
  it('the first doer joins the team by itself when the task is made', async () => {
    const t = await newTask('first doer')
    expect(await team(t)).toEqual([{ user_id: u.m1, role: 'doer' }])
  })

  it('the giver sets several doers and both managers in charge', async () => {
    const t = await newTask('shared')
    await setTeam(u.office, t, [u.m2, u.m1], [u.site, u.office])
    const rows = await team(t)
    expect(rows.filter((r) => r.role === 'doer').map((r) => r.user_id).sort()).toEqual([u.m1, u.m2].sort())
    expect(rows.filter((r) => r.role === 'owner').map((r) => r.user_id).sort()).toEqual([u.office, u.site].sort())
    const [row] = await as(db, null, `select assignee_id, reviewer_id from public.tasks where id = $1`, [t])
    expect(row.assignee_id).toBe(u.m2)   // first doer chosen
    expect(row.reviewer_id).toBe(u.site) // first person in charge chosen
  })

  it('only managers can be in charge', async () => {
    const t = await newTask('bad owner')
    await expect(setTeam(u.office, t, [u.m1], [u.m2])).rejects.toThrow(/only managers/)
  })

  it('the top manager can be in charge too (0033)', async () => {
    const t = await newTask('top in charge')
    await setTeam(u.office, t, [u.m1], [u.top])
  })

  it('a doer cannot change the team', async () => {
    const t = await newTask('locked')
    await expect(setTeam(u.m1, t, [u.m1, u.m2], [])).rejects.toThrow(/task owner/)
  })

  it('removing a doer takes them off', async () => {
    const t = await newTask('shrink')
    await setTeam(u.office, t, [u.m1, u.m2], [])
    await setTeam(u.office, t, [u.m2], [])
    expect((await team(t)).map((r) => r.user_id)).toEqual([u.m2])
  })

  it('a member making their own task cannot add others as doers', async () => {
    const [t] = await as<{ id: string }>(db, u.m1,
      `insert into public.tasks (title, created_by, assignee_id) values ('mine', $1, $1) returning id`, [u.m1])
    await expect(setTeam(u.m1, t.id, [u.m1, u.m2], [u.office])).rejects.toThrow(/themselves/)
    await setTeam(u.m1, t.id, [u.m1], [u.office])
    expect((await team(t.id)).find((r) => r.role === 'owner')?.user_id).toBe(u.office)
  })
})

describe('every doer works the task', () => {
  let t: string
  beforeAll(async () => {
    t = await newTask('work together')
    await setTeam(u.office, t, [u.m1, u.m2], [u.office, u.site])
  })

  it('the second doer sees it and can move it', async () => {
    expect(await as(db, u.m2, `select id from public.tasks where id = $1`, [t])).toHaveLength(1)
    await as(db, u.m2, `update public.tasks set status = 'in_progress' where id = $1`, [t])
  })

  it('the second doer can say Got it, hand in and ask for time', async () => {
    await as(db, u.m2, `select public.acknowledge_task($1)`, [t])
    await as(db, u.m2, `insert into public.task_deliverables (task_id, kind, answer, created_by) values ($1, 'answer', 'done', $2)`, [t, u.m2])
    await as(db, u.m2, `select public.request_extension($1, now() + interval '5 days', 'need a day')`, [t])
  })

  it('someone not on the team cannot see it', async () => {
    expect(await as(db, u.m3, `select id from public.tasks where id = $1`, [t])).toHaveLength(0)
  })

  it('either person in charge can approve it', async () => {
    await as(db, u.m2, `update public.tasks set status = 'in_review' where id = $1`, [t])
    // Reda is the second owner here (reviewer_id is Adel), and still approves.
    await as(db, u.site, `select public.review_task($1, 'approved')`, [t])
    const [row] = await as(db, null, `select status from public.tasks where id = $1`, [t])
    expect(row.status).toBe('done')
  })

  it('both doers hear the approval', async () => {
    const rows = await as(db, null,
      `select user_id from public.notifications where task_id = $1 and kind = 'approved'`, [t])
    expect(rows.map((r: any) => r.user_id).sort()).toEqual([u.m1, u.m2].sort())
  })
})

describe('notifications, free people, summary', () => {
  it('every added doer is told, people in charge get a tag note', async () => {
    const t = await newTask('tell them')
    await setTeam(u.office, t, [u.m1, u.m3], [u.site])
    const rows = await as(db, null, `select user_id, kind from public.notifications where task_id = $1 order by kind`, [t])
    expect(rows).toEqual(expect.arrayContaining([
      { user_id: u.m1, kind: 'assigned' }, { user_id: u.m3, kind: 'assigned' }, { user_id: u.site, kind: 'tagged' },
    ]))
    expect(rows.filter((r: any) => r.user_id === u.m1)).toHaveLength(1) // not told twice
  })

  it('a second doer with work due is not listed as free', async () => {
    const t = (await as<{ id: string }>(db, u.office,
      `insert into public.tasks (title, created_by, assignee_id, due_at) values ('tomorrow', $1, $2, now() + interval '1 day') returning id`,
      [u.office, u.m1]))[0].id
    await setTeam(u.office, t, [u.m1, u.m3], [])
    const free = await as(db, u.office, `select profile_id from public.free_people(now())`)
    expect(free.map((r: any) => r.profile_id)).not.toContain(u.m3)
  })

  it('reminders go to every doer', async () => {
    const t = (await as<{ id: string }>(db, u.office,
      `insert into public.tasks (title, created_by, assignee_id, due_at) values ('soon', $1, $2, now() + interval '30 minutes') returning id`,
      [u.office, u.m1]))[0].id
    await setTeam(u.office, t, [u.m1, u.m2], [])
    const rows = await as(db, null, `select user_id from public.due_reminders(now()) where task_id = $1 and kind = 'hour_before'`, [t])
    const isFriday = new Date(Date.now() + 3 * 3600_000).getUTCDay() === 5
    if (!isFriday) expect(rows.map((r: any) => r.user_id).sort()).toEqual([u.m1, u.m2].sort())
  })

  it('the summary lists all doers of a late task', async () => {
    const t = (await as<{ id: string }>(db, u.office,
      `insert into public.tasks (title, created_by, assignee_id, due_at) values ('late one', $1, $2, now() - interval '2 days') returning id`,
      [u.office, u.m1]))[0].id
    await setTeam(u.office, t, [u.m1, u.m2], [])
    const [{ s }] = await as(db, u.top, `select public.office_summary(null, now()) as s`)
    const late = s.late.find((x: any) => x.id === t)
    expect(late.doers.sort()).toEqual([u.m1, u.m2].sort())
  })
})

describe('file types to hand in', () => {
  it('stores the chosen types and refuses unknown ones', async () => {
    const [ok] = await as(db, u.office,
      `insert into public.tasks (title, created_by, required_file_types) values ('files', $1, array['revit','pdf']) returning required_file_types`, [u.office])
    expect(ok.required_file_types).toEqual(['revit', 'pdf'])
    await expect(as(db, u.office,
      `insert into public.tasks (title, created_by, required_file_types) values ('bad', $1, array['zip'])`, [u.office])).rejects.toThrow()
  })

  it('a doer cannot change the file types', async () => {
    const t = await newTask('types')
    await expect(as(db, u.m1, `update public.tasks set required_file_types = array['pdf'] where id = $1`, [t])).rejects.toThrow(/task owner/)
  })
})
