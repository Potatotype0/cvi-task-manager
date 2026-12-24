import { expect, it } from 'vitest'
import { addUser, as, freshDb } from './db'

// 0050: old sub-tasks are normal tasks.
it('an old sub-task counts in the project numbers, and outlives its parent when that is deleted for good', async () => {
  const db = await freshDb()
  const boss = await addUser(db, 'mahmood', 'top_manager')
  const [{ id: project }] = await as<{ id: string }>(db, null, `insert into public.projects (name, created_by) values ('KSH', $1) returning id`, [boss])
  const add = async (parent: string | null) => (await as<{ id: string }>(db, null,
    `insert into public.tasks (title, created_by, project_id, parent_id) values ('t', $1, $2, $3) returning id`, [boss, project, parent]))[0].id
  const parent = await add(null), sub = await add(parent)
  const total = async () => (await as<{ total: number }>(db, boss, `select total from public.project_task_counts() where project_id = $1`, [project]))[0].total
  expect(await total()).toBe(2)

  await as(db, null, `update public.tasks set deleted_at = now() - interval '31 days' where id = $1`, [parent])
  await as(db, boss, `select public.delete_forever(array[$1]::uuid[], null)`, [parent])
  expect(await as(db, boss, `select parent_id from public.tasks where id = $1`, [sub])).toEqual([{ parent_id: null }])
  expect(await total()).toBe(1)
})
