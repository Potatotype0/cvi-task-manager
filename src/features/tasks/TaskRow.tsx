import { AvatarStack, PriorityIcon, STATUS_ICON, Tag } from '@/components/ui/bits'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { dueLabel, todayISO } from '@/lib/dates'
import { assigneeIds, taskKey, type Project, type Task } from '@/lib/types'

export function DueChip({ due, done }: { due: string | null; done?: boolean }) {
  const { locale } = useT()
  if (!due) return null
  const today = todayISO()
  return (
    <span className={cn('whitespace-nowrap text-xs', !done && due < today ? 'font-medium text-danger' : !done && due === today ? 'text-gold' : 'text-muted')}>
      {dueLabel(due, locale, today)}
    </span>
  )
}

/** One line in My Tasks. */
export function TaskRow({ task, project, onOpen }: { task: Task; project?: Project; onOpen: () => void }) {
  const { byId } = usePeople()
  return (
    <button onClick={onOpen}
      className="group flex w-full items-center gap-3 border-b border-border/60 px-3 py-2.5 text-start hover:bg-raised/60 sm:px-4">
      <span className="shrink-0">{STATUS_ICON[task.status]}</span>
      <PriorityIcon priority={task.priority} />
      <span className="hidden w-16 shrink-0 font-mono text-[11px] text-muted sm:inline" dir="ltr">{taskKey(task)}</span>
      <span className={cn('bidi min-w-0 flex-1 truncate text-sm', task.status === 'done' && 'text-muted line-through')}>{task.title}</span>
      {project && <Tag className="hidden max-w-[160px] truncate md:inline-flex">{project.name}</Tag>}
      <DueChip due={task.due_date} done={task.status === 'done'} />
      <AvatarStack people={assigneeIds(task).map((id) => byId.get(id))} />
    </button>
  )
}

/** Card on the board. */
export function TaskCard({ task, onOpen, dragging }: { task: Task; onOpen?: () => void; dragging?: boolean }) {
  const { byId } = usePeople()
  return (
    <div onClick={onOpen}
      className={cn('cursor-pointer select-none rounded-md border border-border bg-surface p-2.5 shadow-sm transition-shadow hover:border-muted/40',
        dragging && 'rotate-1 shadow-xl ring-1 ring-gold/50')}>
      <div className="mb-1 flex items-center gap-1.5">
        <PriorityIcon priority={task.priority} />
        <span className="font-mono text-[10px] text-muted" dir="ltr">{taskKey(task)}</span>
      </div>
      <p className="bidi line-clamp-3 text-sm leading-snug">{task.title}</p>
      {task.tags.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">{task.tags.slice(0, 3).map((g) => <Tag key={g}>#{g}</Tag>)}</div>
      )}
      <div className="mt-2 flex items-center gap-2 text-muted">
        <DueChip due={task.due_date} done={task.status === 'done'} />
        <span className="flex-1" />
        <AvatarStack people={assigneeIds(task).map((id) => byId.get(id))} size={20} />
      </div>
    </div>
  )
}
