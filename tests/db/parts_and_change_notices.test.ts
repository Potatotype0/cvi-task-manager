import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0043: a part for each doer, and notices to the people doing a task when it changes.
let db: Db
const u: Record<string, string> = {}
let task: string

const notes = (user: string, kind: string) => as<{ detail: string }>(db, null,
  `select detail from public.notifications where user_id = $1 and kind = $2 order by created_at`, [user, kind])

beforeAll(async () => {
  db = await freshDb()
  u.boss = await addUser(db, 'adel', 'manager', ['Office'])
  u.a = await addUser(db, 'karrar', 'member', ['Office'])
  u.b = await addUser(db, 'hiba', 'member', ['Office'])
  u.c = await addUser(db, 'sara', 'member', ['Office'])
  task = (await as<{ id: string }>(db, u.boss,
    `insert into public.tasks (title, created_by, given_by, assignee_id, due_at, priority) values ('Facade | round 2', $1, $1, $2, now() + interval '5 days', 'medium') returning id`,
    [u.boss, u.a]))[0].id
  await as(db, u.boss, `select public.set_task_team($1, $2::uuid[], '{}'::uuid[])`, [task, [u.a, u.b]])
})

describe('a part for each doer', () => {
  it('is saved on the doer and the doer is told', async () => {
    await as(db, u.boss, `select public.set_task_parts($1, $2::jsonb)`, [task, JSON.stringify({ [u.a]: 'Elevations | north', [u.b]: '  Quantities  ' })])
    const rows = await as<{ user_id: string; part: string }>(db, null, `select user_id, part from public.task_team where task_id = $1 and role = 'doer'`, [task])
    expect(rows.find((r) => r.user_id === u.a)!.part).toBe('Elevations | north')
    expect(rows.find((r) => r.user_id === u.b)!.part).toBe('Quantities')
    expect((await notes(u.a, 'part'))[0].detail).toBe('adel|Facade / round 2|Elevations / north'.replace('adel', (await as<{ full_name: string }>(db, null, `select full_name from public.profiles where id = $1`, [u.boss]))[0].full_name))
  })

  it('an unchanged part does not notify again, an empty one clears it', async () => {
    await as(db, u.boss, `select public.set_task_parts($1, $2::jsonb)`, [task, JSON.stringify({ [u.a]: 'Elevations | north' })])
    expect(await notes(u.a, 'part')).toHaveLength(1)
    await as(db, u.boss, `select public.set_task_parts($1, $2::jsonb)`, [task, JSON.stringify({ [u.a]: '  ' })])
    const r = await as<{ part: string | null }>(db, null, `select part from public.task_team where task_id = $1 and user_id = $2 and role = 'doer'`, [task, u.a])
    expect(r[0].part).toBeNull()
  })

  it('creation can stay silent, and a doer cannot set parts', async () => {
    await as(db, u.boss, `select public.set_task_parts($1, $2::jsonb, false)`, [task, JSON.stringify({ [u.b]: 'Quantities and prices' })])
    expect(await notes(u.b, 'part')).toHaveLength(1) // only the first one
    await expect(as(db, u.a, `select public.set_task_parts($1, $2::jsonb)`, [task, JSON.stringify({ [u.b]: 'x' })])).rejects.toThrow(/owner or a manager/)
  })
})

describe('change notices', () => {
  it('a new deadline reaches the doers, not the person who moved it', async () => {
    await as(db, u.boss, `update public.tasks set due_at = now() + interval '9 days' where id = $1`, [task])
    expect(await notes(u.a, 'due_changed')).toHaveLength(1)
    expect(await notes(u.b, 'due_changed')).toHaveLength(1)
    expect(await notes(u.boss, 'due_changed')).toHaveLength(0)
    expect((await notes(u.a, 'due_changed'))[0].detail).toMatch(/\|Facade \/ round 2\|\d{4}-\d\d-\d\dT[\d:]+Z$/)
  })

  it('a new priority reaches the doers with the new priority', async () => {
    await as(db, u.boss, `update public.tasks set priority = 'urgent' where id = $1`, [task])
    expect((await notes(u.b, 'priority_changed'))[0].detail).toMatch(/\|urgent$/)
    expect(await notes(u.boss, 'priority_changed')).toHaveLength(0)
  })

  it('another edit changes nothing, and a finished task is quiet', async () => {
    await as(db, u.boss, `update public.tasks set title = 'Facade round 3' where id = $1`, [task])
    expect(await notes(u.a, 'due_changed')).toHaveLength(1)
    await as(db, null, `update public.tasks set status = 'done' where id = $1`, [task])
    await as(db, u.boss, `update public.tasks set priority = 'low' where id = $1`, [task])
    expect(await notes(u.a, 'priority_changed')).toHaveLength(1)
    await as(db, null, `update public.tasks set status = 'in_progress' where id = $1`, [task])
  })

  it('the others hear who was added, but not while a new task is being set up', async () => {
    expect(await notes(u.a, 'team_added')).toHaveLength(0) // the task is seconds old
    await as(db, null, `update public.tasks set created_at = now() - interval '1 day' where id = $1`, [task])
    await as(db, u.boss, `select public.set_task_team($1, $2::uuid[], '{}'::uuid[])`, [task, [u.a, u.b, u.c]])
    expect((await notes(u.a, 'team_added'))[0].detail).toMatch(/\|sara$/i)
    expect(await notes(u.b, 'team_added')).toHaveLength(1)
    expect(await notes(u.c, 'team_added')).toHaveLength(0) // the new person gets "assigned" instead
    expect(await notes(u.c, 'assigned')).toHaveLength(1)
  })
})
