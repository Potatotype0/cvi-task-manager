import { ArrowLeft, CalendarDays, Check, CheckSquare, MessageSquare, Paperclip, Send, SquareArrowOutUpRight } from 'lucide-react'
import { useRef } from 'react'
import { AvatarStack, Code, PriorityIcon, PriorityPill, projectTint, StatusIcon, Tag } from '@/components/ui/bits'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { addDays, dueLabel, nextWorkday, todayISO } from '@/lib/dates'
import { assigneeIds, checklistCount, countOf, taskKey, type Project, type Task } from '@/lib/types'
import { useUpdateTask } from './api'

export function DueChip({ due, done, className }: { due: string | null; done?: boolean; className?: string }) {
  const { locale } = useT()
  if (!due) return null
  const today = todayISO()
  const tone = done ? 'bg-raised text-subtle'
    : due < today ? 'bg-accent-soft text-accent-ink'
    : due === today ? 'bg-fg text-bg'
    : 'bg-sand text-fg'
  return (
    <span className={cn('inline-flex h-7 min-w-[76px] items-center justify-center whitespace-nowrap rounded-full px-3 text-xs font-semibold', tone, className)}>
      {dueLabel(due, locale, today)}
    </span>
  )
}

/** Checklist, comment and file counts under a title. */
export function TaskMeta({ task, project, showProject = true }: { task: Task; project?: Project; showProject?: boolean }) {
  const checks = checklistCount(task)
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
      {checks && <span className="inline-flex items-center gap-1"><CheckSquare className="size-3.5" /><span dir="ltr" className="font-num font-semibold">{checks}</span></span>}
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
      className="group relative flex min-h-[64px] cursor-pointer items-center gap-3.5 border-t border-border/70 px-5 py-2.5 hover:bg-raised/70 focus-visible:bg-raised">
      <button aria-label={t('task.markDone')} onClick={stop(done ? () => update.mutate({ id: task.id, patch: { status: 'todo' } }) : finish)}
        disabled={!mine && !done} className="press shrink-0 rounded-full">
        <StatusIcon status={task.status} size={24} />
      </button>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={cn('bidi truncate text-[15px] font-medium leading-6', done && 'text-subtle line-through')}>{task.title}</span>
        <span className="flex items-center gap-3">
          <TaskMeta task={task} project={project} />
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

/** Card on the board. */
export function TaskCard({ task, onOpen, dragging }: { task: Task; onOpen?: () => void; dragging?: boolean }) {
  const { byId } = usePeople()
  const checks = checklistCount(task)
  return (
    <div onClick={onOpen}
      className={cn('cursor-pointer select-none rounded-xl border border-border bg-surface p-3.5 shadow-card transition-shadow hover:border-line',
        dragging && 'rotate-1 shadow-pop ring-1 ring-fg/20')}>
      <div className="mb-1.5 flex items-center gap-2">
        <PriorityIcon priority={task.priority} />
        <Code>{taskKey(task)}</Code>
        {checks && <span className="ms-auto inline-flex items-center gap-1 text-xs text-muted"><CheckSquare className="size-3.5" /><span dir="ltr" className="font-num font-semibold">{checks}</span></span>}
      </div>
      <p className="bidi line-clamp-3 text-sm font-medium leading-6">{task.title}</p>
      {task.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">{task.tags.slice(0, 3).map((g) => <Tag key={g}>#{g}</Tag>)}</div>
      )}
      <div className="mt-3 flex items-center gap-2">
        <DueChip due={task.due_date} done={task.status === 'done'} className="h-6 min-w-0 px-2.5" />
        <span className="flex-1" />
        {countOf(task.comments) > 0 && <span className="inline-flex items-center gap-1 text-xs text-muted"><MessageSquare className="size-3.5" /><span className="font-num">{countOf(task.comments)}</span></span>}
        <AvatarStack people={assigneeIds(task).map((id) => byId.get(id))} size={24} />
      </div>
    </div>
  )
}
