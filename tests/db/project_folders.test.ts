import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0053: folders made for new projects. The server writes them; the managers read them.
let db: Db
const u: Record<string, string> = {}
const make = (number: number, state = 'running', kind = 'small') => as<{ id: string }>(db, null,
  `insert into public.project_folders (kind, number, section, code, full_name, folder_name, parent_id, parent_path, state)
   values ($1, $2, 'residential', 'ABC', 'Test', 'x', 5, '/CVI', $3) returning id`, [kind, number, state])

beforeAll(async () => {
  db = await freshDb()
  u.boss = await addUser(db, 'adel', 'manager')
  u.m1 = await addUser(db, 'karrar', 'member')
})

describe('folders of new projects', () => {
  it('managers read them, members see none, and nobody writes from the app', async () => {
    await make(1, 'ready')
    expect(await as(db, u.boss, `select id from public.project_folders`)).toHaveLength(1)
    expect(await as(db, u.m1, `select id from public.project_folders`)).toHaveLength(0)
    for (const sql of [`insert into public.project_folders (kind, number, section, full_name, folder_name, parent_id, parent_path) values ('big', 9, 'x', 'x', 'x', 1, 'x')`,
      `update public.project_folders set state = 'cancelled'`, `delete from public.project_folders`]) {
      await expect(as(db, u.boss, sql)).rejects.toThrow(/permission denied/)
    }
  })
  it('two people cannot take one number at once; a component or a finished one is not in the way', async () => {
    await make(116)
    await expect(make(116)).rejects.toThrow(/project_folders_number_idx/)
    await make(116, 'running', 'component')
    await make(1)
    await make(116, 'cancelled')
  })
  it('deleting the project for good leaves the record', async () => {
    const [p] = await as<{ id: string }>(db, u.boss, `insert into public.projects (name) values ('Gone') returning id`)
    const [f] = await make(200, 'ready')
    await as(db, null, `update public.project_folders set project_id = $1 where id = $2`, [p.id, f.id])
    await as(db, null, `delete from public.projects where id = $1`, [p.id])
    expect(await as(db, null, `select project_id from public.project_folders where id = $1`, [f.id])).toEqual([{ project_id: null }])
  })
  it('the migration can run twice', async () => {
    const { readFileSync } = await import('node:fs')
    await db.exec(readFileSync('supabase/migrations/0053_project_folders.sql', 'utf8'))
  })
})
