import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, asAnon, freshDb, type Db } from './db'

// Findings of the final review, each pinned by a test.
let db: Db
const u: Record<string, string> = {}
let task: string
let project: string

const give = async (title: string, p: string | null = null, due = "now() + interval '3 days'") =>
  (await as<{ id: string }>(db, u.office,
    `insert into public.tasks (title, project_id, created_by, assignee_id, due_at) values ($1, $2, $3, $4, ${due}) returning id`,
    [title, p, u.office, u.m1]))[0].id

beforeAll(async () => {
  db = await freshDb()
  u.admin = (await as<{ id: string }>(db, null,
    `insert into auth.users (email) values ('admin@cvi-tasks.local') returning id`))[0].id
  u.top = await addUser(db, 'top', 'top_manager')
  u.office = await addUser(db, 'mgr.office', 'manager', ['Office'])
  u.site = await addUser(db, 'mgr.site', 'manager', ['Site'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'sara', 'member', ['Site'])
  const [p] = await as<{ id: string }>(db, u.office,
    `insert into public.projects (name, created_by, lead_id) values ('Hilla', $1, $1) returning id`, [u.office])
  project = p.id
  task = await give('Needs approval', project)
})

describe('1. outsiders and members cannot run internal functions', () => {
  const internal = [
    [`select public.review_task($1, 'approved')`, 'task'],
    [`select public.queue_reminders(now() + interval '30 days')`, null],
    [`select * from public.due_reminders(now())`, null],
    [`select public.purge_trash()`, null],
    [`select public.notify($1, 'free', null, 'FAKE')`, 'user'],
    [`select public.accept_request($1)`, 'task'],
    [`select public.tag_person($1, $1)`, 'task'],
  ] as const
  for (const [sql, arg] of internal) {
    it(`anon is refused: ${sql.slice(7, 40)}`, async () => {
      const params = arg === 'task' ? [task] : arg === 'user' ? [u.top] : []
      await expect(asAnon(db, sql, params)).rejects.toThrow(/permission denied/)
    })
  }
  it('anon reads no tables', async () => {
    await expect(asAnon(db, `select * from public.tasks`)).rejects.toThrow(/permission denied/)
  })
  it('a member cannot queue fake pushes or fake history', async () => {
    await expect(as(db, u.m1, `select public.notify($1, 'free', null, 'FAKE')`, [u.top])).rejects.toThrow(/permission denied/)
    await expect(as(db, u.m1, `select public.notify_event($1, 'free', 'FAKE', '/')`, [u.top])).rejects.toThrow(/permission denied/)
    await expect(as(db, u.m1, `select public.project_log($1, 'project_closed')`, [project])).rejects.toThrow(/permission denied/)
    await expect(as(db, u.m1, `select public.queue_reminders(now())`)).rejects.toThrow(/permission denied/)
  })
  it('the app’s own calls still work for signed-in people', async () => {
    await as(db, u.m1, `select public.acknowledge_task($1)`, [task])
    await as(db, u.m1, `select public.mark_me_free()`)
    expect((await as(db, u.office, `select public.office_summary(null, now()) as s`))[0].s).toHaveProperty('late')
  })
})

describe('2. open tasks left in a closed round stop nagging', () => {
  let leftover: string
  let p2: string
  beforeAll(async () => {
    const [p] = await as<{ id: string }>(db, u.office,
      `insert into public.projects (name, created_by, lead_id) values ('Closed one', $1, $1) returning id`, [u.office])
    p2 = p.id
    leftover = await give('Left open', p2, "now() - interval '3 days'")
    await as(db, u.office, `select public.close_project($1, 'Handed over')`, [p2])
  })
  it('no reminders', async () => {
    const rows = await as(db, null, `select * from public.due_reminders(now() + interval '1 day')`)
    expect(rows.filter((r: any) => r.task_id === leftover)).toEqual([])
  })
  it('not in the summary late list', async () => {
    const [{ s }] = await as(db, u.top, `select public.office_summary(null, now()) as s`)
    expect(s.late.map((x: any) => x.id)).not.toContain(leftover)
  })
  it('does not keep the assignee from showing as free', async () => {
    const n = await as(db, null, `select count(*)::int as n from public.tasks where assignee_id = $1 and status <> 'done' and deleted_at is null`, [u.m1])
    expect(n[0].n).toBeGreaterThan(0)
    await as(db, null, `update public.tasks set deleted_at = now() where assignee_id = $1 and id <> $2`, [u.m1, leftover])
    await as(db, null, `update public.profiles set free_since = null where id = $1`, [u.m1])
    // 0012: free = asked only; the open-work check behind reminders still skips closed rounds.
    const [w] = await as(db, null, `select public.has_open_work($1, now()) as busy`, [u.m1])
    expect(w.busy).toBe(false)
    await as(db, null, `update public.tasks set deleted_at = null where assignee_id = $1`, [u.m1])
  })
})

describe('3. "Got it" and rounds cannot be faked', () => {
  it('nobody sets acknowledged_at directly, not even the giver', async () => {
    const t = await give('Fresh')
    await as(db, u.office, `select public.tag_person($1, $2)`, [t, u.m2])
    await expect(as(db, u.m2, `update public.tasks set acknowledged_at = now() where id = $1`, [t])).rejects.toThrow(/Got it/)
    await expect(as(db, u.office, `update public.tasks set acknowledged_at = now() where id = $1`, [t])).rejects.toThrow(/Got it/)
  })
  it('round_id follows the project and cannot be moved by hand', async () => {
    const t = await give('Round test', project)
    const [r] = await as(db, null, `select round_id from public.tasks where id = $1`, [t])
    await as(db, u.office, `update public.tasks set round_id = null where id = $1`, [t])
    const [after] = await as(db, null, `select round_id from public.tasks where id = $1`, [t])
    expect(after.round_id).toBe(r.round_id)
  })
})

describe('4. queued work on a trashed task is refused', () => {
  let t: string
  let item: string
  beforeAll(async () => {
    t = await give('Trashed later')
    await as(db, u.office, `update public.tasks set required_deliverables = '{link}' where id = $1`, [t])
    item = (await as<{ id: string }>(db, u.office, `insert into public.checklist_items (task_id, text) values ($1, 'step') returning id`, [t]))[0].id
    await as(db, u.office, `update public.tasks set deleted_at = now() where id = $1`, [t])
  })
  it('checklist tick changes nothing', async () => {
    const rows = await as(db, u.m1, `update public.checklist_items set done = true where id = $1 returning id`, [item])
    expect(rows).toHaveLength(0)
  })
  it('hand-ins and files are refused', async () => {
    await expect(as(db, u.m1, `insert into public.task_deliverables (task_id, kind, link) values ($1, 'link', 'x')`, [t]))
      .rejects.toThrow(/row-level security/)
    await expect(as(db, u.m1, `insert into public.attachments (task_id, path, name) values ($1, $2, 'a.jpg')`, [t, `${t}/a.jpg`]))
      .rejects.toThrow(/row-level security/)
  })
  it('comments are refused', async () => {
    await expect(as(db, u.m1, `insert into public.comments (task_id, author_id, body) values ($1, $2, 'hi')`, [t, u.m1]))
      .rejects.toThrow(/row-level security/)
  })
})

describe('5. managers restore from the trash', () => {
  it('a lower manager restores a task someone else gave', async () => {
    const t = await give('Given by office')
    await as(db, u.office, `select public.tag_person($1, $2)`, [t, u.site])
    await as(db, u.office, `update public.tasks set deleted_at = now() where id = $1`, [t])
    const rows = await as(db, u.site, `update public.tasks set deleted_at = null where id = $1 returning id`, [t])
    expect(rows).toHaveLength(1)
  })
  it('a member cannot restore', async () => {
    const t = await give('Member try')
    await as(db, u.office, `update public.tasks set deleted_at = now() where id = $1`, [t])
    await expect(as(db, u.m1, `update public.tasks set deleted_at = null where id = $1`, [t])).rejects.toThrow(/Only the task owner or a manager/)
  })
})
