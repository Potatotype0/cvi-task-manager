/** Pure part of the per-member checklist, apart from the API so tests can load it. */

/** Where a step's file or folder is in pCloud. A typed path has no id. */
export interface StepPlace { path: string | null; pcloud_id: number | null; pcloud_is_folder: boolean }

/** A step, saved or still in the new-task window. */
export interface Step extends Partial<StepPlace> {
  id: string
  text: string
  done?: boolean
  member_id?: string | null
  created_by?: string | null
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
  return items.filter((i) => i.text.trim()).map((i) => ({
    text: i.text.trim(),
    member_id: doers.length === 1 ? doers[0] : i.member_id && doers.includes(i.member_id) ? i.member_id : null,
    path: i.path ?? null, pcloud_id: i.pcloud_id ?? null, pcloud_is_folder: i.pcloud_is_folder ?? false,
  }))
}
