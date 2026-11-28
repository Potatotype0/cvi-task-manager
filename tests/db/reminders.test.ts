import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// Calendar: Tue 1 Dec 2026 … Thu 3, Fri 4 (day off), Sat 5. Baghdad = UTC+3.
let db: Db
const u: Record<string, string> = {}

const due = (at: string) => as<{ user_id: string; task_id: string; kind: string }>(db, null, `select * from public.due_reminders($1::timestamptz)`, [at])
const queue = (at: string) => as(db, null, `select public.queue_reminders($1::timestamptz)`, [at])
const sent = (task: string, kind: string) =>
  as(db, null, `select user_id from public.notifications where task_id = $1 and kind = $2`, [task, kind])
const give = async (to: string, dueAt: string) =>
  (await as<{ id: string }>(db, u.office,
    `insert into public.tasks (title, created_by, assignee_id, due_at) values ('Sheet', $1, $2, $3) returning id`, [u.office, u[to], dueAt]))[0].id
const kindsFor = (rows: { task_id: string; kind: string; user_id: string }[], task: string, user: string) =>
  rows.filter((r) => r.task_id === task && r.user_id === user).map((r) => r.kind).sort()

beforeAll(async () => {
  db = await freshDb()
  u.admin = (await as<{ id: string }>(db, null,
    `insert into auth.users (email) values ('admin@cvi-tasks.local') returning id`))[0].id
  u.top = await addUser(db, 'top', 'top_manager')
  u.office = await addUser(db, 'mgr.office', 'manager', ['Office'])
  u.site = await addUser(db, 'mgr.site', 'manager', ['Site'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'sara', 'member', ['Site'])
  await as(db, null, `update public.labels set manager_id = $1 where name_en = 'Office'`, [u.office])
  await as(db, null, `update public.labels set manager_id = $1 where name_en = 'Site'`, [u.site])
})

describe('deadline reminders', () => {
  it('hour_before fires once in window', async () => {
    const t = await give('m1', '2026-12-01T13:00:00Z')
    expect(kindsFor(await due('2026-12-01T11:50:00Z'), t, u.m1)).not.toContain('hour_before')
    expect(kindsFor(await due('2026-12-01T12:10:00Z'), t, u.m1)).toContain('hour_before')
    await queue('2026-12-01T12:10:00Z')
    await queue('2026-12-01T12:25:00Z')
    expect(await sent(t, 'hour_before')).toHaveLength(1)
  })
  it('giver gets at_deadline', async () => {
    const t = await give('m1', '2026-12-01T10:00:00Z')
    const rows = await due('2026-12-01T10:05:00Z')
    expect(kindsFor(rows, t, u.m1)).toContain('at_deadline')
    expect(kindsFor(rows, t, u.office)).toContain('at_deadline')
  })
  it('nothing fires on Friday', async () => {
    await give('m1', '2026-11-30T13:00:00Z') // late since Monday
    expect(await due('2026-12-04T06:00:00Z')).toEqual([])
  })
  it('Saturday deadline sends day_before on Thursday 08:00', async () => {
    const t = await give('m2', '2026-12-05T13:00:00Z')
    expect(kindsFor(await due('2026-12-02T05:30:00Z'), t, u.m2)).not.toContain('day_before')
    expect(kindsFor(await due('2026-12-03T04:30:00Z'), t, u.m2)).not.toContain('day_before') // 07:30, too early
    expect(kindsFor(await due('2026-12-03T05:30:00Z'), t, u.m2)).toContain('day_before')
  })
  it('Friday at_deadline and late_daily send Saturday 08:00', async () => {
    const t = await give('m2', '2026-12-04T13:00:00Z')
    expect(kindsFor(await due('2026-12-05T04:00:00Z'), t, u.m2)).toEqual([]) // 07:00 Saturday
    expect(kindsFor(await due('2026-12-05T05:10:00Z'), t, u.m2)).toEqual(['at_deadline', 'late_daily'])
  })
  it('late_daily once per day', async () => {
    const t = await give('m1', '2026-11-29T13:00:00Z')
    await queue('2026-12-01T05:30:00Z')
    await queue('2026-12-01T07:00:00Z')
    expect(await sent(t, 'late_daily')).toHaveLength(2) // assignee + giver, once each
    await queue('2026-12-02T05:30:00Z')
    expect(await sent(t, 'late_daily')).toHaveLength(4)
  })
  it('done tasks get no reminders', async () => {
    const t = await give('m1', '2026-11-29T13:00:00Z')
    await as(db, null, `update public.tasks set approval_required = false, status = 'done' where id = $1`, [t])
    expect((await due('2026-12-01T05:30:00Z')).filter((r) => r.task_id === t)).toEqual([])
  })
})

describe('morning summary', () => {
  it('goes to managers once a day after 08:00, not on Friday', async () => {
    await queue('2026-12-02T05:05:00Z')
    await queue('2026-12-02T06:00:00Z')
    const rows = await as(db, null, `select distinct user_id from public.notifications where kind = 'morning'`)
    const ids = rows.map((r: any) => r.user_id).sort()
    expect(ids).toEqual([u.admin, u.top, u.office, u.site].sort())
  })
  it('morning summary for a lower manager uses their label', async () => {
    const rows = await as<{ user_id: string; detail: string }>(db, null,
      `select user_id, detail from public.notifications where kind = 'morning' and user_id in ($1, $2) order by created_at desc`, [u.site, u.top])
    const site = rows.find((r) => r.user_id === u.site)!.detail.split('|').map(Number)
    const top = rows.find((r) => r.user_id === u.top)!.detail.split('|').map(Number)
    expect(site[0]).toBeLessThan(top[0]) // fewer late tasks: only the Site team's
  })
})

describe('event notifications', () => {
  it('giving a task notifies the assignee', async () => {
    const t = await give('m2', '2026-12-10T13:00:00Z')
    expect((await sent(t, 'assigned')).map((r: any) => r.user_id)).toEqual([u.m2])
  })
  it('tagging notifies the tagged person', async () => {
    const t = await give('m2', '2026-12-10T13:00:00Z')
    await as(db, u.office, `select public.tag_person($1, $2)`, [t, u.m1])
    expect((await sent(t, 'tagged')).map((r: any) => r.user_id)).toEqual([u.m1])
  })
  it("I'm free tells the team manager and the top manager", async () => {
    await as(db, u.m2, `select public.mark_me_free()`)
    const rows = await as(db, null, `select user_id from public.notifications where kind = 'free' order by user_id`)
    expect(rows.map((r: any) => r.user_id).sort()).toEqual([u.site, u.top].sort())
  })
  it('a request notifies the receiver', async () => {
    await as(db, u.m1, `insert into public.requests (from_id, to_id, title, needed_by) values ($1, $2, 'Photos', now())`, [u.m1, u.m2])
    const rows = await as(db, null, `select user_id from public.notifications where kind = 'request'`)
    expect(rows.map((r: any) => r.user_id)).toEqual([u.m2])
  })
  it('people read only their own notifications', async () => {
    expect((await as(db, u.m1, `select distinct user_id from public.notifications`)).map((r: any) => r.user_id)).toEqual([u.m1])
  })
})

describe('devices', () => {
  it('saves a device for the signed-in person and moves it on a new sign-in', async () => {
    await as(db, u.m1, `select public.save_push_subscription('https://push.example/1', 'k', 'a', 'ar')`)
    await as(db, u.m2, `select public.save_push_subscription('https://push.example/1', 'k2', 'a2', 'en')`)
    const rows = await as(db, null, `select user_id, language from public.push_subscriptions where endpoint = 'https://push.example/1'`)
    expect(rows).toEqual([{ user_id: u.m2, language: 'en' }])
  })
  it('removes only your own device', async () => {
    await as(db, u.m1, `select public.delete_push_subscription('https://push.example/1')`)
    expect(await as(db, null, `select id from public.push_subscriptions`)).toHaveLength(1)
    await as(db, u.m2, `select public.delete_push_subscription('https://push.example/1')`)
    expect(await as(db, null, `select id from public.push_subscriptions`)).toHaveLength(0)
  })
})
