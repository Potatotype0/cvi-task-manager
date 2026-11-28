import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(__dirname, '../..')

/** A fresh in-memory database with the Supabase stand-ins and every migration applied. */
export async function freshDb() {
  const db = new PGlite()
  await db.exec(readFileSync(path.join(root, 'tests/db/supabase-stubs.sql'), 'utf8'))
  const dir = path.join(root, 'supabase/migrations')
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(path.join(dir, file), 'utf8')
      // PGlite has no pgcrypto or realtime publication; the stubs cover what the code needs.
      .replace(/create extension[^;]*;/gi, '')
      .replace(/alter publication supabase_realtime[^;]*;/gi, '')
    await db.exec(sql)
  }
  return db
}

export type Db = Awaited<ReturnType<typeof freshDb>>

/** Run statements as a signed-in user (RLS applies), or as the server when id is null. */
export async function as<T = any>(db: Db, userId: string | null, sql: string, params: unknown[] = []) {
  if (userId) {
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`)
  } else {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`)
  }
  try {
    const res = await db.query<T>(sql, params)
    return res.rows
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`)
  }
}

/** Create an account the way the app does: invite, then sign up, then team labels. Returns the user id. */
export async function addUser(db: Db, username: string, role: string, labels: string[] = []) {
  await as(db, null,
    `insert into public.invites (username, full_name, role) values ($1, $2, $3)`,
    [username, username.toUpperCase(), role])
  const rows = await as<{ id: string }>(db, null,
    `insert into auth.users (email) values ($1) returning id`, [`${username}@cvi-tasks.local`])
  for (const name of labels) {
    await as(db, null,
      `insert into public.profile_labels (profile_id, label_id)
       select $1, id from public.labels where kind = 'team' and name_en = $2`, [rows[0].id, name])
  }
  return rows[0].id
}

/** Run as someone with only the public (anon) key: no sign-in. */
export async function asAnon<T = any>(db: Db, sql: string, params: unknown[] = []) {
  await db.exec(`set role anon; select set_config('request.jwt.claim.sub', '', false);`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec(`reset role;`)
  }
}
