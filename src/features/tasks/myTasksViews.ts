import { assigneeIds, ownerIds, taggedIds, type Task } from '@/lib/types'

export type View = 'mine' | 'follow' | 'review'
export const VIEWS: View[] = ['mine', 'follow', 'review']

/**
 * The My Tasks tabs.
 *   mine    tasks I do
 *   follow  tasks I gave, am in charge of, or was added to, but don't do myself
 *   review  work waiting for my approval
 */
export function buildViews(all: Task[], meId: string) {
  const top = all.filter((x) => !x.parent_id)
  // A sub-task given to me is mine too (it shows with its parent's name).
  const mine = all.filter((x) => assigneeIds(x).includes(meId))
  const follow = top.filter((x) => !assigneeIds(x).includes(meId)
    && (x.created_by === meId || x.given_by === meId || ownerIds(x).includes(meId) || taggedIds(x).includes(meId)))
  const review = all.filter((x) => x.status === 'in_review' && ownerIds(x).includes(meId))
  const open = (l: Task[]) => l.filter((x) => x.status !== 'done').length
  return {
    views: { mine, follow, review } as Record<View, Task[]>,
    counts: { mine: open(mine), follow: open(follow), review: review.length } as Record<View, number>,
  }
}
