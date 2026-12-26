/** What the phone's screens decide, kept apart from how they look. */
import { isPastDue, weekEndOf } from '@/lib/dates'
import { assigneeIds, changesRequested, type Task } from '@/lib/types'

const dueMs = (x: Task) => (x.due_at ? Date.parse(x.due_at) : x.due_date ? Date.parse(`${x.due_date}T16:00:00+03:00`) : Infinity)

/** My open work, split by when it is due. Work already handed in waits on someone else, not on me. */
export function groupMine(tasks: Task[], meId: string, today: string, now: number) {
  const all = tasks.filter((x) => assigneeIds(x).includes(meId) && x.status !== 'done').sort((a, b) => dueMs(a) - dueMs(b))
  const mine = all.filter((x) => x.status !== 'in_review')
  const late = mine.filter((x) => isPastDue(x, now))
  const rest = mine.filter((x) => !isPastDue(x, now))
  const end = weekEndOf(today)
  const todayList = rest.filter((x) => x.due_date === today)
  const week = rest.filter((x) => x.due_date && x.due_date > today && x.due_date <= end)
  const later = rest.filter((x) => !x.due_date || x.due_date > end)
  return { late, today: todayList, week, later, waiting: all.filter((x) => x.status === 'in_review'), focus: late[0] ?? todayList[0] ?? mine.find(changesRequested) ?? week[0] ?? later[0] }
}

/** The pages made for the phone keep their list on screen beside a task when a Fold is open. */
export const besideList = (path: string) => /^\/(my|daily|tasks|projects)(\/|$)/.test(path)
