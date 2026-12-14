import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { freshDb } from './db'

const root = path.resolve(__dirname, '../..')

it('the restore file gives every login a profile and puts the 66 projects back, twice safely', async () => {
  const db = await freshDb()
  await db.exec(`alter table auth.users disable trigger on_auth_user_created`)
  for (const u of ['admin', 'mahmood', 'adel', 'reda', 'ali', 'newperson']) {
    await db.query(`insert into auth.users (email) values ($1)`, [`${u}@cvi-tasks.local`]).catch(() => {}) // some already exist
  }
  // The wipe left logins without profiles.
  await db.exec(`delete from public.profiles`)
  const sql = readFileSync(path.join(root, 'supabase/one-off/2026-12-14-restore-after-wipe.sql'), 'utf8')
  await db.exec(sql)
  await db.exec(sql)
  const people = (await db.query<{ username: string; role: string; full_name: string }>(`select username, role, full_name from public.profiles order by username`)).rows
  expect(people.find((p) => p.username === 'mahmood')).toMatchObject({ role: 'top_manager', full_name: 'محمود حسن' })
  expect(people.find((p) => p.username === 'reda')?.role).toBe('manager')
  expect(people.find((p) => p.username === 'admin')?.role).toBe('admin')
  expect(people.find((p) => p.username === 'newperson')).toMatchObject({ role: 'member', full_name: 'newperson' })
  const n = (await db.query<{ n: number }>(`select count(*)::int as n from public.projects where code ~ '^[0-9]{3}-[A-Z]{3}-'`)).rows[0].n
  expect(n).toBe(66)
  const lead = (await db.query<{ u: string }>(`select p.username as u from public.labels l join public.profiles p on p.id = l.manager_id where l.name_en = 'Office'`)).rows[0]
  expect(lead.u).toBe('adel')
})
