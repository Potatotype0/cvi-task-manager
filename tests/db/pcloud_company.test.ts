import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0021: one company pCloud connection (key hidden from everyone) + pCloud files on tasks.
let db: Db
const u: Record<string, string> = {}
let task: string

beforeAll(async () => {
  db = await freshDb()
  u.admin = await addUser(db, 'ali', 'admin')
  u.office = await addUser(db, 'adel', 'manager', ['Office'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'laith', 'member', ['Office'])
  task = (await as<{ id: string }>(db, u.office,
    `insert into public.tasks (title, created_by, assignee_id, due_at) values ('Facade', $1, $2, now() + interval '3 days') returning id`,
    [u.office, u.m1]))[0].id
})

describe('company pCloud connection', () => {
  it('starts not connected', async () => {
    const [s] = await as<{ connected: boolean }>(db, u.m1, `select * from public.pcloud_status()`)
    expect(s.connected).toBe(false)
  })
  it('only the admin can connect', async () => {
    await expect(as(db, u.office, `select public.admin_set_pcloud('tok-1234567890', 'eapi.pcloud.com')`)).rejects.toThrow(/Admin only/)
    await as(db, u.admin, `select public.admin_set_pcloud('tok-1234567890', 'eapi.pcloud.com')`)
    const [s] = await as<{ connected: boolean; top_folder_id: string }>(db, u.m1, `select * from public.pcloud_status()`)
    expect(s.connected).toBe(true)
    expect(Number(s.top_folder_id)).toBe(0)
  })
  it('nobody can read the key from the app, admin included', async () => {
    for (const who of [u.admin, u.office, u.m1]) {
      await expect(as(db, who, `select token from public.pcloud_config`)).rejects.toThrow(/permission denied/)
    }
    // The server (Edge Function, service role) can.
    const [row] = await as<{ token: string; host: string }>(db, null, `select token, host from public.pcloud_config`)
    expect(row).toEqual({ token: 'tok-1234567890', host: 'eapi.pcloud.com' })
  })
  it('a strange host is refused', async () => {
    await expect(as(db, u.admin, `select public.admin_set_pcloud('tok-1234567890', 'evil.example.com')`)).rejects.toThrow(/check/)
  })
  it('the admin sets the top folder; everyone sees where it is', async () => {
    await expect(as(db, u.m1, `select public.admin_set_pcloud_top(55, 'P:\\Projects', '/Projects')`)).rejects.toThrow(/Admin only/)
    await as(db, u.admin, `select public.admin_set_pcloud_top(55, 'P:\\Projects', '/Projects')`)
    const [s] = await as<{ top_folder_id: string; top_path: string }>(db, u.m2, `select * from public.pcloud_status()`)
    expect(Number(s.top_folder_id)).toBe(55)
    expect(s.top_path).toBe('P:\\Projects')
  })
  it('connecting again replaces only the key: the top folder stays', async () => {
    await expect(as(db, u.office, `select public.admin_set_pcloud('new-1234567890', 'eapi.pcloud.com')`)).rejects.toThrow(/Admin only/)
    await as(db, u.admin, `select public.admin_set_pcloud('new-1234567890', 'eapi.pcloud.com')`)
    const [row] = await as<{ token: string; top_folder_id: string; top_path: string; top_cloud_path: string }>(db, null,
      `select token, top_folder_id, top_path, top_cloud_path from public.pcloud_config`)
    expect({ ...row, top_folder_id: Number(row.top_folder_id) })
      .toEqual({ token: 'new-1234567890', top_folder_id: 55, top_path: 'P:\\Projects', top_cloud_path: '/Projects' })
  })
  it('only the admin can disconnect', async () => {
    await expect(as(db, u.office, `select public.admin_disconnect_pcloud()`)).rejects.toThrow(/Admin only/)
    await as(db, u.admin, `select public.admin_disconnect_pcloud()`)
    const [s] = await as<{ connected: boolean }>(db, u.m1, `select * from public.pcloud_status()`)
    expect(s.connected).toBe(false)
  })
})

describe('pCloud files on a task', () => {
  const add = (who: string, fileId: number, name: string) => as(db, who,
    `insert into public.task_pcloud_files (task_id, file_id, name, path, ext, size) values ($1, $2, $3, 'P:\\Meow\\' || $3, 'rvt', 1000)`,
    [task, fileId, name])

  it('the giver adds several files', async () => {
    await add(u.office, 1, 'Central.rvt')
    await add(u.office, 2, 'Site.dwg')
    const rows = await as<{ name: string; added_by: string }>(db, u.office, `select name, added_by from public.task_pcloud_files where task_id = $1 order by name`, [task])
    expect(rows.map((r) => r.name)).toEqual(['Central.rvt', 'Site.dwg'])
    expect(rows[0].added_by).toBe(u.office)
  })
  it('the same file is not added twice', async () => {
    await expect(add(u.office, 1, 'Central.rvt')).rejects.toThrow(/duplicate|unique/)
  })
  it('the worker sees them but cannot add or remove', async () => {
    expect(await as(db, u.m1, `select 1 from public.task_pcloud_files where task_id = $1`, [task])).toHaveLength(2)
    await expect(add(u.m1, 3, 'Mine.pdf')).rejects.toThrow(/row-level security/)
    await as(db, u.m1, `delete from public.task_pcloud_files where task_id = $1`, [task])
    expect(await as(db, u.m1, `select 1 from public.task_pcloud_files where task_id = $1`, [task])).toHaveLength(2)
  })
  it('someone outside the task does not see them', async () => {
    expect(await as(db, u.m2, `select 1 from public.task_pcloud_files where task_id = $1`, [task])).toHaveLength(0)
  })
  it('the giver removes one', async () => {
    await as(db, u.office, `delete from public.task_pcloud_files where task_id = $1 and file_id = 2`, [task])
    expect(await as(db, u.m1, `select 1 from public.task_pcloud_files where task_id = $1`, [task])).toHaveLength(1)
  })
})
