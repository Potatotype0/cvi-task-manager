import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { errorKey, supabase } from '@/lib/supabase'
import type { Activity } from '@/lib/types'

const ok = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T }
const fail = (e: unknown) => toast.error(i18n.t(errorKey(e)))

export interface SummaryTask { id: string; title: string; assignee_id: string | null; doers?: string[]; project_id?: string | null; due_at: string | null; days_late?: number; given_by?: string }
export interface OfficeSummary {
  late: SummaryTask[]
  due_soon: SummaryTask[]
  free: { profile_id: string; reason: 'asked' }[]
  not_opened: SummaryTask[]
  /** One row per person: open and late tasks, the next task, and whether they pressed "I have no work". */
  workload: { profile_id: string; open: number; late: number; asked: boolean; next: { id: string; title: string; due_at: string | null } | null }[]
  given_yesterday: { id: string; title: string; doers: string[]; given_by: string | null; due_at: string | null }[]
  finished_yesterday: { id: string; title: string; doers: string[] }[]
  to_review: { id: string; title: string; doers: string[]; reviewer_id: string | null }[]
  projects: { id: string; name: string; done: number; total: number; late: number; stalled: boolean }[]
  yesterday: { assigned: number; finished: number; late: number }
}

export function useSummary(labelId: string | null) {
  return useQuery({
    queryKey: ['summary', labelId ?? 'all'], refetchInterval: 5 * 60_000,
    queryFn: async () => {
      const s = ok(await supabase.rpc('office_summary', { p_label: labelId })) as OfficeSummary
      // An older database (before 0013) has no such lists: show them empty instead of failing.
      return { ...s, workload: s.workload ?? [], given_yesterday: s.given_yesterday ?? [], finished_yesterday: s.finished_yesterday ?? [], to_review: s.to_review ?? [] }
    },
  })
}

export interface ActivityFilter { userId?: string; projectId?: string; from?: string }

/** Office activity, newest first; row-level security limits it to what the viewer may see. */
export function useOfficeActivity(f: ActivityFilter) {
  return useQuery({
    queryKey: ['activity', 'office', f],
    queryFn: async () => {
      let q = supabase.from('activity_log').select('*, tasks(title, assignee_id)').order('created_at', { ascending: false }).limit(200)
      if (f.userId) q = q.eq('actor_id', f.userId)
      if (f.projectId) q = q.eq('project_id', f.projectId)
      if (f.from) q = q.gte('created_at', f.from)
      return ok(await q) as (Activity & { tasks: { title: string; assignee_id: string | null } | null })[]
    },
  })
}

export function useMarkFree() {
  return useMutation({
    mutationFn: async () => { ok(await supabase.rpc('mark_me_free')) },
    onSuccess: () => toast.success(i18n.t('summary.freeSent')),
    onError: fail,
  })
}

export interface WeeklyReport {
  week_start: string; week_end: string
  finished: number; finished_on_time: number; finished_late: number
  new: number; open_now: number; late_now: number; extensions: number
  last_week: { finished: number; new: number }
  projects_closed: { id: string; name: string; round: number }[]
  /** Only projects with work: finished this week or open tasks. */
  projects: { id: string; name: string; done: number; total: number; open: number; done_this_week: number; late: number; paused: boolean }[]
  waiting_now: number; next_week: number
  late_list: WeeklyTask[]
  waiting_list: (WeeklyTask & { reviewer: string | null; since: string })[]
  extension_list: (WeeklyTask & { new_due_at: string; reason: string })[]
  done_list: (WeeklyTask & { completed_at: string; on_time: boolean })[]
  next_list: WeeklyTask[]
}
export interface WeeklyTask { id: string; title: string; project: string | null; who: string | null; due_at?: string | null }

/** The whole office's week (Saturday–Thursday); managers only. */
export function useWeekly(at: string | null = null) {
  return useQuery({
    queryKey: ['weekly', at ?? 'now'], refetchInterval: 5 * 60_000,
    queryFn: async () => ok(await supabase.rpc('weekly_report', at ? { p_at: at } : {})) as WeeklyReport,
  })
}
