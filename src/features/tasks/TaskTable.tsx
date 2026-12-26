import { ArrowDownUp, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { PeopleNames } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { canManageTask } from '@/lib/permissions'
import { assigneeIds, PRIORITIES, STATUSES, taskKey, type Phase, type Priority, type Project, type Task, type TaskStatus } from '@/lib/types'
import { useBulkUpdate, useUpdateTask } from './api'
import { DateInput, PriorityPicker, StatusPicker } from './pickers'
import { useTaskPanel } from './TaskPanel'
import { TaskUnread } from '@/features/comments/unread'
import { DueChip, TaskRow } from './TaskRow'
import { useNarrow } from '@/lib/viewport'

type SortKey = 'number' | 'title' | 'status' | 'priority' | 'due_date' | 'phase'
const STATUS_RANK = Object.fromEntries(STATUSES.map((s, i) => [s, i]))
const PRIORITY_RANK = Object.fromEntries(PRIORITIES.map((p, i) => [p, i]))

/** Sortable table with inline edits and bulk changes. */
export function TaskTable({ tasks, phases }: { tasks: Task[]; project: Project; phases: Phase[] }) {
  const { t, pick } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const panel = useTaskPanel()
  const update = useUpdateTask()
  const bulk = useBulkUpdate()
  const narrow = useNarrow()
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'status', dir: 1 })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const phaseById = useMemo(() => new Map(phases.map((p) => [p.id, p])), [phases])

  const rows = useMemo(() => {
    const val = (x: Task): string | number => {
      switch (sort.key) {
        case 'status': return STATUS_RANK[x.status]
        case 'priority': return PRIORITY_RANK[x.priority]
        case 'due_date': return x.due_date ?? '9999'
        case 'phase': return phaseById.get(x.phase_id ?? '')?.position ?? 99
        case 'title': return x.title.toLowerCase()
        default: return x.number
      }
    }
    return [...tasks].sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : a.number - b.number) * sort.dir)
  }, [tasks, sort, phaseById])

  const manageable = (x: Task) => canManageTask(me, x)
  const toggleAll = () => setSelected(selected.size === rows.length ? new Set() : new Set(rows.map((r) => r.id)))
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const applyBulk = (patch: Partial<Task>) => { bulk.mutate({ ids: [...selected], patch }); if ('deleted_at' in patch) setSelected(new Set()) }

  const Head = ({ k, children, className }: { k: SortKey; children: React.ReactNode; className?: string }) => (
    <th className={cn('px-2 py-2 text-start font-medium', className)}>
      <button onClick={() => setSort((s) => ({ key: k, dir: s.key === k ? (-s.dir as 1 | -1) : 1 }))}
        className={cn('inline-flex items-center gap-1 hover:text-fg', sort.key === k && 'text-fg')}>
        {children} {sort.key === k && <ArrowDownUp className="size-3" />}
      </button>
    </th>
  )

  // Phone: a table this wide would hide most of its columns; a row per task shows it all, and a tap opens it.
  if (narrow) {
    return (
      <div className="px-3 pb-6 sm:px-6">
        <label className="mb-2 flex items-center gap-2 text-xs text-muted">{t('folder.sortBy')}
          <select value={sort.key} onChange={(e) => setSort({ key: e.target.value as SortKey, dir: 1 })} className="h-10 rounded-md border border-line bg-surface px-2 text-fg">
            {([['status', 'task.status'], ['due_date', 'task.due'], ['priority', 'task.priority'], ['title', 'task.title'], ['phase', 'task.phase']] as const).map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}
          </select>
        </label>
        <div className="card overflow-hidden [&>*:first-child]:border-t-0">
          {rows.map((x) => <TaskRow key={x.id} task={x} onOpen={() => panel.open(x.id)} />)}
        </div>
      </div>
    )
  }

  return (
    <div className="px-3 pb-20 sm:px-6">
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b border-border text-xs text-muted">
            <tr>
              <th className="w-8 px-3"><input type="checkbox" checked={selected.size > 0 && selected.size === rows.length} onChange={toggleAll} className="accent-[hsl(var(--gold))]" /></th>
              <Head k="number" className="w-20">#</Head>
              <Head k="title">{t('task.title')}</Head>
              <Head k="status" className="w-36">{t('task.status')}</Head>
              <Head k="priority" className="w-32">{t('task.priority')}</Head>
              <th className="w-24 px-2 text-start font-medium">{t('task.assignees')}</th>
              <Head k="due_date" className="w-36">{t('task.due')}</Head>
              <Head k="phase" className="w-40">{t('task.phase')}</Head>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => {
              const can = manageable(x)
              const isMine = assigneeIds(x).includes(me.id)
              return (
                <tr key={x.id} className={cn('border-b border-border/60 last:border-0 hover:bg-raised/40', selected.has(x.id) && 'bg-sand')}>
                  <td className="px-3"><input type="checkbox" checked={selected.has(x.id)} onChange={() => toggle(x.id)} className="accent-[hsl(var(--gold))]" /></td>
                  <td className="px-2 font-num text-[11px] font-semibold text-subtle" dir="ltr">{taskKey(x)}</td>
                  <td className="px-2">
                    <span className="flex items-center gap-2">
                      <TaskUnread taskId={x.id} />
                      <button onClick={() => panel.open(x.id)} className={cn('bidi line-clamp-1 text-start hover:underline', x.status === 'done' && 'text-muted line-through')}>{x.title}</button>
                    </span>
                  </td>
                  <td className="px-1"><StatusPicker value={x.status} disabled={!can && !isMine} onChange={(s) => update.mutate({ id: x.id, patch: { status: s } })} /></td>
                  <td className="px-1"><PriorityPicker value={x.priority} disabled={!can} onChange={(p) => update.mutate({ id: x.id, patch: { priority: p } })} /></td>
                  <td className="max-w-48 px-2"><PeopleNames people={assigneeIds(x).map((id) => byId.get(id))} /></td>
                  <td className="px-1">
                    {can ? <DateInput value={x.due_date} onChange={(v) => update.mutate({ id: x.id, patch: { due_date: v } })} />
                      : <span className="px-1.5"><DueChip due={x.due_date} dueAt={x.due_at} done={x.status === 'done'} /></span>}
                  </td>
                  <td className="truncate px-2 text-xs text-muted">{pick(phaseById.get(x.phase_id ?? ''))}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-5 z-30 mx-auto flex w-fit flex-wrap items-center gap-2 rounded-2xl bg-fg px-3 py-2 text-bg shadow-2xl [&_select]:text-fg [&_input]:text-fg">
          <span className="text-sm font-medium">{t('bulk.selected', { n: selected.size })}</span>
          <select defaultValue="" onChange={(e) => e.target.value && applyBulk({ status: e.target.value as TaskStatus })}
            className="h-8 rounded border border-border bg-surface px-2 text-sm">
            <option value="" disabled>{t('task.status')}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </select>
          <select defaultValue="" onChange={(e) => e.target.value && applyBulk({ priority: e.target.value as Priority })}
            className="h-8 rounded border border-border bg-surface px-2 text-sm">
            <option value="" disabled>{t('task.priority')}</option>
            {PRIORITIES.map((p) => <option key={p} value={p}>{t(`priority.${p}`)}</option>)}
          </select>
          <input type="date" onChange={(e) => e.target.value && applyBulk({ due_date: e.target.value })} title={t('task.due')}
            className="h-8 rounded border border-border bg-surface px-2 text-sm" />
          <select defaultValue="" onChange={(e) => applyBulk({ phase_id: e.target.value || null })}
            className="h-8 rounded border border-border bg-surface px-2 text-sm">
            <option value="" disabled>{t('task.phase')}</option>
            {phases.map((p) => <option key={p.id} value={p.id}>{pick(p)}</option>)}
          </select>
          <Button size="sm" variant="ghost" className="text-accent" onClick={() => applyBulk({ deleted_at: new Date().toISOString() })}><Trash2 /></Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}><X /> {t('bulk.clear')}</Button>
        </div>
      )}
    </div>
  )
}
