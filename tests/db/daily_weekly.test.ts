import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0012: more file types, free = asked only, weekly office report, Thursday push.
let db: Db
const u: Record<string, string> = {}
// Thursday 2026-12-03, 15:00 Baghdad = 12:00 UTC. Week = Sat 11-28 … Thu 12-03.
const THU_PM = "'2026-12-03T12:00:00Z'::timestamptz"

beforeAll(async () => {
  db = await freshDb()
  u.admin = (await as<{ id: string }>(db, null, `insert into auth.users (email) values ('admin@cvi-tasks.local') returning id`))[0].id
  u.top = await addUser(db, 'mahmood', 'top_manager')
  u.office = await addUser(db, 'adel', 'manager', ['Office'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'laith', 'member', ['Office'])
  const [p] = await as<{ id: string }>(db, u.office, `insert into public.projects (name, created_by, lead_id) values ('Hilla', $1, $1) returning id`, [u.office])
  u.project = p.id
  // This week: one finished on time, one finished late, one still open and late.
  await as(db, null, `insert into public.tasks (title, created_by, given_by, assignee_id, project_id, status, due_at, completed_at, created_at) values
    ('on time', $1, $1, $2, $3, 'done', '2026-12-02T13:00:00Z', '2026-12-01T09:00:00Z', '2026-11-29T09:00:00Z'),
    ('late done', $1, $1, $2, $3, 'done', '2026-11-30T13:00:00Z', '2026-12-02T09:00:00Z', '2026-11-29T09:00:00Z'),
    ('still late', $1, $1, $2, $3, 'in_progress', '2026-12-01T13:00:00Z', null, '2026-11-30T09:00:00Z'),
    ('last week', $1, $1, $2, null, 'done', '2026-11-26T13:00:00Z', '2026-11-25T09:00:00Z', '2026-11-24T09:00:00Z')`,
    [u.office, u.m1, u.project])
  // The database stamps completed_at itself on insert; set the real dates afterwards.
  await as(db, null, `update public.tasks set completed_at = v.c::timestamptz from (values
    ('on time', '2026-12-01T09:00:00Z'), ('late done', '2026-12-02T09:00:00Z'), ('last week', '2026-11-25T09:00:00Z')) v(t, c)
    where title = v.t`)
})

describe('file types', () => {
  it('accepts AutoCAD, images and videos', async () => {
    const [r] = await as(db, u.office, `insert into public.tasks (title, created_by, required_file_types)
      values ('types', $1, array['autocad','image','video','revit']) returning required_file_types`, [u.office])
    expect(r.required_file_types).toEqual(['autocad', 'image', 'video', 'revit'])
    await as(db, null, `delete from public.tasks where title = 'types'`) // keep the weekly counts clean
  })
})

describe('big files as a link', () => {
  it('a pCloud link counts as the handed-in file', async () => {
    const [t] = await as<{ id: string }>(db, u.office, `insert into public.tasks (title, created_by, assignee_id, due_at, required_deliverables, approval_required)
      values ('rvt', $1, $2, now() + interval '2 days', array['file'], false) returning id`, [u.office, u.m1])
    await as(db, u.m1, `insert into public.task_deliverables (task_id, kind, link, created_by) values ($1, 'file', 'https://u.pcloud.link/x', $2)`, [t.id, u.m1])
    await as(db, u.m1, `update public.tasks set status = 'done' where id = $1`, [t.id])
    await as(db, null, `delete from public.tasks where id = $1`, [t.id])
  })
  it('an empty file hand-in is still refused', async () => {
    const [t] = await as<{ id: string }>(db, null, `select id from public.tasks limit 1`)
    await expect(as(db, null, `insert into public.task_deliverables (task_id, kind) values ($1, 'file')`, [t.id])).rejects.toThrow()
  })
})

describe('free people = only those who asked', () => {
  it('someone with no tasks is not listed until they press the button', async () => {
    let free = (await as(db, u.office, `select profile_id from public.free_people(now())`)).map((r: any) => r.profile_id)
    expect(free).not.toContain(u.m2)
    await as(db, u.m2, `select public.mark_me_free()`)
    free = (await as(db, u.office, `select profile_id, reason from public.free_people(now())`))
    expect(free).toEqual([{ profile_id: u.m2, reason: 'asked' }])
  })
})

describe('weekly office report', () => {
  it('counts the whole office for the week', async () => {
    const [{ r }] = await as(db, u.top, `select public.weekly_report(${THU_PM}) as r`)
    expect(r.week_start).toBe('2026-11-28')
    expect(r.week_end).toBe('2026-12-03')
    expect(r.finished).toBe(2)
    expect(r.finished_on_time).toBe(1)
    expect(r.finished_late).toBe(1)
    expect(r.late_now).toBe(1)
    expect(r.new).toBe(3)
    expect(r.last_week).toEqual({ finished: 1, new: 1 })
    const hilla = r.projects.find((p: any) => p.name === 'Hilla')
    expect(hilla).toMatchObject({ done: 2, total: 3, done_this_week: 2, late: 1 })
  })
  it('members cannot read it', async () => {
    await expect(as(db, u.m1, `select public.weekly_report(now())`)).rejects.toThrow(/managers only/)
  })
})

describe('weekly report for managers (0028)', () => {
  beforeAll(async () => {
    const [n] = await as<{ id: string }>(db, u.office, `insert into public.projects (name, created_by, lead_id) values ('Najaf', $1, $1) returning id`, [u.office])
    await as(db, u.office, `insert into public.projects (name, created_by, lead_id) values ('Empty', $1, $1)`, [u.office])
    // Waiting for review (not late), and one due next week; made long ago so the week's "new" stays the same.
    await as(db, null, `insert into public.tasks (title, created_by, given_by, assignee_id, reviewer_id, project_id, status, due_at, created_at) values
      ('to review', $1, $1, $2, $1, $3, 'in_review', '2026-12-04T10:00:00Z', '2026-11-01T09:00:00Z'),
      ('next week', $1, $1, $4, null, $3, 'todo', '2026-12-07T10:00:00Z', '2026-11-01T09:00:00Z')`,
      [u.office, u.m1, n.id, u.m2])
    const [late] = await as<{ id: string }>(db, null, `select id from public.tasks where title = 'still late'`)
    await as(db, null, `insert into public.extension_requests (task_id, requested_by, new_due_at, reason) values ($1, $2, '2026-12-06T10:00:00Z', 'site visit moved')`, [late.id, u.m1])
  })

  it('lists what needs a decision, what was finished and what is next', async () => {
    const [{ r }] = await as(db, u.top, `select public.weekly_report(${THU_PM}) as r`)
    expect(r.late_list.map((x: any) => x.title)).toEqual(['still late'])
    expect(r.late_list[0]).toMatchObject({ project: 'Hilla', who: 'KARRAR' })
    expect(r.waiting_list).toHaveLength(1)
    expect(r.waiting_list[0]).toMatchObject({ title: 'to review', project: 'Najaf', who: 'KARRAR', reviewer: 'ADEL' })
    expect(r.extension_list[0]).toMatchObject({ title: 'still late', who: 'KARRAR', reason: 'site visit moved' })
    expect(r.done_list.map((x: any) => [x.title, x.on_time])).toEqual([['late done', false], ['on time', true]])
    expect(r.next_list.map((x: any) => x.title)).toEqual(['next week'])
    expect(r.waiting_now).toBe(1)
    expect(r.next_week).toBe(1)
  })

  it('shows only projects with work, the one with late work first', async () => {
    const [{ r }] = await as(db, u.top, `select public.weekly_report(${THU_PM}) as r`)
    expect(r.projects.map((p: any) => p.name)).toEqual(['Hilla', 'Najaf'])
    expect(r.projects[1]).toMatchObject({ open: 2, done_this_week: 0, late: 0 })
  })
})

describe('notifications', () => {
  it('Thursday afternoon sends the weekly report to every manager level, once', async () => {
    await as(db, null, `select public.queue_reminders(${THU_PM})`)
    await as(db, null, `select public.queue_reminders(${THU_PM})`)
    const rows = await as(db, null, `select user_id, detail, url from public.notifications where kind = 'weekly'`)
    expect(rows.map((x: any) => x.user_id).sort()).toEqual([u.admin, u.top, u.office].sort())
    expect(rows[0].url).toBe('/weekly')
    expect(rows[0].detail).toBe('2|1|3') // finished | late now | new
  })
  it('the top manager’s morning summary opens the daily page; a lower manager’s the summary', async () => {
    const rows = await as(db, null, `select user_id, url from public.notifications where kind = 'morning'`)
    expect(rows.find((x: any) => x.user_id === u.top)?.url).toBe('/daily')
    expect(rows.find((x: any) => x.user_id === u.office)?.url).toBe('/summary')
  })
  it('no weekly report on Thursday morning', async () => {
    const db2 = await freshDb()
    await addUser(db2, 'mahmood', 'top_manager')
    await as(db2, null, `select public.queue_reminders('2026-12-03T06:00:00Z'::timestamptz)`)
    expect(await as(db2, null, `select 1 from public.notifications where kind = 'weekly'`)).toHaveLength(0)
  })
})

describe('project task counts (0029)', () => {
  const counts = async (who: string) => {
    const rows = await as<{ name: string; total: number; done: number }>(db, who,
      `select p.name, c.total, c.done from public.project_task_counts() c join public.projects p on p.id = c.project_id order by p.name`)
    return Object.fromEntries(rows.map((r) => [r.name, [r.total, r.done]]))
  }
  it('counts every main task of each project, finished ones too', async () => {
    const c = await counts(u.top)
    expect(c.Hilla).toEqual([3, 2])
    expect(c.Najaf).toEqual([2, 0])
    expect(c.Empty).toBeUndefined()
  })
  it('a member gets counts only of the tasks they may see', async () => {
    const all = await counts(u.top)
    const mine = await counts(u.m2)
    for (const [name, [total]] of Object.entries(mine)) expect(total).toBeLessThanOrEqual(all[name][0])
  })
})
