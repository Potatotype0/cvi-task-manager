import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { cleanUsername, makePassword, supabase } from '@/lib/supabase'
import type { Department, Invite, Profile, Role } from '@/lib/types'

const ok = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T }

export function useDepartments() {
  return useQuery({
    queryKey: ['departments'],
    queryFn: async () => ok(await supabase.from('departments').select('*').order('position')) as Department[],
    staleTime: 10 * 60_000,
  })
}

export function useProfiles() {
  return useQuery({
    queryKey: ['profiles'],
    queryFn: async () => ok(await supabase.from('profiles').select('*').order('full_name')) as Profile[],
    staleTime: 5 * 60_000,
  })
}

/** Lookups by id, for avatars and names everywhere. */
export function usePeople() {
  const { data: profiles = [] } = useProfiles()
  const { data: departments = [] } = useDepartments()
  return useMemo(() => {
    const byId = new Map(profiles.map((p) => [p.id, p]))
    const byUsername = new Map(profiles.map((p) => [p.username, p]))
    const deptById = new Map(departments.map((d) => [d.id, d]))
    return { profiles, active: profiles.filter((p) => p.active), departments, byId, byUsername, deptById }
  }, [profiles, departments])
}

export function useInvites(enabled: boolean) {
  return useQuery({
    queryKey: ['invites'], enabled,
    queryFn: async () => ok(await supabase.from('invites').select('*').order('created_at')) as Invite[],
  })
}

export function usePasswords(enabled: boolean) {
  return useQuery({
    queryKey: ['account_passwords'], enabled,
    queryFn: async () => ok(await supabase.from('account_passwords').select('username, password')) as { username: string; password: string }[],
  })
}

export interface NewPerson { username: string; full_name: string; role: Role; department_id: string | null; phone: string | null }

/** Invite, store the company password and create the login, all in the database (0015).
 *  Supabase Auth sign-up refuses the @cvi-tasks.local address, so it isn't used. */
export async function createAccount(p: NewPerson, password = makePassword()) {
  const username = cleanUsername(p.username)
  if (!username) throw new Error('username')
  ok(await supabase.rpc('admin_create_account', {
    p_username: username, p_full_name: p.full_name, p_role: p.role,
    p_department: p.department_id, p_phone: p.phone, p_password: password,
  }))
  return { username, password }
}

export function useCreateAccounts() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (people: NewPerson[]) => {
      const results: { name: string; username?: string; password?: string; error?: string }[] = []
      for (const p of people) {
        try {
          const r = await createAccount(p)
          results.push({ name: p.full_name, ...r })
        } catch (e) {
          results.push({ name: p.full_name, error: (e as Error).message })
        }
      }
      return results
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['profiles'] }).then(() =>
      Promise.all([qc.invalidateQueries({ queryKey: ['invites'] }), qc.invalidateQueries({ queryKey: ['account_passwords'] })])),
  })
}

export function useUpdateProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...patch }: Partial<Profile> & { id: string }) =>
      ok(await supabase.from('profiles').update(patch).eq('id', id)),
    onSettled: () => qc.invalidateQueries({ queryKey: ['profiles'] }),
  })
}

export function useSetPassword() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, password }: { id: string; password: string }) =>
      ok(await supabase.rpc('admin_set_password', { p_user: id, p_password: password })),
    onSettled: () => qc.invalidateQueries({ queryKey: ['account_passwords'] }),
  })
}

export async function saveMySettings(locale?: 'ar' | 'en', theme?: 'dark' | 'light' | 'system') {
  await supabase.rpc('update_my_settings', { p_locale: locale ?? null, p_theme: theme ?? null, p_phone: null })
}

/** Parse "username, full name, role, department, phone" lines. */
export function parseStaffList(text: string, departments: Department[]): NewPerson[] {
  const roles: Record<string, Role> = {
    admin: 'admin', manager: 'manager', member: 'member',
    'مدير النظام': 'admin', 'مدير': 'manager', 'موظف': 'member',
  }
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
    const [username = '', full_name = '', role = '', dept = '', phone = ''] = line.split(/[,،\t]/).map((s) => s.trim())
    const d = departments.find((x) => [x.name_en.toLowerCase(), x.name_ar].includes(dept.toLowerCase()) || x.name_ar === dept)
    return {
      username: cleanUsername(username),
      full_name: full_name || username,
      role: roles[role.toLowerCase()] ?? roles[role] ?? 'member',
      department_id: d?.id ?? null,
      phone: phone || null,
    }
  }).filter((p) => p.username)
}
