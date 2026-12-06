import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

const file = path.resolve(__dirname, '../../supabase/one-off/2026-12-06-sow-projects-and-names.sql')
const sql = readFileSync(file, 'utf8')

let db: Db
let check: { projects_from_sow: number; still_to_add: string | null }[]

beforeAll(async () => {
  db = await freshDb()
  for (const [name, role] of [['mahmood', 'top_manager'], ['adel', 'manager'], ['reda', 'manager'], ['karrar', 'member'], ['laith', 'member']]) {
    await addUser(db, name, role)
  }
  await db.exec(sql)
  // Second run must change nothing (safe to paste twice); keep its result row.
  const res = await db.exec(sql)
  check = res[res.length - 1].rows as typeof check
})

describe('SOW one-off import', () => {
  it('adds the 66 active projects once', async () => {
    expect(Number(check[0].projects_from_sow)).toBe(66)
    const rows = await as(db, null, `select status::text, count(*)::int as n from public.projects group by 1 order by 1`)
    expect(rows).toEqual([{ status: 'active', n: 29 }, { status: 'on_hold', n: 16 }, { status: 'planning', n: 21 }])
  })

  it('maps type, pause date and pause note', async () => {
    const [p] = await as(db, null, `select type::text, status::text, paused_at::date::text as paused, pause_note
                                     from public.projects where code = '003-RES-KSH'`)
    expect(p).toEqual({ type: 'residential', status: 'on_hold', paused: '2026-11-10', pause_note: 'contract' })
    const services = await as(db, null, `select count(*)::int as n from public.projects where type = 'services'`)
    expect(services[0].n).toBeGreaterThan(0)
  })

  it('gives every imported project its first round', async () => {
    const rows = await as(db, null, `select count(*)::int as n from public.projects p
                                      where not exists (select 1 from public.project_rounds r where r.project_id = p.id)`)
    expect(rows[0].n).toBe(0)
  })

  it('sets full names by username and leaves others alone', async () => {
    const rows = await as(db, null, `select username, full_name from public.profiles order by username`)
    const by = Object.fromEntries(rows.map((r: any) => [r.username, r.full_name]))
    expect(by.mahmood).toBe('محمود حسن')
    expect(by.karrar).toBe('كرار عبد الوهاب')
    expect(by.reda).toBe('REDA')
  })

  it('lists who still needs an account', () => {
    const missing = (check[0].still_to_add ?? '').split('\n').map((l) => l.split(',')[0])
    expect(missing).toEqual(['ali', 'aws', 'mariam', 'mohammed', 'murtadha', 'mustafa', 'nawar', 'yasser'])
  })
})
