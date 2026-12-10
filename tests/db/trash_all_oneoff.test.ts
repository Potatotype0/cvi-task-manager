import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { addUser, as, freshDb } from './db'

// supabase/one-off/2026-12-10-trash-all-tasks.sql: every task to the trash, nothing deleted, no alerts.
it('the trash-all script moves every task to the trash without notifying anyone', async () => {
  const db = await freshDb()
  const top = await addUser(db, 'mahmood', 'top_manager')
  const zaid = await addUser(db, 'zaid', 'member')
  await as(db, null, `insert into public.tasks (title, created_by, given_by, assignee_id, due_at) values ('a', $1, $1, $2, now() + interval '2 days'), ('b', $1, $1, $2, now() + interval '3 days')`, [top, zaid])
  const [{ n: before }] = await as(db, null, `select count(*)::int as n from public.notifications`)
  // Run whole, as the SQL editor does (several statements, as the database owner).
  await db.exec(readFileSync('supabase/one-off/2026-12-10-trash-all-tasks.sql', 'utf8'))
  const [{ left, trashed }] = await as(db, null,
    `select count(*) filter (where deleted_at is null)::int as left, count(*) filter (where deleted_at is not null)::int as trashed from public.tasks`)
  expect(left).toBe(0)
  expect(trashed).toBe(2)
  const [{ n: after }] = await as(db, null, `select count(*)::int as n from public.notifications`)
  expect(after).toBe(before)
})
