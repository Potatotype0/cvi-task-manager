import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0023: the copy of the pCloud tree, readable inside the top folder only.
let db: Db
const u: Record<string, string> = {}

const item = (kind: string, id: number, parent: number | null, name: string, path: string, ext = '', size = 0) =>
  as(db, null, `insert into public.pcloud_items (kind, item_id, parent_id, name, path, ext, size) values ($1, $2, $3, $4, $5, $6, $7)`,
    [kind, id, parent, name, path, ext, size])

beforeAll(async () => {
  db = await freshDb()
  u.admin = await addUser(db, 'ali', 'admin')
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  await as(db, u.admin, `select public.admin_set_pcloud('tok-1234567890', 'api.pcloud.com')`)
  // / ─ Projects (1) ─ Meow City (2) ─ Plan.rvt ;  / ─ Accounts (9) ─ Salaries.xlsx ; / ─ Projects-old (8)
  await item('folder', 1, 0, 'Projects', '/Projects')
  await item('folder', 2, 1, 'Meow City', '/Projects/Meow City')
  await item('file', 100, 2, 'Plan.rvt', '/Projects/Meow City/Plan.rvt', 'rvt', 5000)
  await item('folder', 9, 0, 'Accounts', '/Accounts')
  await item('file', 101, 9, 'Salaries.xlsx', '/Accounts/Salaries.xlsx', 'xlsx', 10)
  await item('folder', 8, 0, 'Projects-old', '/Projects-old')
})

const names = (rows: { name: string }[]) => rows.map((r) => r.name).sort()

describe('the pCloud copy', () => {
  it('with the whole pCloud as top, everyone signed in sees everything', async () => {
    expect(await as(db, u.m1, `select name from public.pcloud_items`)).toHaveLength(6)
  })
  it('with a top folder, others see only inside it (not a folder that merely starts the same)', async () => {
    await as(db, u.admin, `select public.admin_set_pcloud_top(1, 'P:\\Projects', '/Projects')`)
    expect(names(await as(db, u.m1, `select name from public.pcloud_items`))).toEqual(['Meow City', 'Plan.rvt', 'Projects'])
  })
  it('the admin still sees all of it (to choose the top)', async () => {
    expect(await as(db, u.admin, `select name from public.pcloud_items`)).toHaveLength(6)
  })
  it('search by name and type works on the copy', async () => {
    const r = await as<{ name: string }>(db, u.m1, `select name from public.pcloud_items where name ilike '%plan%' and ext = any($1)`, [['rvt', 'rfa']])
    expect(names(r)).toEqual(['Plan.rvt'])
  })
  it('status tells where the top is and that nothing was indexed yet', async () => {
    const [s] = await as<{ top_cloud_path: string; indexed_at: string | null }>(db, u.m1, `select * from public.pcloud_status()`)
    expect(s.top_cloud_path).toBe('/Projects')
    expect(s.indexed_at).toBeNull()
  })
  it('nobody writes the copy from the app', async () => {
    await expect(as(db, u.admin, `insert into public.pcloud_items (kind, item_id, name, path) values ('file', 5, 'x', '/x')`)).rejects.toThrow(/permission denied/)
    await expect(as(db, u.m1, `delete from public.pcloud_items`)).rejects.toThrow(/permission denied/)
  })
  it('a top that is not known yet hides everything from others', async () => {
    await as(db, null, `update public.pcloud_config set top_cloud_path = null`)
    expect(await as(db, u.m1, `select name from public.pcloud_items`)).toHaveLength(0)
  })
  it('disconnecting forgets the copy', async () => {
    await as(db, u.admin, `select public.admin_disconnect_pcloud()`)
    expect(await as(db, null, `select 1 from public.pcloud_items`)).toHaveLength(0)
  })
})
