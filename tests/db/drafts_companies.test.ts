import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0034 upload limits, 0035 companies, 0036 drafts + presets, 0037 avatars.
let db: Db
const u: Record<string, string> = {}

beforeAll(async () => {
  db = await freshDb()
  u.admin = await addUser(db, 'sysadmin', 'admin')
  u.top = await addUser(db, 'mahmood', 'top_manager')
  u.adel = await addUser(db, 'adel', 'manager')
  u.zaid = await addUser(db, 'zaid', 'member')
  u.hiba = await addUser(db, 'hiba', 'member')
})

describe('upload limits (0034)', () => {
  it('the task buckets refuse files over 10 MB and storage_usage adds up the files', async () => {
    const [b] = await as(db, null, `select file_size_limit from storage.buckets where id = 'task-files'`)
    expect(Number(b.file_size_limit)).toBe(10 * 1024 * 1024)
    await as(db, null, `insert into storage.objects (bucket_id, name, metadata) values ('task-files', 'x/a.pdf', '{"size": 3000}'), ('task-files', 'x/b.pdf', '{"size": 2000}')`)
    const [r] = await as(db, u.zaid, `select * from public.storage_usage()`)
    expect(Number(r.used_bytes)).toBe(5000)
    expect(Number(r.limit_bytes)).toBe(1024 ** 3)
  })
})

describe('companies (0035)', () => {
  it('managers add companies, everyone reads them, members cannot add', async () => {
    await as(db, u.adel, `insert into public.companies (name) values ('Grand Aura')`)
    expect(await as(db, u.zaid, `select name from public.companies`)).toEqual([{ name: 'Grand Aura' }])
    await expect(as(db, u.zaid, `insert into public.companies (name) values ('Other')`)).rejects.toThrow(/row-level security/)
  })

  it('a task can belong to a company without a project', async () => {
    const [c] = await as<{ id: string }>(db, null, `select id from public.companies where name = 'Grand Aura'`)
    const [t] = await as<{ id: string }>(db, u.adel,
      `insert into public.tasks (title, created_by, assignee_id, due_at, company_id) values ('Brochure', $1, $2, now() + interval '3 days', $3) returning id`,
      [u.adel, u.zaid, c.id])
    expect((await as(db, u.zaid, `select company_id from public.tasks where id = $1`, [t.id]))[0].company_id).toBe(c.id)
  })

  it('every manager level can remove a company in use; its tasks, projects and drafts stay, and nobody is told', async () => {
    for (const who of [u.adel, u.top, u.admin]) {
      // Made by another manager than the one who removes it.
      const maker = who === u.adel ? u.top : u.adel
      const [c] = await as<{ id: string }>(db, maker, `insert into public.companies (name) values ($1) returning id`, [`Co ${who}`])
      const [p] = await as<{ id: string }>(db, maker, `insert into public.projects (name, company_id) values ($1, $2) returning id`, [`P ${who}`, c.id])
      const ids: string[] = []
      for (const title of ['a open', 'b done']) ids.push((await as<{ id: string }>(db, maker,
        `insert into public.tasks (title, created_by, assignee_id, due_at, company_id, project_id) values ($1, $2, $3, now() + interval '3 days', $4, $5) returning id`,
        [title, maker, u.zaid, c.id, p.id]))[0].id)
      await as(db, null, `update public.tasks set status = 'done' where id = $1`, [ids[1]])
      const [d] = await as<{ id: string }>(db, maker, `insert into public.task_drafts (title, company_id) values ('d', $1) returning id`, [c.id])
      const told = (await as(db, null, `select 1 from public.notifications`)).length

      await as(db, who, `delete from public.companies where id = $1`, [c.id])

      expect(await as(db, null, `select 1 from public.companies where id = $1`, [c.id])).toHaveLength(0)
      const tasks = await as(db, null, `select company_id, project_id, status from public.tasks where id = any($1) order by title`, [ids])
      expect(tasks.map((x) => [x.company_id, x.project_id])).toEqual([[null, p.id], [null, p.id]])
      expect(tasks[1].status).toBe('done')
      expect(await as(db, null, `select company_id from public.projects where id = $1`, [p.id])).toEqual([{ company_id: null }])
      expect(await as(db, null, `select company_id from public.task_drafts where id = $1`, [d.id])).toEqual([{ company_id: null }])
      expect(await as(db, null, `select 1 from public.notifications`)).toHaveLength(told)
      await as(db, maker, `delete from public.task_drafts where id = $1`, [d.id])
    }
  })

  it('a member cannot remove one, and two companies cannot share a name', async () => {
    await as(db, u.zaid, `delete from public.companies where name = 'Grand Aura'`)
    expect(await as(db, null, `select 1 from public.companies where name = 'Grand Aura'`)).toHaveLength(1)
    // The app reads this constraint name to say what is wrong (src/lib/errors.ts).
    await expect(as(db, u.adel, `insert into public.companies (name) values (' grand aura ')`)).rejects.toThrow(/companies_name_idx/)
  })
})

describe('drafts (0036)', () => {
  it('a draft is seen only by its maker and sends nothing', async () => {
    const before = (await as(db, null, `select 1 from public.notifications where user_id = $1`, [u.zaid])).length
    await as(db, u.adel, `insert into public.task_drafts (title, doers) values ('Plan A', $1)`, [[u.zaid]])
    expect(await as(db, u.adel, `select title from public.task_drafts`)).toHaveLength(1)
    expect(await as(db, u.top, `select title from public.task_drafts`)).toHaveLength(0)
    expect(await as(db, u.zaid, `select title from public.task_drafts`)).toHaveLength(0)
    expect(await as(db, null, `select 1 from public.notifications where user_id = $1`, [u.zaid])).toHaveLength(before)
  })

  it('publishing makes real tasks for the chosen people and deadline, and tells them', async () => {
    const [d1] = await as<{ id: string }>(db, u.adel, `insert into public.task_drafts (title, section) values ('Ground Floor', 'ARCHITECTURAL') returning id`)
    const [d2] = await as<{ id: string }>(db, u.adel, `insert into public.task_drafts (title, notes) values ('First Floor', 'use the new grid') returning id`)
    const [{ ids }] = await as<{ ids: string[] }>(db, u.adel,
      `select public.publish_drafts($1, $2, $3, now() + interval '4 days') as ids`, [[d1.id, d2.id], [u.zaid, u.hiba], [u.adel]])
    expect(ids).toHaveLength(2)
    const tasks = await as(db, u.zaid, `select title, assignee_id, created_by, description is not null as has_notes from public.tasks where id = any($1) order by title`, [ids])
    expect(tasks.map((x) => x.title)).toEqual(['ARCHITECTURAL · Ground Floor', 'First Floor'])
    expect(tasks.every((x) => x.assignee_id === u.zaid && x.created_by === u.adel)).toBe(true)
    expect(tasks.map((x) => x.has_notes)).toEqual([false, true])
    const team = await as(db, null, `select user_id, role from public.task_team where task_id = $1`, [ids[0]])
    expect(team).toEqual(expect.arrayContaining([{ user_id: u.hiba, role: 'doer' }, { user_id: u.adel, role: 'owner' }]))
    expect((await as(db, null, `select 1 from public.notifications where user_id = $1 and kind = 'assigned'`, [u.zaid])).length).toBeGreaterThan(0)
    expect(await as(db, u.adel, `select 1 from public.task_drafts where id = any($1)`, [[d1.id, d2.id]])).toHaveLength(0)
  })

  it("nobody publishes someone else's draft; a deadline is still needed for someone else", async () => {
    const [d] = await as<{ id: string }>(db, u.adel, `insert into public.task_drafts (title, doers) values ('No date', $1) returning id`, [[u.zaid]])
    const [{ ids }] = await as<{ ids: string[] }>(db, u.top, `select public.publish_drafts($1) as ids`, [[d.id]])
    expect(ids).toEqual([])
    await expect(as(db, u.adel, `select public.publish_drafts($1)`, [[d.id]])).rejects.toThrow(/DEADLINE_REQUIRED/)
  })

  it('a member cannot publish work for someone else', async () => {
    const [d] = await as<{ id: string }>(db, u.zaid, `insert into public.task_drafts (title) values ('mine') returning id`)
    await expect(as(db, u.zaid, `select public.publish_drafts($1, $2, null, now() + interval '1 day')`, [[d.id], [u.hiba]])).rejects.toThrow(/members can only/)
    const [{ ids }] = await as<{ ids: string[] }>(db, u.zaid, `select public.publish_drafts($1, $2) as ids`, [[d.id], [u.zaid]])
    expect(ids).toHaveLength(1)
  })
})

describe('presets (0036)', () => {
  it('the villa drawing list is there; managers edit presets, members only read', async () => {
    const [p] = await as(db, u.zaid, `select name, jsonb_array_length(items) as n from public.task_presets`)
    expect(p.n).toBe(44)
    await as(db, u.top, `insert into public.task_presets (name, items) values ('Brochure', '[{"section":"Design","sub":"","title":"Cover","doers":[]}]')`)
    await expect(as(db, u.zaid, `insert into public.task_presets (name) values ('x')`)).rejects.toThrow(/row-level security/)
  })
})

describe('avatars (0037)', () => {
  it('a person sets their own picture; the admin sets anyone; others cannot', async () => {
    await as(db, u.zaid, `select public.set_avatar($1, $2)`, [u.zaid, `${u.zaid}/1.jpg`])
    await as(db, u.admin, `select public.set_avatar($1, $2)`, [u.hiba, `${u.hiba}/2.jpg`])
    await expect(as(db, u.zaid, `select public.set_avatar($1, $2)`, [u.hiba, `${u.hiba}/3.jpg`])).rejects.toThrow(/Only the person/)
    await expect(as(db, u.zaid, `select public.set_avatar($1, $2)`, [u.zaid, `${u.hiba}/3.jpg`])).rejects.toThrow(/Only the person/)
    const rows = await as(db, null, `select id, avatar_path from public.profiles where id in ($1, $2) order by username`, [u.hiba, u.zaid])
    expect(rows.map((r) => r.avatar_path)).toEqual([`${u.hiba}/2.jpg`, `${u.zaid}/1.jpg`])
  })
})

describe('a task written but not given is kept as a draft by itself', () => {
  it('sent twice it is one draft, private to who wrote it', async () => {
    const db = await freshDb()
    const [mine, other] = [await addUser(db, 'writer', 'member'), await addUser(db, 'boss2', 'manager')]
    const id = '00000000-0000-4000-8000-000000000054'
    const send = (who: string, title: string) => as(db, who, `insert into public.task_drafts (id, title, notes, position, doers) values ($1, $2, 'n', 1, $3) on conflict (id) do nothing`, [id, title, [mine]])
    await send(mine, 'Unsent')
    await send(mine, 'Unsent again')
    expect(await as(db, mine, `select title, created_by from public.task_drafts`)).toEqual([{ title: 'Unsent', created_by: mine }])
    expect(await as(db, other, `select 1 from public.task_drafts`)).toHaveLength(0)
    // The rest of the window is kept with it (0055), for the writer only.
    await as(db, other, `update public.task_drafts set form = '{"subject":"theirs"}' where id = $1`, [id])
    await as(db, mine, `update public.task_drafts set form = coalesce(form, '{"subject":"mine"}') where id = $1`, [id])
    expect((await as<{ form: { subject: string } }>(db, mine, `select form from public.task_drafts`))[0].form).toEqual({ subject: 'mine' })
  })
})
