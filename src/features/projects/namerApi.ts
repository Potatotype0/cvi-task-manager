/** New projects with their pCloud folder and tracker row (0053). The server does the work; managers read the rows. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { useMe } from '@/features/auth/AuthProvider'
import i18n from '@/i18n'
import { createPart, createProjectFolder, finishFolder, listParts, namerInfo, syncTracker } from '@/lib/pcloud'
import { isManagerRole } from '@/lib/permissions'
import { supabase } from '@/lib/supabase'
import type { ProjectFolder } from '@/lib/types'
import { trackerDue } from './trackerDue'

const errorWord = (e: unknown) => (e as Error | null)?.message ?? ''
export const namerErrorKey = (e: unknown) => i18n.exists(`namer.err.${errorWord(e)}`) ? `namer.err.${errorWord(e)}` : 'namer.err.other'
/** The error in words, with pCloud's own reason after it when the app has no better words. */
export function namerErrorText(e: unknown) {
  const key = namerErrorKey(e), detail = (e as { detail?: string } | null)?.detail
  return key === 'namer.err.other' && detail ? `${i18n.t(key)} (${detail})` : i18n.t(key)
}

/** Free number, known projects and cities. Asked again each time the form opens: ProjectNamer may have made one. */
export const useNamerInfo = (open: boolean) => useQuery({ queryKey: ['namer-info'], queryFn: namerInfo, enabled: open, staleTime: 30_000, refetchOnMount: 'always', retry: false })
export const useParts = (projectId: string, open: boolean) => useQuery({ queryKey: ['project-parts', projectId], queryFn: () => listParts(projectId), enabled: open, retry: false })

const useRefresh = () => {
  const qc = useQueryClient()
  return () => ['projects', 'project-counts', 'project-folders', 'namer-info', 'project-parts'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }))
}
export const useCreateProjectFolder = () => useMutation({ mutationFn: createProjectFolder, onSettled: useRefresh() })
export const useCreatePart = () => useMutation({ mutationFn: createPart, onSettled: useRefresh() })
export const useFinishFolder = () => useMutation({
  mutationFn: finishFolder, onSettled: useRefresh(),
  onSuccess: ({ job }) => { if (job.state === 'ready') toast.success(i18n.t('namer.status.finished')); else toast.error(i18n.t('namer.createdPart')) },
  onError: (e) => toast.error(namerErrorText(e)),
})
export const useSyncTracker = () => useMutation({ mutationFn: syncTracker, onSettled: useRefresh(), onError: (e) => toast.error(namerErrorText(e)) })

/** The last weeks' folders, newest first. Managers only. */
export function useProjectFolders() {
  const me = useMe()
  return useQuery({
    queryKey: ['project-folders'], enabled: isManagerRole(me), retry: false, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('project_folders').select('*').gte('created_at', new Date(Date.now() - 60 * 864e5).toISOString()).order('created_at', { ascending: false })
      if (error) throw error
      return data as ProjectFolder[]
    },
  })
}

/** While a manager has the app open, waiting tracker rows are tried again every ten minutes. */
export function useTrackerCare() {
  const { data } = useProjectFolders()
  const qc = useQueryClient()
  const due = !!data && trackerDue(data)
  useEffect(() => {
    if (!due) return
    const go = () => { if (navigator.onLine) syncTracker().catch(() => {}).finally(() => void qc.invalidateQueries({ queryKey: ['project-folders'] })) }
    go()
    const timer = setInterval(go, 10 * 60e3)
    return () => clearInterval(timer)
  }, [due, qc])
}
