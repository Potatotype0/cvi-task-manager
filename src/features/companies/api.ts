import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { errorKey, supabase } from '@/lib/supabase'
import type { Company, Project, Task } from '@/lib/types'

const ok = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T }
const LIST_SELECT = '*, task_people(user_id), task_team(user_id, role), checklist_items(done), comments(count), attachments(count), reviews(decision, created_at)'

/** The companies the office works with (0035), A→Z. */
export function useCompanies() {
  return useQuery({
    queryKey: ['companies'], staleTime: 5 * 60_000,
    queryFn: async () => ok(await supabase.from('companies').select('*').order('name')) as Company[],
  })
}

export function useSaveCompany() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...input }: Partial<Company> & { name: string }) => {
      const row = { name: input.name.trim(), phone: input.phone?.trim() || null, notes: input.notes?.trim() || null, archived_at: input.archived_at ?? null }
      if (id) return ok(await supabase.from('companies').update(row).eq('id', id).select().single()) as Company
      return ok(await supabase.from('companies').insert(row).select().single()) as Company
    },
    onError: (e) => toast.error(i18n.t(errorKey(e))),
    // In the list at once, so a picker can show the new company as chosen without waiting for the reload.
    onSuccess: (c) => qc.setQueryData<Company[]>(['companies'], (old) => old && [...old.filter((x) => x.id !== c.id), c].sort((a, b) => a.name.localeCompare(b.name))),
    onSettled: () => qc.invalidateQueries({ queryKey: ['companies'] }),
  })
}

/**
 * Delete a company. Its projects, tasks and drafts stay; they only lose the company
 * (the database sets their company to none, 0035/0036).
 */
export function useDeleteCompany() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => { ok(await supabase.from('companies').delete().eq('id', id)) },
    onError: (e) => toast.error(i18n.t(errorKey(e))),
    onSuccess: () => toast.success(i18n.t('companies.deleted')),
    onSettled: () => Promise.all(['companies', 'projects', 'tasks', 'company-tasks', 'drafts'].map((k) => qc.invalidateQueries({ queryKey: [k] }))),
  })
}

/**
 * Every task for a company: tasks set to it directly, and tasks of its projects
 * (unless the task names another company itself). Active and finished, newest first.
 */
export function useCompanyTasks(companyId: string | undefined, projects: Project[]) {
  const projectIds = projects.map((p) => p.id)
  return useQuery({
    queryKey: ['company-tasks', companyId, projectIds.join(',')], enabled: !!companyId,
    queryFn: async () => {
      const or = [`company_id.eq.${companyId}`, ...(projectIds.length ? [`project_id.in.(${projectIds.join(',')})`] : [])].join(',')
      const rows = ok(await supabase.from('tasks').select(LIST_SELECT).is('deleted_at', null)
        .or(or).order('created_at', { ascending: false }).limit(1000)) as Task[]
      return rows.filter((x) => x.company_id ? x.company_id === companyId : !!x.project_id && projectIds.includes(x.project_id))
    },
  })
}

/** A task's company: its own, or else its project's. */
export const taskCompanyId = (task: Pick<Task, 'company_id' | 'project_id'>, projectById: Map<string, Project>) =>
  task.company_id ?? (task.project_id ? projectById.get(task.project_id)?.company_id ?? null : null)
