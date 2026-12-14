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
  expect(read('supabase/setup-all.sql')).toBe(buildSetupAll(read('supabase/setup-head.sql'), migrations.map((f) => [f, read(`supabase/migrations/${f}`)])))
})

it('setup-all.sql builds a brand-new project in one paste, then the seed', async () => {
  const db = new PGlite()
  await db.exec(read('tests/db/supabase-stubs.sql'))
  await db.exec(strip(read('supabase/setup-all.sql')))      // one go, like the SQL editor
  const r0 = await db.query<{ n: number }>(`select count(*)::int as n from pg_policies where schemaname = 'storage' and tablename = 'objects'`)
  expect(r0.rows[0].n).toBe(7) // task files read/write/delete + delete forever (0030) + avatars read/write/delete (0037)
  await db.exec(read('supabase/seed/staging-seed.sql'))
  const r = await db.query<{ n: number }>(`select count(*)::int as n from public.tasks`)
  expect(r.rows[0].n).toBe(67)
})

it('setup-all.sql refuses any database that already has the app, even empty, and changes nothing', async () => {
  const db = new PGlite()
  await db.exec(read('tests/db/supabase-stubs.sql'))
  await db.exec(strip(read('supabase/setup-all.sql')))
  await expect(db.exec(strip(read('supabase/setup-all.sql')))).rejects.toThrow(/STOPPED/)
  await db.exec(read('supabase/seed/staging-seed.sql'))
  await expect(db.exec(strip(read('supabase/setup-all.sql')))).rejects.toThrow(/STOPPED/)
  // The old override does nothing now.
  await expect(db.exec(`select set_config('cvi.allow_wipe', 'yes', false);\n` + strip(read('supabase/setup-all.sql')))).rejects.toThrow(/STOPPED/)
  const r = await db.query<{ n: number }>(`select count(*)::int as n from public.tasks`)
  expect(r.rows[0].n).toBe(67)
})

it('no SQL file in the project can wipe the app', () => {
  const files = [
    'supabase/setup-all.sql', 'supabase/setup-head.sql',
    ...readdirSync(path.join(root, 'supabase/migrations')).map((f) => `supabase/migrations/${f}`),
    ...readdirSync(path.join(root, 'supabase/one-off')).filter((f) => f.endsWith('.sql')).map((f) => `supabase/one-off/${f}`),
    ...readdirSync(path.join(root, 'supabase/seed')).filter((f) => f.endsWith('.sql')).map((f) => `supabase/seed/${f}`),
  ]
  for (const f of files) {
    const sql = read(f).replace(/--.*$/gm, '')
    expect(sql, f).not.toMatch(/drop\s+schema/i)
    expect(sql, f).not.toMatch(/truncate\s/i)
    expect(sql, f).not.toMatch(/drop\s+table\s+(if\s+exists\s+)?public\.(tasks|projects|profiles|comments|attachments|companies|task_drafts)\b/i)
  }
})
