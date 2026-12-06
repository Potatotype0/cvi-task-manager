import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, asAnon, freshDb, type Db } from './db'

let db: Db
let admin: string
let member: string

const create = (who: string, username: string, name = 'علي إياد') =>
  as(db, who, `select public.admin_create_account($1, $2, 'member', null, null, 'plan-1234') as id`, [username, name])

beforeAll(async () => {
  db = await freshDb()
  admin = (await as<{ id: string }>(db, null,
    `insert into auth.users (email) values ('admin@cvi-tasks.local') returning id`))[0].id
  member = await addUser(db, 'karrar', 'member')
})

describe('admin_create_account', () => {
  it('admin makes a login with its profile and company password', async () => {
    const [{ id }] = await create(admin, 'Ali')
    const [p] = await as(db, null, `select username, full_name, role::text from public.profiles where id = $1`, [id])
    expect(p).toEqual({ username: 'ali', full_name: 'علي إياد', role: 'member' })
    const [u] = await as(db, null, `select email from auth.users where id = $1`, [id])
    expect(u.email).toBe('ali@cvi-tasks.local')
    const [pw] = await as(db, null, `select password from public.account_passwords where username = 'ali'`)
    expect(pw.password).toBe('plan-1234')
    const inv = await as(db, null, `select 1 from public.invites where username = 'ali'`)
    expect(inv).toHaveLength(0)
  })

  it('refuses a username that already has a login', async () => {
    await expect(create(admin, 'ali')).rejects.toThrow(/already taken/)
  })

  it('refuses anyone but the admin', async () => {
    await expect(create(member, 'mariam')).rejects.toThrow(/Admin only/)
    await expect(asAnon(db, `select public.admin_create_account('x', 'x', 'member', null, null, 'plan-1234')`))
      .rejects.toThrow(/permission denied/)
  })
})
