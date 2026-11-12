import { ChevronDown, Inbox, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, Skeleton } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { useMe } from '@/features/auth/AuthProvider'
import { useProjects } from '@/features/projects/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { dueBucket, todayISO, type DueBucket } from '@/lib/dates'
import { assigneeIds, type Task } from '@/lib/types'
import { useTasks } from './api'
import { NewTaskDialog } from './NewTaskDialog'
import { useTaskPanel } from './TaskPanel'
import { TaskRow } from './TaskRow'

const ORDER: DueBucket[] = ['overdue', 'today', 'week', 'later', 'none']
const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 }

export function MyTasksPage() {
  const { t } = useT()
  const me = useMe()
  const { data: tasks, isLoading } = useTasks()
  const { data: projects = [] } = useProjects()
  const panel = useTaskPanel()
  const [creating, setCreating] = useState(false)
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])

  const groups = useMemo(() => {
    const today = todayISO()
    const mine = (tasks ?? []).filter((x) => assigneeIds(x).includes(me.id))
    const byBucket = new Map<string, Task[]>()
    const sort = (a: Task, b: Task) =>
      (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
    for (const task of mine.filter((x) => x.status !== 'done')) {
      const b = dueBucket(task.due_date, today)
      byBucket.set(b, [...(byBucket.get(b) ?? []), task])
    }
    const review = (tasks ?? []).filter((x) => x.status === 'in_review' && x.reviewer_id === me.id).sort(sort)
    const done = mine.filter((x) => x.status === 'done' && x.completed_at)
      .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? '')).slice(0, 10)
    return {
      review,
      buckets: ORDER.map((b) => ({ key: b, items: (byBucket.get(b) ?? []).sort(sort) })).filter((g) => g.items.length),
      done,
      total: mine.length + review.length,
    }
  }, [tasks, me.id])

  return (
    <div className="mx-auto max-w-5xl px-3 py-6 sm:px-6">
      <div className="mb-5 flex items-center justify-between">
        <h1 className="text-xl font-semibold">{t('myTasks.title')}</h1>
        <Button variant="primary" onClick={() => setCreating(true)}><Plus /> {t('myTasks.newTask')}</Button>
      </div>

      {isLoading ? (
        <div className="space-y-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
      ) : groups.total === 0 ? (
        <EmptyState icon={<Inbox />} title={t('myTasks.emptyTitle')} hint={t('myTasks.emptyHint')}
          action={<Button variant="primary" onClick={() => setCreating(true)}><Plus /> {t('myTasks.newTask')}</Button>} />
      ) : (
        <div className="space-y-5">
          {groups.review.length > 0 && <Group title={t('myTasks.review')} tone="text-sky-500" items={groups.review} projectById={projectById} onOpen={panel.open} />}
          {groups.buckets.map((g) => (
            <Group key={g.key} title={t(`myTasks.${g.key}`)} tone={g.key === 'overdue' ? 'text-danger' : g.key === 'today' ? 'text-gold' : ''}
              items={g.items} projectById={projectById} onOpen={panel.open} />
          ))}
          {groups.done.length > 0 && <Group title={t('myTasks.doneRecently')} items={groups.done} projectById={projectById} onOpen={panel.open} collapsed />}
        </div>
      )}
      <NewTaskDialog open={creating} onOpenChange={setCreating} />
    </div>
  )
}

function Group({ title, items, tone, projectById, onOpen, collapsed = false }: {
  title: string; items: Task[]; tone?: string; projectById: Map<string, any>; onOpen: (id: string) => void; collapsed?: boolean
}) {
  const [open, setOpen] = useState(!collapsed)
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-surface">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 border-b border-border bg-raised/40 px-4 py-2 text-sm font-semibold">
        <ChevronDown className={cn('size-4 transition-transform', !open && '-rotate-90 rtl:rotate-90')} />
        <span className={tone}>{title}</span>
        <span className="text-xs font-normal text-muted">{items.length}</span>
      </button>
      {open && items.map((task) => (
        <TaskRow key={task.id} task={task} project={task.project_id ? projectById.get(task.project_id) : undefined} onOpen={() => onOpen(task.id)} />
      ))}
    </section>
  )
}
