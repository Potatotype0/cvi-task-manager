import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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
  free: { profile_id: string; reason: 'no_tasks' | 'asked' }[]
  not_opened: SummaryTask[]
  open_requests: { id: string; title: string; from_id: string; to_id: string; needed_by: string }[]
  projects: { id: string; name: string; done: number; total: number; stalled: boolean }[]
  yesterday: { assigned: number; finished: number; late: number }
}

export function useSummary(labelId: string | null) {
  return useQuery({
    queryKey: ['summary', labelId ?? 'all'], refetchInterval: 5 * 60_000,
    queryFn: async () => ok(await supabase.rpc('office_summary', { p_label: labelId })) as OfficeSummary,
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

export interface Request {
  id: string; from_id: string; to_id: string; title: string; note: string | null; link: string | null
  needed_by: string; status: 'open' | 'accepted' | 'declined'; reply: string | null; task_id: string | null; created_at: string
}

export function useRequests() {
  return useQuery({
    queryKey: ['requests'],
    queryFn: async () => ok(await supabase.from('requests').select('*').order('created_at', { ascending: false }).limit(200)) as Request[],
  })
}

function useRefreshRequests() {
  const qc = useQueryClient()
  return () => { qc.invalidateQueries({ queryKey: ['requests'] }); qc.invalidateQueries({ queryKey: ['summary'] }); qc.invalidateQueries({ queryKey: ['tasks'] }) }
}

export function useSendRequest() {
  const refresh = useRefreshRequests()
  return useMutation({
    mutationFn: async (r: { to_id: string; title: string; note?: string; link?: string; needed_by: string }) => {
      const { data: u } = await supabase.auth.getUser()
      ok(await supabase.from('requests').insert({ ...r, from_id: u.user?.id }))
    },
    onSuccess: () => toast.success(i18n.t('requests.sent')),
    onError: fail,
    onSettled: refresh,
  })
}

export function useAnswerRequest() {
  const refresh = useRefreshRequests()
  return useMutation({
    mutationFn: async ({ id, accept, reply }: { id: string; accept: boolean; reply?: string }) => {
      if (accept) return ok(await supabase.rpc('accept_request', { p_request: id })) as string
      ok(await supabase.rpc('decline_request', { p_request: id, p_reply: reply ?? '' }))
      return null
    },
    onError: fail,
    onSettled: refresh,
  })
}

export interface WeeklyReport {
  week_start: string; week_end: string
  finished: number; finished_on_time: number; finished_late: number
  new: number; open_now: number; late_now: number; extensions: number
  last_week: { finished: number; new: number }
  projects_closed: { id: string; name: string; round: number }[]
  projects: { id: string; name: string; done: number; total: number; done_this_week: number; late: number; paused: boolean }[]
}

/** The whole office's week (Saturday–Thursday); managers only. */
export function useWeekly(at: string | null = null) {
  return useQuery({
    queryKey: ['weekly', at ?? 'now'], refetchInterval: 5 * 60_000,
    queryFn: async () => ok(await supabase.rpc('weekly_report', at ? { p_at: at } : {})) as WeeklyReport,
  })
}
