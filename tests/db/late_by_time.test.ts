import { expect, test } from 'vitest'
import { addUser, as, freshDb } from './db'

test('project counts call a task late once its deadline time passes, not the next day', async () => {
  const db = await freshDb()
  const top = await addUser(db, 'mahmood', 'top_manager')
  await db.exec(`insert into public.projects (id, code, name, type, status) values ('00000000-0000-0000-0000-0000000000aa', '200-RES-LAT', 'Late', 'residential', 'active')`)
  await db.exec(`insert into public.tasks (title, project_id, status, due_at) values
    ('just passed', '00000000-0000-0000-0000-0000000000aa', 'todo', now() - interval '1 minute'),
    ('passed but finished', '00000000-0000-0000-0000-0000000000aa', 'done', now() - interval '1 minute'),
    ('in a while', '00000000-0000-0000-0000-0000000000aa', 'todo', now() + interval '1 minute')`)
  const rows = await as<{ total: number; late: number }>(db, top, `select total, late from public.project_task_counts()`)
  expect(rows).toEqual([{ total: 3, late: 1 }])
})
