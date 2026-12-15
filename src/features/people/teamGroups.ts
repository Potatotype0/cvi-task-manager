/** Pure team grouping, kept apart so tests can load it without the app. */
import type { Label, Profile } from '@/lib/types'

export type Link = { profile_id: string; label_id: string }
export type GroupKey = 'managers' | 'myTeam' | 'others' | 'all'
export interface Group<P> { key: GroupKey; people: P[] }

/** The team labels this person manages. */
export const teamsOf = <L extends Pick<Label, 'id' | 'kind' | 'manager_id'>>(meId: string, labels: L[]) =>
  labels.filter((l) => l.kind === 'team' && l.manager_id === meId)

/** The teams this person may add people to: every team for the admin and the top manager (0033). */
export const editableTeams = <L extends Pick<Label, 'id' | 'kind' | 'manager_id'>>(me: Pick<Profile, 'id' | 'role'>, labels: L[]) =>
  me.role === 'admin' || me.role === 'top_manager' ? labels.filter((l) => l.kind === 'team') : teamsOf(me.id, labels)

/** Split people into the sections this person should see. Empty sections are dropped. */
export function groupPeople<P extends Pick<Profile, 'id' | 'role'>>(
  me: Pick<Profile, 'id' | 'role'>, people: P[], labels: Pick<Label, 'id' | 'kind' | 'manager_id'>[], links: Link[],
): Group<P>[] {
  const split = (key: GroupKey, test: (p: P) => boolean): Group<P>[] => {
    const a = people.filter(test)
    const b = people.filter((p) => !test(p))
    return [{ key, people: a }, { key: 'others' as const, people: b }].filter((g) => g.people.length)
  }
  if (me.role === 'admin' || me.role === 'top_manager') return split('managers', (p) => p.role === 'manager' || p.role === 'top_manager')
  const mine = new Set(teamsOf(me.id, labels).map((l) => l.id))
  if (me.role === 'manager' && mine.size) {
    const members = new Set(links.filter((l) => mine.has(l.label_id)).map((l) => l.profile_id))
    return split('myTeam', (p) => members.has(p.id))
  }
  return people.length ? [{ key: 'all', people }] : []
}
