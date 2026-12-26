import { CornerDownRight, ListChecks, MessageSquare, Paperclip } from 'lucide-react'
import { Avatar, Code, PeopleNames, PriorityIcon, PriorityPill, PRIORITY_STYLE, projectTint, StatusIcon } from '@/components/ui/bits'
import { TaskUnread } from '@/features/comments/unread'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { dueLabel, isPastDue, todayISO } from '@/lib/dates'
import { useNow } from '@/lib/useNow'
import { assigneeIds, checklistCount, countOf, taskKey, type Project, type Task } from '@/lib/types'
import { useTask } from './api'

/** The due day; red once the deadline time has passed, and "late today" when that was today. */
export function DueChip({ due, dueAt, done, className }: { due: string | null; dueAt: string | null; done?: boolean; className?: string }) {
  const { t, locale } = useT()
  const now = useNow()
  if (!due) return null
  const today = todayISO()
  const late = !done && isPastDue({ due_at: dueAt, due_date: due }, now)
  const tone = done ? 'bg-raised text-subtle'
    : late ? 'bg-accent-soft text-accent-ink'
    : due === today ? 'bg-info-soft text-info'
    : 'bg-chip text-fg'
  return (
    <span className={cn('inline-flex h-6 min-w-[64px] items-center justify-center whitespace-nowrap rounded-md px-2 text-xs font-medium', tone, className)}>
      {late && due === today ? t('daily.daysLate', { count: 0 }) : dueLabel(due, locale, today)}
    </span>
  )
}

/** Who made the task: a small face and "من محمود". */
export function MadeBy({ task, className }: { task: Pick<Task, 'created_by'>; className?: string }) {
  const { t } = useT()
  const { byId } = usePeople()
  const p = byId.get(task.created_by ?? '')
  if (!p) return null
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1 text-xs text-muted', className)} title={t('task.createdBy', { name: p.full_name })}>
      <Avatar person={p} size={16} />
      <span className="bidi truncate">{t('task.madeByShort', { name: p.full_name.split(/\s+/)[0] })}</span>
    </span>
  )
}

/** Checklist, comment and file counts under a title. */
export function TaskMeta({ task, project, showProject = true }: { task: Task; project?: Project; showProject?: boolean }) {
  const comments = countOf(task.comments)
  const files = countOf(task.attachments)
  const steps = checklistCount(task)
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
      {showProject && project && (
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className="size-2 shrink-0 rounded-[3px]" style={{ background: projectTint(project.id) }} />
          {project.code ? <Code className="text-muted">{project.code}</Code> : <span className="bidi truncate">{project.name}</span>}
        </span>
      )}
      <Code>{taskKey(task)}</Code>
      <MadeBy task={task} />
      {steps && <span className="inline-flex items-center gap-1"><ListChecks className="size-3.5" /><span dir="ltr" className="font-num font-semibold">{steps}</span></span>}
      {comments > 0 && <span className="inline-flex items-center gap-1"><MessageSquare className="size-3.5" /><span className="font-num font-semibold">{comments}</span></span>}
      {files > 0 && <span className="inline-flex items-center gap-1"><Paperclip className="size-3.5" /><span className="font-num font-semibold">{files}</span></span>}
    </span>
  )
}

/** One line in My Tasks. Tap to open; the circle only shows the status. */
export function TaskRow({ task, project, onOpen, changesRequested }: { task: Task; project?: Project; onOpen: () => void; changesRequested?: boolean }) {
  const { t } = useT()
  const { byId } = usePeople()
  const { data: parent } = useTask(task.parent_id)
  const done = task.status === 'done'

  return (
    <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      className="relative flex min-h-[56px] cursor-pointer items-center gap-3 border-t border-border/70 px-3.5 py-2 sm:gap-3.5 sm:px-5 hover:bg-raised focus-visible:bg-raised">
      {/* Only shows the status: finishing and sending for review happen inside the task, so the delivery box is never skipped. */}
      <span className="shrink-0"><StatusIcon status={task.status} size={20} /></span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-2">
          <TaskUnread taskId={task.id} />
          <span className={cn('bidi truncate text-sm font-medium leading-6', done && 'text-subtle line-through')}>{task.title}</span>
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
          <TaskMeta task={task} project={project} />
          {parent && <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-xs text-muted"><CornerDownRight className="size-3.5 shrink-0 rtl:-scale-x-100" /><span className="truncate">{t('task.partOf', { name: parent.title })}</span></span>}
          {changesRequested && <span className="rounded-sm bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-ink">{t('activity.reviewed_changes_requested')}</span>}
        </span>
      </span>
      <PriorityPill priority={task.priority} className="hidden sm:inline-flex" />
      <DueChip due={task.due_date} dueAt={task.due_at} done={done} />
      <span className="hidden w-40 justify-end text-[13px] sm:flex"><PeopleNames people={assigneeIds(task).map((id) => byId.get(id))} size={26} /></span>
    </div>
  )
}

/** Card on the board: key and priority, title, then due day, counts and people. */
export function TaskCard({ task, onOpen, dragging }: { task: Task; onOpen?: () => void; dragging?: boolean }) {
  const { t } = useT()
  const { byId } = usePeople()
  const done = task.status === 'done'
  const now = useNow()
  const late = !done && isPastDue(task, now)
  const comments = countOf(task.comments)
  const files = countOf(task.attachments)
  const items = task.checklist_items ?? []
  const checked = items.filter((c) => c.done).length
  return (
    <div onClick={onOpen} data-status={task.status} data-late={late || undefined}
      className={cn('card-st relative flex cursor-pointer select-none flex-col gap-2 rounded-[10px] border bg-surface p-3 transition-colors hover:border-line',
        late ? 'border-accent/30' : 'border-border',
        dragging && 'rotate-1 shadow-pop ring-1 ring-fg/20')}>
      <TaskUnread taskId={task.id} className="absolute -top-2 end-2 z-10 h-6 min-w-6 text-xs" />
      <div className="flex items-center gap-2 text-[11px] text-muted">
        <Code>{taskKey(task)}</Code>
        <MadeBy task={task} className="text-[11px]" />
        <span className="flex-1" />
        <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-px font-medium', PRIORITY_STYLE[task.priority])}>
          <PriorityIcon priority={task.priority} />{t(`priority.${task.priority}`)}
        </span>
      </div>
      <p className={cn('bidi line-clamp-3 text-sm font-medium leading-6', done && 'text-subtle line-through')}>{task.title}</p>
      {items.length > 0 && (
        <span className="flex items-center gap-2">
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-chip"><span className="block h-full bg-fg" style={{ width: `${(checked / items.length) * 100}%` }} /></span>
          <span dir="ltr" className="font-num text-[11px] text-muted">{checked}/{items.length}</span>
        </span>
      )}
      {/* Who is doing it: faces with names, so nobody has to guess from initials. */}
      {assigneeIds(task).length > 0 && (
        <PeopleNames people={assigneeIds(task).map((id) => byId.get(id))} size={22} className="text-[12.5px]" />
      )}
      <div className="flex items-center gap-2.5 text-xs text-muted">
        <DueChip due={task.due_date} dueAt={task.due_at} done={done} className="min-w-0" />
        <span className="flex-1" />
        {comments > 0 && <span className="inline-flex items-center gap-1"><MessageSquare className="size-3.5" /><span className="font-num">{comments}</span></span>}
        {files > 0 && <span className="inline-flex items-center gap-1"><Paperclip className="size-3.5" /><span className="font-num">{files}</span></span>}
      </div>
    </div>
  )
}
