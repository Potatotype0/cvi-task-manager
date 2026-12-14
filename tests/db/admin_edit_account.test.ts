import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, asAnon, freshDb, type Db } from './db'

let db: Db
let admin: string
let member: string
let ali: string

const edit = (who: string, user: string, username: string, name: string) =>
  as(db, who, `select public.admin_update_account($1, $2, $3)`, [user, username, name])

beforeAll(async () => {
  db = await freshDb()
  admin = (await as<{ id: string }>(db, null,
    `insert into auth.users (email) values ('admin@cvi-tasks.local') returning id`))[0].id
  member = await addUser(db, 'karrar', 'member')
  ali = (await as<{ id: string }>(db, admin,
    `select public.admin_create_account('ali', 'Ali', 'member', null, null, 'plan-1234') as id`))[0].id
})

describe('admin_update_account', () => {
  it('renames the login, the profile and the saved password together', async () => {
    await edit(admin, ali, ' Ali.Ayad ', 'Ali Ayad')
    const [p] = await as(db, null, `select username, full_name from public.profiles where id = $1`, [ali])
    expect(p).toEqual({ username: 'ali.ayad', full_name: 'Ali Ayad' })
    const [u] = await as(db, null, `select email from auth.users where id = $1`, [ali])
    expect(u.email).toBe('ali.ayad@cvi-tasks.local')
    const [i] = await as(db, null, `select identity_data->>'email' as e from auth.identities where user_id = $1`, [ali])
    expect(i.e).toBe('ali.ayad@cvi-tasks.local')
    const [pw] = await as(db, null, `select password from public.account_passwords where username = 'ali.ayad'`)
    expect(pw.password).toBe('plan-1234')
  })

  it('changes only the name when the login name stays', async () => {
    await edit(admin, ali, 'ali.ayad', 'علي إياد')
    const [p] = await as(db, null, `select username, full_name from public.profiles where id = $1`, [ali])
    expect(p).toEqual({ username: 'ali.ayad', full_name: 'علي إياد' })
  })

  it('refuses a taken or bad login name, and an empty name', async () => {
    await expect(edit(admin, ali, 'karrar', 'x')).rejects.toThrow(/already taken/)
    await expect(edit(admin, ali, 'علي', 'x')).rejects.toThrow(/a-z/)
    await expect(edit(admin, ali, 'ali.ayad', '  ')).rejects.toThrow(/Name is required/)
  })

  it('refuses anyone but the admin', async () => {
    await expect(edit(member, ali, 'hack', 'Hack')).rejects.toThrow(/Admin only/)
    await expect(asAnon(db, `select public.admin_update_account('${ali}', 'x1', 'x')`)).rejects.toThrow(/permission denied/)
  })
})
