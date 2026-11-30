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
