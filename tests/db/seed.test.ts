import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { as, freshDb } from './db'

it('staging seed creates 9 people, 5 projects and 67 tasks, and can run twice', async () => {
  const db = await freshDb()
  const seed = readFileSync(path.resolve(__dirname, '../../supabase/seed/staging-seed.sql'), 'utf8')
  await db.exec(seed)
  await db.exec(seed)
  const [c] = await as(db, null, `select (select count(*) from public.profiles)::int as people,
    (select count(*) from public.projects)::int as projects, (select count(*) from public.tasks)::int as tasks,
    (select count(*) from public.project_phases)::int as phases`)
  expect(c).toEqual({ people: 9, projects: 5, tasks: 67, phases: 35 })
  const [life] = await as(db, null, `select (select count(*) from public.projects where status = 'on_hold' and pause_note is not null)::int as paused,
    (select count(*) from public.projects where status = 'completed')::int as closed, (select count(*) from public.requests)::int as requests`)
  expect(life).toEqual({ paused: 1, closed: 1, requests: 2 })

  const names = (await as<{ username: string }>(db, null, `select username from public.profiles order by username`)).map((r) => r.username)
  expect(names).toEqual(['adel', 'admin', 'aws', 'karrar', 'laith', 'mahmood', 'nawar', 'reda', 'yasser'])

  // A member sees only tasks they do or are tagged on.
  const [karrar] = await as<{ id: string }>(db, null, `select id from public.profiles where username = 'karrar'`)
  const mine = await as(db, karrar.id, `select t.id from public.tasks t`)
  const assigned = await as(db, null,
    `select id from public.tasks where assignee_id = $1
     union select task_id from public.task_people where user_id = $1`, [karrar.id])
  expect(mine.length).toBe(assigned.length)
  expect(mine.length).toBeGreaterThan(0)
  expect(mine.length).toBeLessThan(67)
})
