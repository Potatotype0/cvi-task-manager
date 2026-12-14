import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { buildSetupAll } from '../../scripts/build-setup-all.mjs'

const root = path.resolve(__dirname, '../..')
const read = (f: string) => readFileSync(path.join(root, f), 'utf8')
const strip = (sql: string) => sql.replace(/create extension[^;]*;/gi, '').replace(/alter publication supabase_realtime[^;]*;/gi, '')

it('setup-all.sql is up to date with the migrations', () => {
  const migrations = readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort()
  expect(read('supabase/setup-all.sql')).toBe(buildSetupAll(read('supabase/reset-live.sql'), migrations.map((f) => [f, read(`supabase/migrations/${f}`)])))
})

it('setup-all.sql runs in one paste, then the seed', async () => {
  const db = new PGlite()
  await db.exec(read('tests/db/supabase-stubs.sql'))
  await db.exec(strip(read('supabase/setup-all.sql')))      // one go, like the SQL editor
  await db.exec(read('supabase/seed/staging-seed.sql'))
  const r = await db.query<{ n: number }>(`select count(*)::int as n from public.tasks`)
  expect(r.rows[0].n).toBe(67)
})

it('setup-all.sql runs again on a database that already has it (file rules included)', async () => {
  const db = new PGlite()
  await db.exec(read('tests/db/supabase-stubs.sql'))
  await db.exec(strip(read('supabase/setup-all.sql')))
  await db.exec(strip(read('supabase/setup-all.sql')))
  const r = await db.query<{ n: number }>(`select count(*)::int as n from pg_policies where schemaname = 'storage' and tablename = 'objects'`)
  expect(r.rows[0].n).toBe(7) // task files read/write/delete + delete forever (0030) + avatars read/write/delete (0037); request-file rules went with the requests table
})

it('setup-all.sql refuses to wipe a database that has projects or tasks, and changes nothing', async () => {
  const db = new PGlite()
  await db.exec(read('tests/db/supabase-stubs.sql'))
  await db.exec(strip(read('supabase/setup-all.sql')))
  await db.exec(read('supabase/seed/staging-seed.sql'))
  await expect(db.exec(strip(read('supabase/setup-all.sql')))).rejects.toThrow(/STOPPED/)
  const r = await db.query<{ n: number }>(`select count(*)::int as n from public.tasks`)
  expect(r.rows[0].n).toBe(67)
  // On purpose, with the switch, it still works.
  await db.exec(`select set_config('cvi.allow_wipe', 'yes', false);\n` + strip(read('supabase/setup-all.sql')))
  const after = await db.query<{ n: number }>(`select count(*)::int as n from public.tasks`)
  expect(after.rows[0].n).toBe(0)
})
