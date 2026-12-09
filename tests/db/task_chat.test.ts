import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0026: chat in every task.
let db: Db
const u: Record<string, string> = {}
let task: string

const send = (who: string, body: string, extra: { reply?: string; mentions?: string[]; refs?: unknown[]; images?: string[] } = {}) =>
  as<{ id: string }>(db, who, `select public.send_message($1, $2, $3, $4::uuid[], $5::jsonb, $6::uuid[]) as id`,
    [task, body, extra.reply ?? null, extra.mentions ?? [], JSON.stringify(extra.refs ?? []), extra.images ?? []]).then((r) => r[0].id)
const upload = async (who: string, name: string) => (await as<{ id: string }>(db, who,
  `insert into public.attachments (task_id, path, name, mime, uploaded_by) values ($1, $2, $3, 'image/jpeg', $4) returning id`,
  [task, `${task}/${name}`, name, who]))[0].id

beforeAll(async () => {
  db = await freshDb()
  u.office = await addUser(db, 'adel', 'manager', ['Office'])
  u.m1 = await addUser(db, 'karrar', 'member', ['Office'])
  u.m2 = await addUser(db, 'hiba', 'member', ['Office'])
  u.other = await addUser(db, 'sami', 'member', ['Site'])
  task = (await as<{ id: string }>(db, u.office,
    `insert into public.tasks (title, created_by, assignee_id, due_at) values ('Facade', $1, $2, now() + interval '3 days') returning id`,
    [u.office, u.m1]))[0].id
})

describe('task chat', () => {
  it('sends a message with a file tag, and a reply that points at it', async () => {
    const first = await send(u.office, 'Check #[Ground floor.dwg]', { refs: [{ kind: 'pcloud', id: 8, name: 'Ground floor.dwg', path: 'P:\\x\\Ground floor.dwg' }] })
    const reply = await send(u.m1, 'On it', { reply: first })
    const rows = await as<{ id: string; parent_id: string | null; file_refs: { name: string }[] }>(db, u.office,
      `select id, parent_id, file_refs from public.comments where task_id = $1 order by created_at`, [task])
    expect(rows.find((r) => r.id === first)?.file_refs[0].name).toBe('Ground floor.dwg')
    expect(rows.find((r) => r.id === reply)?.parent_id).toBe(first)
  })

  it('a picture alone is a message; the picture is tied to it', async () => {
    const pic = await upload(u.m1, 'site.jpg')
    const id = await send(u.m1, '', { images: [pic] })
    const [a] = await as<{ comment_id: string }>(db, u.m1, `select comment_id from public.attachments where id = $1`, [pic])
    expect(a.comment_id).toBe(id)
  })

  it('refuses an empty message, and someone else\'s picture is not taken', async () => {
    await expect(send(u.m1, '   ')).rejects.toThrow(/EMPTY_MESSAGE/)
    const theirs = await upload(u.office, 'plan.jpg')
    await send(u.m1, 'look', { images: [theirs] })
    const [a] = await as<{ comment_id: string | null }>(db, u.office, `select comment_id from public.attachments where id = $1`, [theirs])
    expect(a.comment_id).toBeNull()
  })

  it('an @mention tells someone on the task, never yourself', async () => {
    await send(u.m1, 'please check @adel', { mentions: [u.office, u.m1] })
    const notes = await as<{ user_id: string; detail: string }>(db, null,
      `select user_id, detail from public.notifications where kind = 'mentioned'`)
    expect(notes.map((n) => n.user_id)).toEqual([u.office])
    expect(notes[0].detail.toLowerCase()).toBe('karrar|facade')
  })

  it('a member\'s mention of someone outside the task reaches no one', async () => {
    await send(u.m1, 'hi @sami', { mentions: [u.other] })
    const [n] = await as<{ n: number }>(db, null, `select count(*)::int as n from public.notifications where user_id = $1`, [u.other])
    expect(n.n).toBe(0)
    await expect(as(db, u.other, `select 1 from public.tasks where id = $1`, [task])).resolves.toHaveLength(0)
  })

  it('a manager\'s mention brings the person into the task', async () => {
    await send(u.office, 'hi @hiba', { mentions: [u.m2] })
    const [seen] = await as<{ n: number }>(db, u.m2, `select count(*)::int as n from public.comments where task_id = $1`, [task])
    expect(seen.n).toBeGreaterThan(0)
    const kinds = await as<{ kind: string }>(db, null, `select kind from public.notifications where user_id = $1`, [u.m2])
    expect(kinds.map((k) => k.kind)).toEqual(['tagged'])
  })

  it('someone who cannot see the task cannot write in it', async () => {
    await expect(send(u.other, 'hello')).rejects.toThrow(/Task not found/)
  })
})
