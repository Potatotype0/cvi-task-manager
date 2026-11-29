import { assigneeIds, ownerIds, taggedIds, type Task } from '@/lib/types'

export type View = 'mine' | 'urgent' | 'review' | 'created' | 'tagged'
export const VIEWS: View[] = ['mine', 'urgent', 'tagged', 'review', 'created']

/** The My Tasks tabs. "Tagged" holds tasks you were added to but don't do yourself. */
export function buildViews(all: Task[], meId: string) {
  const top = all.filter((x) => !x.parent_id)
  const mine = top.filter((x) => assigneeIds(x).includes(meId))
  const open = mine.filter((x) => x.status !== 'done')
  const urgent = open.filter((x) => x.priority === 'urgent' || x.priority === 'high')
  const review = all.filter((x) => x.status === 'in_review' && x.reviewer_id === meId)
  const created = top.filter((x) => x.created_by === meId)
  const tagged = top.filter((x) => (taggedIds(x).includes(meId) || ownerIds(x).includes(meId)) && !assigneeIds(x).includes(meId))
  return {
    views: { mine, urgent, review, created, tagged } as Record<View, Task[]>,
    counts: {
      mine: open.length,
      urgent: urgent.length,
      review: review.length,
      created: created.filter((x) => x.status !== 'done').length,
      tagged: tagged.filter((x) => x.status !== 'done').length,
    } as Record<View, number>,
  }
}
