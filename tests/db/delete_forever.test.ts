import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0030: the admin and the top manager can delete trashed work for good.
let db: Db
const u: Record<string, string> = {}

const newTask = async (title: string, extra = '', params: unknown[] = []) =>
  (await as<{ id: string }>(db, null, `insert into public.tasks (title, created_by ${extra ? ', ' + extra.split('=')[0] : ''})
     values ($1, $2 ${extra ? ', $3' : ''}) returning id`, [title, u.top, ...params]))[0].id
const exists = async (table: string, id: string) => (await as(db, null, `select 1 from public.${table} where id = $1`, [id])).length > 0
const trash = (table: string, id: string) => as(db, null, `update public.${table} set deleted_at = now() where id = $1`, [id])

beforeAll(async () => {
  db = await freshDb()
  u.top = await addUser(db, 'mahmood', 'top_manager')
  u.mgr = await addUser(db, 'adel', 'manager')
  u.member = await addUser(db, 'zaid', 'member')
})

describe('delete forever (0030)', () => {
  it('deletes a trashed task with its chat and files, and returns the file paths', async () => {
    const id = await newTask('old facade')
    const sub = await newTask('old facade part', 'parent_id=', [id])
    await as(db, null, `insert into public.comments (task_id, author_id, body) values ($1, $2, 'hi')`, [id, u.top])
    await as(db, null, `insert into public.attachments (task_id, path, name, uploaded_by) values ($1, $2, 'a.png', $3), ($4, $5, 'b.png', $3)`,
      [id, `${id}/a.png`, u.top, sub, `${sub}/b.png`])
    await trash('tasks', id)
    const [{ paths }] = await as(db, u.top, `select public.delete_forever(array[$1]::uuid[], null) as paths`, [id])
    expect([...paths].sort()).toEqual([`${id}/a.png`])
    expect(await exists('tasks', id)).toBe(false)
    // Its old sub-task stays, as a task of its own (0050).
    expect(await exists('tasks', sub)).toBe(true)
    expect((await as(db, null, `select 1 from public.comments where task_id = $1`, [id])).length).toBe(0)
  })

  it('leaves alone a task that is not in the trash', async () => {
    const id = await newTask('live task')
    await as(db, u.top, `select public.delete_forever(array[$1]::uuid[], null)`, [id])
    expect(await exists('tasks', id)).toBe(true)
  })

  it('a trashed project goes with all its tasks', async () => {
    const [p] = await as<{ id: string }>(db, u.top, `insert into public.projects (name, created_by, lead_id) values ('Old', $1, $1) returning id`, [u.top])
    const id = await newTask('in old project', 'project_id=', [p.id])
    await trash('projects', p.id)
    await as(db, u.top, `select public.delete_forever(null, array[$1]::uuid[])`, [p.id])
    expect(await exists('projects', p.id)).toBe(false)
    expect(await exists('tasks', id)).toBe(false)
  })

  it('members cannot delete for good; managers can (0033)', async () => {
    const id = await newTask('keep me')
    await trash('tasks', id)
    await expect(as(db, u.member, `select public.delete_forever(array[$1]::uuid[], null)`, [id])).rejects.toThrow(/admin or the top manager/)
    expect(await exists('tasks', id)).toBe(true)
    await as(db, u.mgr, `select public.delete_forever(array[$1]::uuid[], null)`, [id])
    expect(await exists('tasks', id)).toBe(false)
  })
})
