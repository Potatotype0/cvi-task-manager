import { gzipSync } from 'node:zlib'
import { beforeAll, describe, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// Capacity check (temporary): a busy office on a local database.
// 20 people, 130 projects, tasks with a description, 3 checklist items, 3 messages, a review.
let db: Db
const ids: string[] = []
let top = ''

/** The same shape the app's task list downloads (LIST_SELECT), as JSON text. */
const LIST_JSON = `
  select coalesce(json_agg(to_jsonb(t) || jsonb_build_object(
    'task_people', coalesce((select jsonb_agg(jsonb_build_object('user_id', p.user_id)) from public.task_people p where p.task_id = t.id), '[]'),
    'task_team', coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role)) from public.task_team m where m.task_id = t.id), '[]'),
    'checklist_items', coalesce((select jsonb_agg(jsonb_build_object('done', c.done)) from public.checklist_items c where c.task_id = t.id), '[]'),
    'comments', jsonb_build_array(jsonb_build_object('count', (select count(*) from public.comments c where c.task_id = t.id))),
    'attachments', jsonb_build_array(jsonb_build_object('count', (select count(*) from public.attachments a where a.task_id = t.id))),
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('decision', r.decision, 'created_at', r.created_at)) from public.reviews r where r.task_id = t.id), '[]')
  ) order by t.sort_order)::text, '[]') as j
  from public.tasks t where t.deleted_at is null`

/** What the all-projects list downloads since 0029: open work and the last 30 days of finished work. */
const CURRENT_JSON = LIST_JSON + ` and (t.status <> 'done' or t.completed_at is null or t.completed_at >= now() - interval '30 days')`

async function addTasks(n: number, startAt: number) {
  // Spread over the past year; ~85% finished, the rest open.
  await as(db, null, `
    insert into public.tasks (title, description, created_by, given_by, assignee_id, project_id, status, priority, due_at, created_at, sort_order)
    select 'Task ' || g || ' – drawing package revision',
           jsonb_build_object('type', 'doc', 'content', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'content',
             jsonb_build_array(jsonb_build_object('type', 'text', 'text', repeat('Update the sections and details as discussed on site. ', 6)))))),
           $1, $1, (array[${ids.map((i) => `'${i}'`).join(',')}]::uuid[])[1 + g % ${ids.length}],
           (select id from public.projects order by name offset (g % 130) limit 1),
           (case when g % 7 = 0 then 'in_progress' else 'done' end)::public.task_status, 'medium',
           now() - ((g % 365) || ' days')::interval + interval '3 days', now() - ((g % 365) || ' days')::interval, g
      from generate_series($2::int, $2::int + $3::int - 1) g`, [top, startAt, n])
  await as(db, null, `
    insert into public.checklist_items (task_id, text, done, position)
    select t.id, 'step ' || k, k < 3, k from public.tasks t, generate_series(1, 3) k
     where not exists (select 1 from public.checklist_items c where c.task_id = t.id)`)
  await as(db, null, `
    insert into public.comments (task_id, author_id, body)
    select t.id, t.assignee_id, 'Done, please check the folder #[plan.pdf]' from public.tasks t, generate_series(1, 3) k
     where not exists (select 1 from public.comments c where c.task_id = t.id)`)
  await as(db, null, `
    insert into public.reviews (task_id, reviewer_id, decision)
    select t.id, $1, 'approved' from public.tasks t where t.status = 'done'
       and not exists (select 1 from public.reviews r where r.task_id = t.id)`, [top])
  // Real offices finish old work: only the last month stays open. Finished two days after it was given.
  await as(db, null, `update public.tasks set status = 'done' where status <> 'done' and created_at < now() - interval '30 days'`)
  await as(db, null, `update public.tasks set completed_at = created_at + interval '2 days' where status = 'done'`)
}

async function measure(label: string) {
  const [{ n }] = await as<{ n: number }>(db, null, `select count(*)::int as n from public.tasks`)
  let t0 = performance.now()
  const [{ j }] = await as<{ j: string }>(db, null, LIST_JSON)
  const listMs = performance.now() - t0
  const raw = Buffer.byteLength(j)
  const gz = gzipSync(j).length
  t0 = performance.now()
  const [{ j: cur }] = await as<{ j: string }>(db, null, CURRENT_JSON)
  const curMs = performance.now() - t0
  const curN = (JSON.parse(cur) as unknown[]).length
  t0 = performance.now()
  await as(db, top, `select public.weekly_report(now())`)
  const weeklyMs = performance.now() - t0
  t0 = performance.now()
  await as(db, top, `select public.office_summary(null, now())`)
  const dailyMs = performance.now() - t0
  console.log(`CAPACITY ${label}: tasks=${n} list=${(raw / 1024).toFixed(0)}KB (gzip ${(gz / 1024).toFixed(0)}KB, ${(raw / n).toFixed(0)} B/task) listQuery=${listMs.toFixed(0)}ms | now: ${curN} tasks ${(Buffer.byteLength(cur) / 1024).toFixed(0)}KB (gzip ${(gzipSync(cur).length / 1024).toFixed(0)}KB) ${curMs.toFixed(0)}ms | weekly=${weeklyMs.toFixed(0)}ms daily=${dailyMs.toFixed(0)}ms`)
}

beforeAll(async () => {
  if (!process.env.CAPACITY) return
  db = await freshDb()
  top = await addUser(db, 'mahmood', 'top_manager')
  for (let i = 0; i < 20; i++) ids.push(await addUser(db, `staff${i}`, i < 3 ? 'manager' : 'member'))
  await as(db, null, `insert into public.projects (name, created_by, lead_id)
    select 'Project ' || lpad(g::text, 3, '0'), $1, $1 from generate_series(1, 130) g`, [top])
}, 600_000)

// A slow load check (minutes), not part of the normal run: CAPACITY=1 npx vitest run tests/db/zz_capacity.test.ts
describe.skipIf(!process.env.CAPACITY)('capacity', () => {
  it('grows with a year of work', async () => {
    let done = 0
    for (const [label, total] of [['3 months', 750], ['1 year', 3000], ['2 years', 6000]] as const) {
      await addTasks(total - done, done + 1)
      done = total
      await measure(label)
    }
  }, 900_000)
})
