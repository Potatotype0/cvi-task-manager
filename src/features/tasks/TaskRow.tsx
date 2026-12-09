import { ArrowLeft, CalendarDays, Check, CornerDownRight, MessageSquare, Paperclip, Send, SquareArrowOutUpRight } from 'lucide-react'
import { useRef } from 'react'
import { AvatarStack, Code, PriorityIcon, PriorityPill, projectTint, StatusIcon } from '@/components/ui/bits'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { addDays, dueLabel, nextWorkday, todayISO } from '@/lib/dates'
import { assigneeIds, countOf, taskKey, type Project, type Task } from '@/lib/types'
import { useTask, useUpdateTask } from './api'

export function DueChip({ due, done, className }: { due: string | null; done?: boolean; className?: string }) {
  const { locale } = useT()
  if (!due) return null
  const today = todayISO()
  const tone = done ? 'bg-raised text-subtle'
    : due < today ? 'bg-accent-soft text-accent-ink'
    : due === today ? 'bg-info-soft text-info'
    : 'bg-chip text-fg'
  return (
    <span className={cn('inline-flex h-6 min-w-[64px] items-center justify-center whitespace-nowrap rounded-md px-2 text-xs font-medium', tone, className)}>
      {dueLabel(due, locale, today)}
    </span>
  )
}

/** Checklist, comment and file counts under a title. */
export function TaskMeta({ task, project, showProject = true }: { task: Task; project?: Project; showProject?: boolean }) {
  const comments = countOf(task.comments)
  const files = countOf(task.attachments)
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
      {showProject && project && (
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className="size-2 shrink-0 rounded-[3px]" style={{ background: projectTint(project.id) }} />
          {project.code ? <Code className="text-muted">{project.code}</Code> : <span className="bidi truncate">{project.name}</span>}
        </span>
      )}
      <Code>{taskKey(task)}</Code>
      {comments > 0 && <span className="inline-flex items-center gap-1"><MessageSquare className="size-3.5" /><span className="font-num font-semibold">{comments}</span></span>}
      {files > 0 && <span className="inline-flex items-center gap-1"><Paperclip className="size-3.5" /><span className="font-num font-semibold">{files}</span></span>}
    </span>
  )
}

/** One line in My Tasks, with quick actions on hover. */
export function TaskRow({ task, project, onOpen, changesRequested }: { task: Task; project?: Project; onOpen: () => void; changesRequested?: boolean }) {
  const { t } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const update = useUpdateTask()
  const { data: parent } = useTask(task.parent_id)
  const dateRef = useRef<HTMLInputElement>(null)
  const done = task.status === 'done'
  const mine = assigneeIds(task).includes(me.id)

  // "Done" sends for review when the task needs approval.
  const finish = () => update.mutate({ id: task.id, patch: { status: task.approval_required && task.reviewer_id !== me.id ? 'in_review' : 'done' } })
  const tomorrow = () => update.mutate({ id: task.id, patch: { due_date: nextWorkday(addDays(todayISO(), 1)) } })
  const stop = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn() }
  const action = 'press flex h-9 items-center justify-center gap-1.5 rounded-sm bg-raised px-2.5 text-xs font-semibold hover:bg-sand [&_svg]:size-4'

  return (
    <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      className="group relative flex min-h-[56px] cursor-pointer items-center gap-3.5 border-t border-border/70 px-5 py-2 hover:bg-raised focus-visible:bg-raised">
      <button aria-label={t('task.markDone')} onClick={stop(done ? () => update.mutate({ id: task.id, patch: { status: 'todo' } }) : finish)}
        disabled={!mine && !done} className="press shrink-0 rounded-full">
        <StatusIcon status={task.status} size={20} />
      </button>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={cn('bidi truncate text-sm font-medium leading-6', done && 'text-subtle line-through')}>{task.title}</span>
        <span className="flex items-center gap-3">
          <TaskMeta task={task} project={project} />
          {parent && <span className="bidi inline-flex min-w-0 items-center gap-1 truncate text-xs text-muted"><CornerDownRight className="size-3.5 shrink-0 rtl:-scale-x-100" />{t('task.partOf', { name: parent.title })}</span>}
          {changesRequested && <span className="rounded-sm bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-ink">{t('activity.reviewed_changes_requested')}</span>}
        </span>
      </span>
      <PriorityPill priority={task.priority} className="hidden sm:inline-flex" />
      <DueChip due={task.due_date} done={done} />
      <span className="hidden w-16 justify-end sm:flex"><AvatarStack people={assigneeIds(task).map((id) => byId.get(id))} size={30} /></span>

      {/* Quick actions, shown on hover */}
      {!done && mine && (
        <span className="pointer-events-none absolute end-4 top-1/2 flex -translate-y-1/2 items-center gap-1 rounded-lg border border-line bg-surface p-1 opacity-0 shadow-pop transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
          <button title={task.approval_required ? t('task.sendToReview') : t('task.markDone')} onClick={stop(finish)} className={cn(action, 'w-9 bg-fg px-0 text-bg hover:bg-fg/90')}>
            {task.approval_required ? <Send className="rtl:-scale-x-100" /> : <Check />}
          </button>
          <button onClick={stop(tomorrow)} className={action}><ArrowLeft className="ltr:-scale-x-100" />{t('quick.tomorrow')}</button>
          <span className="relative">
            <button title={t('task.due')} onClick={stop(() => dateRef.current?.showPicker?.())} className={cn(action, 'w-9 px-0')}><CalendarDays /></button>
            <input ref={dateRef} type="date" tabIndex={-1} aria-hidden className="pointer-events-none absolute inset-0 opacity-0"
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => e.target.value && update.mutate({ id: task.id, patch: { due_date: e.target.value } })} />
          </span>
          <button title={t('common.more')} onClick={stop(onOpen)} className={cn(action, 'w-9 px-0')}><SquareArrowOutUpRight className="rtl:-scale-x-100" /></button>
        </span>
      )}
    </div>
  )
}

/** Card on the board: key and priority, title, then due day, counts and people. */
export function TaskCard({ task, onOpen, dragging }: { task: Task; onOpen?: () => void; dragging?: boolean }) {
  const { t } = useT()
  const { byId } = usePeople()
  const done = task.status === 'done'
  const late = !done && !!task.due_date && task.due_date < todayISO()
  const comments = countOf(task.comments)
  const files = countOf(task.attachments)
  const items = task.checklist_items ?? []
  const checked = items.filter((c) => c.done).length
  return (
    <div onClick={onOpen}
      className={cn('flex cursor-pointer select-none flex-col gap-2 rounded-[10px] border bg-surface p-3 transition-colors hover:border-line',
        late ? 'border-accent/30' : 'border-border',
        dragging && 'rotate-1 shadow-pop ring-1 ring-fg/20')}>
      <div className="flex items-center gap-2 text-[11px] text-muted">
        <Code>{taskKey(task)}</Code>
        <span className="flex-1" />
        {task.priority === 'urgent' || task.priority === 'high'
          ? <span className={cn('rounded px-1.5 py-px font-medium', task.priority === 'urgent' ? 'bg-accent-soft text-accent-ink' : 'border border-fg/70 text-fg')}>{t(`priority.${task.priority}`)}</span>
          : <PriorityIcon priority={task.priority} />}
      </div>
      <p className={cn('bidi line-clamp-3 text-sm font-medium leading-6', done && 'text-subtle line-through')}>{task.title}</p>
      {items.length > 0 && (
        <span className="flex items-center gap-2">
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-chip"><span className="block h-full bg-fg" style={{ width: `${(checked / items.length) * 100}%` }} /></span>
          <span dir="ltr" className="font-num text-[11px] text-muted">{checked}/{items.length}</span>
        </span>
      )}
      <div className="flex items-center gap-2.5 text-xs text-muted">
        <DueChip due={task.due_date} done={done} className="min-w-0" />
        <span className="flex-1" />
        {comments > 0 && <span className="inline-flex items-center gap-1"><MessageSquare className="size-3.5" /><span className="font-num">{comments}</span></span>}
        {files > 0 && <span className="inline-flex items-center gap-1"><Paperclip className="size-3.5" /><span className="font-num">{files}</span></span>}
        <AvatarStack people={assigneeIds(task).map((id) => byId.get(id))} size={22} />
      </div>
    </div>
  )
}
