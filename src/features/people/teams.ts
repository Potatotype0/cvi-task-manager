/**
 * Teams: Adel runs the Office team, Reda the Site team (labels with kind 'team' and a manager).
 * Lists of people are grouped so each person sees the ones they work with first:
 *   - the top manager / admin: the managers (Adel, Reda) apart from everyone else;
 *   - a team manager: "my team" first, then the others.
 * This is grouping only: who may be given a task is unchanged (0016).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { toast } from 'sonner'
import { useMe } from '@/features/auth/AuthProvider'
import { useLabels } from '@/features/tasks/workApi'
import i18n from '@/i18n'
import { errorKey, supabase } from '@/lib/supabase'
import type { Profile } from '@/lib/types'

const ok = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T }

import { editableTeams, groupPeople, type Link } from './teamGroups'
export { editableTeams, groupPeople, teamsOf, type Group, type GroupKey, type Link } from './teamGroups'

export function useProfileLabels() {
  return useQuery({
    queryKey: ['profile-labels'], staleTime: 5 * 60_000,
    queryFn: async () => ok(await supabase.from('profile_labels').select('profile_id, label_id')) as Link[],
  })
}

/** groupPeople for the signed-in person. */
export function usePeopleGroups() {
  const me = useMe()
  const { data: labels = [] } = useLabels()
  const { data: links = [] } = useProfileLabels()
  return useMemo(() => <P extends Pick<Profile, 'id' | 'role'>>(people: P[]) => groupPeople(me, people, labels, links), [me, labels, links])
}

/** The teams I manage, with their members, and add / remove. */
export function useMyTeams() {
  const me = useMe()
  const qc = useQueryClient()
  const { data: labels = [] } = useLabels()
  const { data: links = [] } = useProfileLabels()
  const teams = useMemo(() => editableTeams(me, labels).map((l) => ({
    label: l, members: links.filter((x) => x.label_id === l.id).map((x) => x.profile_id),
  })), [me, labels, links])
  const change = useMutation({
    mutationFn: async ({ labelId, profileId, add }: { labelId: string; profileId: string; add: boolean }) => {
      if (add) ok(await supabase.from('profile_labels').insert({ profile_id: profileId, label_id: labelId }))
      else ok(await supabase.from('profile_labels').delete().match({ profile_id: profileId, label_id: labelId }))
    },
    onError: (e) => toast.error(i18n.t(errorKey(e))),
    onSettled: () => qc.invalidateQueries({ queryKey: ['profile-labels'] }),
  })
  return { teams, change }
}
