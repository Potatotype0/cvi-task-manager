import { expect, test } from 'vitest'
import { as, freshDb } from './db'

const call = (token: string, code: string, name = 'Test Project', folder = 'P:\\CVI\\x') =>
  `select public.namer_add_project('${token}', '${code}', '${name}', 'commercial', '${folder}') as r`

test('ProjectNamer adds a project with the right token, never twice, and never with a wrong one', async () => {
  const db = await freshDb()
  await db.exec(`insert into public.app_secrets (name, value) values ('namer_token', 'tok-123')`)
  await db.exec(`insert into public.projects (code, name, type, status) values ('115-RES-OLD', 'Kept name', 'residential', 'on_hold')`)

  await expect(db.query(call('wrong', '116-COM-NEW'))).rejects.toThrow(/NAMER_BAD_TOKEN/)
  await expect(db.query(call('tok-123', 'bad code'))).rejects.toThrow(/NAMER_BAD_CODE/)

  expect((await db.query<{ r: string }>(call('tok-123', '116-COM-NEW'))).rows[0].r).toBe('added')
  expect((await db.query<{ r: string }>(call('tok-123', '116-COM-NEW'))).rows[0].r).toBe('exists')
  expect((await db.query<{ r: string }>(call('tok-123', '115-RES-OLD', 'Other name', 'P:\\CVI\\old'))).rows[0].r).toBe('exists')

  const r = await db.query<{ code: string; name: string; type: string; status: string; folder_path: string | null }>(
    `select code, name, type, status, folder_path from public.projects order by code`)
  expect(r.rows).toEqual([
    { code: '115-RES-OLD', name: 'Kept name', type: 'residential', status: 'on_hold', folder_path: 'P:\\CVI\\old' },
    { code: '116-COM-NEW', name: 'Test Project', type: 'commercial', status: 'active', folder_path: 'P:\\CVI\\x' },
  ])
})

test('nobody can read the token through the API', async () => {
  const db = await freshDb()
  await db.exec(`insert into public.app_secrets (name, value) values ('namer_token', 'tok-123')`)
  await expect(as(db, '00000000-0000-0000-0000-000000000001', 'select value from public.app_secrets')).rejects.toThrow()
})
