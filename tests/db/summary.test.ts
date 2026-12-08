import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

let db: Db
const u: Record<string, string> = {}
const ids: Record<string, string> = {}
// Tuesday 1 Dec 2026, 09:00 Baghdad.
const AT = '2026-12-01T06:00:00Z'

const summary = async (who: string, label: string | null = null) =>
  (await as<{ s: any }>(db, u[who], `select public.office_summary($1, $2::timestamptz) as s`, [label, AT]))[0].s
const give = async (key: string, to: string, due: string, extra: Record<string, unknown> = {}) => {
  const [t] = await as<{ id: string }>(db, u.office,
    `insert into public.tasks (title, created_by, assignee_id, due_at) values ($1, $2, $3, $4) returning id`, [key, u.office, u[to], due])
  ids[key] = t.id
  for (const [k, v] of Object.entries(extra)) await as(db, null, `update public.tasks set ${k} = $2 where id = $1`, [t.id, v])
  return t.id
}

beforeAll(async () => {
  db = await freshDb()
  u.admin = (await as<{ id: string }>(db, null,
    `insert into auth.users (email) values ('admin@cvi-tasks.local') returning id`))[0].id
  u.top = await addUser(db, 'top', 'top_manager')
  u.office = await addUser(db, 'mgr.office', 'manager', ['Office'])
  u.site = await addUser(db, 'mgr.site', 'manager', ['Site'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'sara', 'member', ['Site'])

  await give('late', 'm1', '2026-11-29T13:00:00Z')            // 2 days late (Sun 16:00 → Tue 09:00 = 1.7 → 2 days)
  await give('today', 'm1', '2026-12-01T13:00:00Z')
  await give('tomorrow', 'm2', '2026-12-02T13:00:00Z')
  await give('later', 'm2', '2026-12-09T13:00:00Z')
  await give('doneYesterday', 'm1', '2026-11-30T13:00:00Z', { status: 'done', completed_at: '2026-11-30T10:00:00Z' })
  // Every history row is dated by the real clock; pin them all in the past so "yesterday" is only the one we choose.
  await as(db, null, `update public.activity_log set created_at = '2026-11-20T08:00:00Z'`)
  await as(db, null, `update public.activity_log set created_at = '2026-11-30T08:00:00Z' where action = 'assigned' and task_id = $1`, [ids.doneYesterday])
  await as(db, u.m1, `select public.acknowledge_task($1)`, [ids.today])
})

describe('office summary', () => {
  it('summary late lists task 2 days late with days_late=2', async () => {
    const s = await summary('top')
    expect(s.late).toEqual([expect.objectContaining({ id: ids.late, assignee_id: u.m1, days_late: 2 })])
  })
  it('due soon covers today and tomorrow in Baghdad', async () => {
    const s = await summary('top')
    expect(s.due_soon.map((x: any) => x.id).sort()).toEqual([ids.today, ids.tomorrow].sort())
  })
  it('not opened lists tasks nobody tapped Got it on', async () => {
    const s = await summary('top')
    const notOpened = s.not_opened.map((x: any) => x.id)
    expect(notOpened).toContain(ids.late)
    expect(notOpened).not.toContain(ids.today)
  })
  it('lower manager summary covers the whole office, like the top manager (0016)', async () => {
    const s = await summary('site')
    const top = await summary('top')
    expect(s.late.map((x: any) => x.id)).toEqual(top.late.map((x: any) => x.id))
    expect(s.due_soon.map((x: any) => x.id)).toEqual(top.due_soon.map((x: any) => x.id))
  })
  it('label filter keeps tasks of that team', async () => {
    const [site] = await as<{ id: string }>(db, null, `select id from public.labels where kind = 'team' and name_en = 'Site'`)
    const s = await summary('top', site.id)
    expect(s.due_soon.map((x: any) => x.id)).toEqual([ids.tomorrow]) // sara is Site
    expect(s.late).toEqual([])
  })
  it('yesterday counts', async () => {
    const s = await summary('top')
    expect(s.yesterday).toEqual({ assigned: 1, finished: 1, late: 0 })
  })
  it('lists free people for managers', async () => {
    const s = await summary('top')
    expect(Array.isArray(s.free)).toBe(true)
    expect(s.open_requests).toBeUndefined() // requests were removed in 0013
  })
  it('members get a summary of their own work only', async () => {
    const s = await summary('m2')
    expect(s.free).toEqual([])
    expect(s.late).toEqual([])
  })
})

describe('activity', () => {
  it('activity of any task is visible to every manager, hidden from other members', async () => {
    const rows = await as(db, u.site, `select id from public.activity_log where task_id = $1`, [ids.late])
    expect(rows.length).toBeGreaterThan(0)
    expect(await as(db, u.m2, `select id from public.activity_log where task_id = $1`, [ids.late])).toHaveLength(0)
    expect((await as(db, u.top, `select id from public.activity_log where task_id = $1`, [ids.late])).length).toBeGreaterThan(0)
  })
})

describe('daily summary details (0013)', () => {
  it('workload: one row per person with open tasks, late tasks and the next task', async () => {
    const s = await summary('top')
    const karrar = s.workload.find((w: any) => w.profile_id === u.m1)
    expect(karrar).toMatchObject({ open: 2, late: 1, asked: false })
    expect(karrar.next.id).toBe(ids.late) // earliest deadline first
    const sara = s.workload.find((w: any) => w.profile_id === u.m2)
    expect(sara).toMatchObject({ open: 2, late: 0 })
  })
  it('workload shows who pressed "I have no work"', async () => {
    await as(db, u.m2, `select public.mark_me_free()`)
    const s = await summary('top')
    expect(s.workload.find((w: any) => w.profile_id === u.m2).asked).toBe(true)
  })
  it('finished yesterday lists the task and its doers', async () => {
    const s = await summary('top')
    expect(s.finished_yesterday.map((x: any) => x.id)).toEqual([ids.doneYesterday])
    expect(s.finished_yesterday[0].doers).toEqual([u.m1])
  })
  it('to_review lists work waiting for approval', async () => {
    await as(db, null, `update public.tasks set status = 'in_review' where id = $1`, [ids.today])
    const s = await summary('top')
    expect(s.to_review.map((x: any) => x.id)).toEqual([ids.today])
  })
  it('on a Saturday, "yesterday" is Thursday (Friday is skipped)', async () => {
    const [{ s }] = await as(db, u.top, `select public.office_summary(null, '2026-12-05T06:00:00Z'::timestamptz) as s`)
    // Thu 3 Dec: nothing finished, nothing assigned
    expect(s.yesterday).toEqual({ assigned: 0, finished: 0, late: expect.any(Number) })
  })
  it('members get no workload list', async () => {
    expect((await summary('m1')).workload).toEqual([])
  })
})
