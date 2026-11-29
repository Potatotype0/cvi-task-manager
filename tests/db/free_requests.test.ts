import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

let db: Db
const u: Record<string, string> = {}

const freeAt = async (who: string, at: string) =>
  (await as<{ profile_id: string; reason: string }>(db, u[who], `select * from public.free_people($1::timestamptz)`, [at]))
const give = (to: string, due: string) => as(db, u.office,
  `insert into public.tasks (title, created_by, assignee_id, due_at) values ('w', $1, $2, $3) returning id`, [u.office, u[to], due])

beforeAll(async () => {
  db = await freshDb()
  u.admin = (await as<{ id: string }>(db, null,
    `insert into auth.users (email) values ('admin@cvi-tasks.local') returning id`))[0].id
  u.top = await addUser(db, 'top', 'top_manager')
  u.office = await addUser(db, 'mgr.office', 'manager', ['Office'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'sara', 'member', ['Site'])
})

const NOW = '2026-12-01T06:00:00Z'

describe('free people', () => {
  it('nobody is listed as free automatically (0012: only "I have no work")', async () => {
    await give('m1', '2026-12-04T13:00:00Z')
    const free = await freeAt('office', NOW)
    expect(free.some((f) => f.profile_id === u.m1)).toBe(false)
  })
  it('member with task due tomorrow is not free', async () => {
    await give('m1', '2026-12-02T13:00:00Z')
    const free = await freeAt('office', NOW)
    expect(free.some((f) => f.profile_id === u.m1)).toBe(false)
  })
  it('a late open task also counts as work', async () => {
    await give('m2', '2026-11-28T13:00:00Z')
    expect((await freeAt('top', NOW)).some((f) => f.profile_id === u.m2)).toBe(false)
  })
  it("I'm free shows reason asked and clears when assigned", async () => {
    await as(db, u.m1, `select public.mark_me_free()`)
    expect((await freeAt('office', NOW)).find((f) => f.profile_id === u.m1)?.reason).toBe('asked')
    await give('m1', '2026-12-10T13:00:00Z')
    expect((await freeAt('office', NOW)).some((f) => f.profile_id === u.m1)).toBe(false)
  })
  it('does not list the admin or top manager', async () => {
    const ids = (await freeAt('top', NOW)).map((f) => f.profile_id)
    expect(ids).not.toContain(u.admin)
    expect(ids).not.toContain(u.top)
  })
  it('members cannot read free_people', async () => {
    expect(await freeAt('m1', NOW)).toHaveLength(0)
  })
})

describe('requests', () => {
  let req: string
  it('anyone sends a request with a needed-by date', async () => {
    const [r] = await as<{ id: string }>(db, u.m1,
      `insert into public.requests (from_id, to_id, title, note, needed_by)
       values ($1, $2, 'Site photos of block B', 'Before the client meeting', '2026-12-03T13:00:00Z') returning id`, [u.m1, u.m2])
    req = r.id
  })
  it('only sender, receiver and the top level see it', async () => {
    const seen = async (who: string) => (await as(db, u[who], `select id from public.requests where id = $1`, [req])).length
    expect(await seen('m1')).toBe(1)
    expect(await seen('m2')).toBe(1)
    expect(await seen('top')).toBe(1)
    expect(await seen('office')).toBe(0)
  })
  it('only receiver can accept', async () => {
    await expect(as(db, u.m1, `select public.accept_request($1)`, [req])).rejects.toThrow(/only the receiver/)
  })
  it('accept turns request into task for receiver', async () => {
    const [{ accept_request: taskId }] = await as(db, u.m2, `select public.accept_request($1)`, [req])
    const [t] = await as(db, u.m2, `select title, assignee_id, given_by, due_at from public.tasks where id = $1`, [taskId])
    expect(t.title).toBe('Site photos of block B')
    expect(t.assignee_id).toBe(u.m2)
    expect(t.given_by).toBe(u.m1)
    expect(new Date(t.due_at).toISOString()).toBe('2026-12-03T13:00:00.000Z')
    const [r] = await as(db, u.m1, `select status, task_id from public.requests where id = $1`, [req])
    expect(r).toEqual({ status: 'accepted', task_id: taskId })
    expect((await as(db, u.m1, `select id from public.tasks where id = $1`, [taskId])).length).toBe(1)
  })
  it('decline needs a reply', async () => {
    const [r] = await as<{ id: string }>(db, u.m2,
      `insert into public.requests (from_id, to_id, title, needed_by) values ($1, $2, 'Print A0', now()) returning id`, [u.m2, u.m1])
    await expect(as(db, u.m1, `select public.decline_request($1, '')`, [r.id])).rejects.toThrow(/COMMENT_REQUIRED/)
    await as(db, u.m1, `select public.decline_request($1, 'Printer broken until Sunday')`, [r.id])
    const [row] = await as(db, u.m2, `select status, reply from public.requests where id = $1`, [r.id])
    expect(row).toEqual({ status: 'declined', reply: 'Printer broken until Sunday' })
  })
  it('cannot send a request in someone else’s name', async () => {
    await expect(as(db, u.m1,
      `insert into public.requests (from_id, to_id, title, needed_by) values ($1, $2, 'x', now())`, [u.m2, u.m1]))
      .rejects.toThrow(/row-level security/)
  })
})
