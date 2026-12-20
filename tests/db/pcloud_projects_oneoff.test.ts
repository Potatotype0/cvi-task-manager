import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { freshDb } from './db'

const oneOff = (f: string) => readFileSync(path.resolve(__dirname, '../../supabase/one-off', f), 'utf8')

// The 20 Dec pCloud import only adds: projects already in the app keep their name and status.
test('pCloud projects file adds the missing ones, keeps existing ones, and can run twice', async () => {
  const db = await freshDb()
  await db.exec(`insert into public.projects (code, name, type, status, folder_path) values
    ('003-RES-KSH', 'Kafeel (kept)', 'residential', 'on_hold', null),
    ('004-RES-ZRC', 'Zareef (kept)', 'residential', 'active', 'P:\\mine')`)
  const sql = oneOff('2026-12-20-projects-from-pcloud.sql')
  await db.exec(sql)
  await db.exec(sql)
  const r = await db.query<{ code: string; name: string; status: string; folder_path: string | null }>(
    `select code, name, status, folder_path from public.projects order by code`)
  const by = new Map(r.rows.map((x) => [x.code, x]))
  expect(by.get('003-RES-KSH')).toMatchObject({ name: 'Kafeel (kept)', status: 'on_hold' })
  expect(by.get('003-RES-KSH')!.folder_path).toContain('003-RES-KSH-KAFEEL STUDENT HOUSING')
  expect(by.get('004-RES-ZRC')!.folder_path).toBe('P:\\mine')
  expect(by.get('097-NIC')?.name).toBe('Najaf Industrial City')
  const folders = (sql.match(/^ {2}\('\d{3}-/gm) ?? []).length
  expect(r.rows.length).toBe(folders)
})
