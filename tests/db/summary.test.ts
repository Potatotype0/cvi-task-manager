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
  it('lower manager summary excludes untagged tasks', async () => {
    const s = await summary('site')
    expect(s.late).toEqual([])
    expect(s.due_soon).toEqual([])
    await as(db, u.office, `select public.tag_person($1, $2)`, [ids.tomorrow, u.site])
    expect((await summary('site')).due_soon.map((x: any) => x.id)).toEqual([ids.tomorrow])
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
  it('lists free people for managers and open requests', async () => {
    await as(db, u.m2, `insert into public.requests (from_id, to_id, title, needed_by) values ($1, $2, 'Photos', now())`, [u.m2, u.top])
    const s = await summary('top')
    expect(s.open_requests).toHaveLength(1)
    expect(Array.isArray(s.free)).toBe(true)
  })
  it('members get a summary of their own work only', async () => {
    const s = await summary('m2')
    expect(s.free).toEqual([])
    expect(s.late).toEqual([])
  })
})

describe('activity', () => {
  it('activity hidden for untagged task', async () => {
    const rows = await as(db, u.site, `select id from public.activity_log where task_id = $1`, [ids.late])
    expect(rows).toHaveLength(0)
    expect((await as(db, u.top, `select id from public.activity_log where task_id = $1`, [ids.late])).length).toBeGreaterThan(0)
  })
})
