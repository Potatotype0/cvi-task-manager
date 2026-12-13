import { beforeAll, describe, expect, it } from 'vitest'
import { addUser, as, freshDb, type Db } from './db'

// 0031: a team's manager adds and removes members of their own team.
let db: Db
const u: Record<string, string> = {}
const label: Record<string, string> = {}
const inTeam = async (who: string, team: string) =>
  (await as(db, null, `select 1 from public.profile_labels where profile_id = $1 and label_id = $2`, [who, team])).length > 0

beforeAll(async () => {
  db = await freshDb()
  u.admin = await addUser(db, 'sysadmin', 'admin')
  u.top = await addUser(db, 'mahmood', 'top_manager')
  u.adel = await addUser(db, 'adel', 'manager')
  u.reda = await addUser(db, 'reda', 'manager')
  u.zaid = await addUser(db, 'zaid', 'member')
  u.hiba = await addUser(db, 'hiba', 'member')
  const rows = await as<{ id: string; name_en: string }>(db, null, `select id, name_en from public.labels where kind = 'team'`)
  label.office = rows.find((r) => r.name_en === 'Office')!.id
  label.site = rows.find((r) => r.name_en === 'Site')!.id
  await as(db, null, `update public.labels set manager_id = $1 where id = $2`, [u.adel, label.office])
  await as(db, null, `update public.labels set manager_id = $1 where id = $2`, [u.reda, label.site])
})

describe('my team (0031)', () => {
  it('Adel adds a member to his Office team and removes them again', async () => {
    await as(db, u.adel, `insert into public.profile_labels (profile_id, label_id) values ($1, $2)`, [u.zaid, label.office])
    expect(await inTeam(u.zaid, label.office)).toBe(true)
    await as(db, u.adel, `delete from public.profile_labels where profile_id = $1 and label_id = $2`, [u.zaid, label.office])
    expect(await inTeam(u.zaid, label.office)).toBe(false)
  })

  it("Adel cannot touch Reda's Site team", async () => {
    await expect(as(db, u.adel, `insert into public.profile_labels (profile_id, label_id) values ($1, $2)`, [u.hiba, label.site])).rejects.toThrow(/row-level security/)
    await as(db, u.reda, `insert into public.profile_labels (profile_id, label_id) values ($1, $2)`, [u.hiba, label.site])
    await as(db, u.adel, `delete from public.profile_labels where profile_id = $1 and label_id = $2`, [u.hiba, label.site])
    expect(await inTeam(u.hiba, label.site)).toBe(true) // the delete matched nothing Adel may remove
  })

  it('only plain members can be added by a team manager', async () => {
    await expect(as(db, u.adel, `insert into public.profile_labels (profile_id, label_id) values ($1, $2)`, [u.top, label.office])).rejects.toThrow(/row-level security/)
    await expect(as(db, u.adel, `insert into public.profile_labels (profile_id, label_id) values ($1, $2)`, [u.reda, label.office])).rejects.toThrow(/row-level security/)
  })

  it('a member cannot change teams; the admin still can', async () => {
    await expect(as(db, u.zaid, `insert into public.profile_labels (profile_id, label_id) values ($1, $2)`, [u.zaid, label.office])).rejects.toThrow(/row-level security/)
    await as(db, u.admin, `insert into public.profile_labels (profile_id, label_id) values ($1, $2)`, [u.reda, label.site])
    expect(await inTeam(u.reda, label.site)).toBe(true)
  })

  it('giving tasks is unchanged: Mahmood gives to Adel, Adel gives to a member outside his team', async () => {
    await as(db, u.top, `insert into public.tasks (title, created_by, assignee_id, due_at) values ('for adel', $1, $2, now() + interval '2 days')`, [u.top, u.adel])
    await as(db, u.adel, `insert into public.tasks (title, created_by, assignee_id, due_at) values ('for hiba', $1, $2, now() + interval '2 days')`, [u.adel, u.hiba])
    const n = await as<{ n: number }>(db, null, `select count(*)::int as n from public.tasks where title in ('for adel', 'for hiba')`)
    expect(n[0].n).toBe(2)
  })
})
