import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { errorKey, supabase } from '@/lib/supabase'
import type { PresetItem, TaskDraft, TaskPreset } from '@/lib/types'

const ok = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T }
const fail = (e: unknown) => toast.error(i18n.t(errorKey(e)))

/** My drafts (المسودات): only I can see them (0036). */
export function useDrafts() {
  return useQuery({
    queryKey: ['drafts'],
    queryFn: async () => ok(await supabase.from('task_drafts').select('*').order('position')) as TaskDraft[],
  })
}

export type DraftInput = Partial<Omit<TaskDraft, 'id' | 'created_by' | 'created_at'>>

export function useAddDrafts() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (rows: (DraftInput & { title: string })[]) => {
      const base = Date.now() / 1000
      return ok(await supabase.from('task_drafts').insert(rows.map((r, i) => ({ position: base + i / 1000, doers: [], owners: [], required_deliverables: [], ...r }))).select()) as TaskDraft[]
    },
    onError: fail,
    onSettled: () => qc.invalidateQueries({ queryKey: ['drafts'] }),
  })
}

export function useUpdateDraft() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...patch }: DraftInput & { id: string }) => ok(await supabase.from('task_drafts').update(patch).eq('id', id)),
    onMutate: async ({ id, ...patch }) => {
      await qc.cancelQueries({ queryKey: ['drafts'] })
      qc.setQueryData<TaskDraft[]>(['drafts'], (old) => old?.map((d) => (d.id === id ? { ...d, ...patch } as TaskDraft : d)))
    },
    onError: fail,
    onSettled: () => qc.invalidateQueries({ queryKey: ['drafts'] }),
  })
}

export function useDeleteDrafts() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (ids: string[]) => ok(await supabase.from('task_drafts').delete().in('id', ids)),
    onError: fail,
    onSettled: () => qc.invalidateQueries({ queryKey: ['drafts'] }),
  })
}

/** Publish drafts as real tasks; people and deadline given here replace the drafts' own. */
export function usePublishDrafts() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ ids, doers, owners, due }: { ids: string[]; doers?: string[]; owners?: string[]; due?: string | null }) =>
      ok(await supabase.rpc('publish_drafts', { p_drafts: ids, p_doers: doers?.length ? doers : null, p_owners: owners?.length ? owners : null, p_due: due ?? null })) as string[],
    onError: fail,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['drafts'] })
      qc.invalidateQueries({ queryKey: ['tasks'] })
      qc.invalidateQueries({ queryKey: ['project-counts'] })
    },
  })
}

/** Presets (القوالب): reusable work lists, like the villa drawing list. */
export function usePresets() {
  return useQuery({
    queryKey: ['presets'], staleTime: 5 * 60_000,
    queryFn: async () => ok(await supabase.from('task_presets').select('*').order('name')) as TaskPreset[],
  })
}

export function useSavePreset() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, name, items }: { id?: string; name: string; items: PresetItem[] }) => {
      const row = { name: name.trim(), items, updated_at: new Date().toISOString() }
      if (id) return ok(await supabase.from('task_presets').update(row).eq('id', id).select().single()) as TaskPreset
      return ok(await supabase.from('task_presets').insert(row).select().single()) as TaskPreset
    },
    onError: fail,
    onSettled: () => qc.invalidateQueries({ queryKey: ['presets'] }),
  })
}

export function useDeletePreset() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => ok(await supabase.from('task_presets').delete().eq('id', id)),
    onError: fail,
    onSettled: () => qc.invalidateQueries({ queryKey: ['presets'] }),
  })
}

/** One draft per preset line, for a project or a company, in the preset's order. */
export const presetToDrafts = (preset: TaskPreset, target: { project_id: string | null; company_id: string | null }) =>
  preset.items.filter((it) => it.title.trim()).map((it) => ({
    title: it.title.trim(), section: it.section?.trim() || null, sub_section: it.sub?.trim() || null,
    doers: it.doers ?? [], ...target,
  }))
