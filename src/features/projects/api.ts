import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { BoardColumn, Phase, Project } from '@/lib/types'

const ok = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T }

export function useProjects() {
  return useQuery({
    queryKey: ['projects'],
    queryFn: async () => ok(await supabase.from('projects').select('*').order('created_at', { ascending: false })) as Project[],
  })
}

export interface ProjectCount { total: number; done: number; late: number; last: string }

/** Main-task counts per project, counted by the database (0029): the task list holds only current work. */
export function useProjectCounts() {
  return useQuery({
    queryKey: ['project-counts'],
    queryFn: async () => {
      const rows = (ok(await supabase.rpc('project_task_counts')) ?? []) as { project_id: string; total: number; done: number; late: number; last_change: string | null }[]
      return new Map(rows.map((r) => [r.project_id, { total: r.total, done: r.done, late: r.late, last: r.last_change ?? '' } as ProjectCount]))
    },
  })
}

export function useProject(id: string | undefined) {
  return useQuery({
    queryKey: ['projects', id], enabled: !!id,
    queryFn: async () => ok(await supabase.from('projects').select('*').eq('id', id!).maybeSingle()) as Project | null,
  })
}

export function usePhases(projectId: string | null | undefined) {
  return useQuery({
    queryKey: ['phases', projectId], enabled: !!projectId,
    queryFn: async () => ok(await supabase.from('project_phases').select('*').eq('project_id', projectId!).order('position')) as Phase[],
  })
}

export function useColumns(projectId: string | null | undefined) {
  return useQuery({
    queryKey: ['columns', projectId], enabled: !!projectId,
    queryFn: async () => ok(await supabase.from('board_columns').select('*').eq('project_id', projectId!).order('position')) as BoardColumn[],
  })
}

export type ProjectInput = Partial<Omit<Project, 'id' | 'created_at'>> & { name: string }

export function useSaveProject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...input }: ProjectInput & { id?: string }) => {
      if (id) return ok(await supabase.from('projects').update(input).eq('id', id).select().single()) as Project
      const { data: u } = await supabase.auth.getUser()
      return ok(await supabase.from('projects').insert({ ...input, created_by: u.user?.id }).select().single()) as Project
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['projects'] }),
  })
}

export function useSavePhase(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (p: Partial<Phase> & { id?: string }) => {
      if (p.id) {
        const { id, ...patch } = p
        return ok(await supabase.from('project_phases').update(patch).eq('id', id))
      }
      return ok(await supabase.from('project_phases').insert({ ...p, project_id: projectId }))
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['phases', projectId] }),
  })
}

export function useDeletePhase(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => ok(await supabase.from('project_phases').delete().eq('id', id)),
    onSettled: () => qc.invalidateQueries({ queryKey: ['phases', projectId] }),
  })
}

export function useSaveColumn(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (c: Partial<BoardColumn> & { id?: string }) => {
      if (c.id) {
        const { id, ...patch } = c
        return ok(await supabase.from('board_columns').update(patch).eq('id', id))
      }
      return ok(await supabase.from('board_columns').insert({ ...c, project_id: projectId }))
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['columns', projectId] }),
  })
}

export function useDeleteColumn(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => ok(await supabase.from('board_columns').delete().eq('id', id)),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['columns', projectId] })
      qc.invalidateQueries({ queryKey: ['tasks'] })
    },
  })
}
