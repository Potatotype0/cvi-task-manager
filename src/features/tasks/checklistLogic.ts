/** Pure part of the per-member checklist, apart from the API so tests can load it. */

/** Where a step's file or folder is in pCloud. A typed path has no id. */
export interface StepPlace { path: string | null; pcloud_id: number | null; pcloud_is_folder: boolean }

/** A step, saved or still in the new-task window. */
export interface Step extends Partial<StepPlace> {
  /** Every file or folder after the first (0049). */
  more_places?: StepPlace[]
  id: string
  text: string
  done?: boolean
  member_id?: string | null
  created_by?: string | null
}

const pathKey = (p: StepPlace) => (p.path ?? '').trim().toLowerCase()

/** Every place of a step, the first one included. */
export function stepPlaces(s: Partial<Pick<Step, 'path' | 'pcloud_id' | 'pcloud_is_folder' | 'more_places'>>): StepPlace[] {
  const first = s.path ? [{ path: s.path, pcloud_id: s.pcloud_id ?? null, pcloud_is_folder: s.pcloud_is_folder ?? false }] : []
  return [...first, ...(s.more_places ?? []).filter((p) => p.path)]
}

/** The places with new ones added at the end; the same path is kept once. */
export function addPlaces(have: StepPlace[], add: StepPlace[]): StepPlace[] {
  const out = [...have]
  for (const p of add) if (pathKey(p) && !out.some((x) => pathKey(x) === pathKey(p))) out.push(p)
  return out
}

/** What to save on the step: the first place in its own columns, the rest in more_places. */
export function placesPatch(s: Pick<Step, 'more_places'>, places: StepPlace[]): StepPlace & { more_places?: StepPlace[] } {
  const [first = { path: null, pcloud_id: null, pcloud_is_folder: false }, ...rest] = places
  // Left out while there is nothing to say, so one file still saves on a database without 0049.
  return { ...first, ...(rest.length || s.more_places !== undefined ? { more_places: rest } : {}) }
}

export interface StepGroup<T extends Step> { member: string | null; items: T[] }

/**
 * One list per doer, in the task's order, then the shared list (member null) when it has steps.
 * A step whose owner is no longer on the task counts as shared (the database agrees, 0046).
 * With a single doer everything is theirs, so there is just one list.
 */
export function groupSteps<T extends Step>(items: T[], doers: string[]): StepGroup<T>[] {
  if (doers.length <= 1) return [{ member: doers[0] ?? null, items }]
  const groups: StepGroup<T>[] = doers.map((id) => ({ member: id, items: items.filter((i) => i.member_id === id) }))
  const shared = items.filter((i) => !i.member_id || !doers.includes(i.member_id))
  if (shared.length) groups.push({ member: null, items: shared })
  return groups
}

/** Steps written in the new-task window, ready to save: one doer gets them all, a removed person's become shared. */
export function stepsToSave(items: Step[], doers: string[]) {
  // On every row or on none: a missing value in a group insert would be saved as empty.
  const many = items.some((i) => i.more_places?.length)
  return items.filter((i) => i.text.trim()).map((i) => ({
    text: i.text.trim(),
    member_id: doers.length === 1 ? doers[0] : i.member_id && doers.includes(i.member_id) ? i.member_id : null,
    path: i.path ?? null, pcloud_id: i.pcloud_id ?? null, pcloud_is_folder: i.pcloud_is_folder ?? false,
    ...(many ? { more_places: i.more_places ?? [] } : {}),
  }))
}
