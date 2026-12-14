/**
 * "المنجزة": every finished task I may see, newest first, grouped by month.
 * Search by title, and narrow by person, project or company. Nothing finished is lost:
 * the all-projects lists only keep the last 30 days, this page keeps everything.
 */
import { CheckCheck, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, Skeleton } from '@/components/ui/bits'
import { Input, Select } from '@/components/ui/input'
import { usePeople } from '@/features/people/api'
import { useProjects } from '@/features/projects/api'
import { useT } from '@/i18n'
import { TIME_ZONE } from '@/lib/dates'
import { assigneeIds, taskKey, type Task } from '@/lib/types'
import { useDoneTasks } from './api'
import { useTaskPanel } from './TaskPanel'
import { TaskRow } from './TaskRow'

export function DonePage() {
  const { t, locale } = useT()
  const panel = useTaskPanel()
  const { data: tasks = [], isLoading } = useDoneTasks()
  const { data: projects = [] } = useProjects()
  const { active } = usePeople()
  const [q, setQ] = useState('')
  const [person, setPerson] = useState('')
  const [project, setProject] = useState('')
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])

  const months = useMemo(() => {
    const s = q.trim().toLowerCase()
    const list = tasks.filter((x) => !x.parent_id
      && (!s || x.title.toLowerCase().includes(s) || taskKey(x).toLowerCase().includes(s))
      && (!person || assigneeIds(x).includes(person))
      && (!project || (project === 'none' ? !x.project_id : x.project_id === project)))
    const fmt = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { month: 'long', year: 'numeric', timeZone: TIME_ZONE })
    const groups = new Map<string, Task[]>()
    for (const x of list) {
      const key = x.completed_at ? fmt.format(new Date(x.completed_at)) : '—'
      groups.set(key, [...(groups.get(key) ?? []), x])
    }
    return [...groups.entries()]
  }, [tasks, q, person, project, locale])

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 px-3 py-6 sm:px-6">
      <h1 className="flex items-center gap-2 text-xl font-semibold"><CheckCheck className="size-5" /> {t('nav.done')}</h1>
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('common.search')} className="ps-9" dir="auto" />
        </div>
        <Select value={person} onChange={(e) => setPerson(e.target.value)} className="w-auto">
          <option value="">{t('done.everyone')}</option>
          {active.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
        </Select>
        <Select value={project} onChange={(e) => setProject(e.target.value)} className="w-auto max-w-[220px]">
          <option value="">{t('done.allProjects')}</option>
          <option value="none">{t('task.noProject')}</option>
          {projects.filter((p) => !p.deleted_at).map((p) => <option key={p.id} value={p.id}>{p.code ? `${p.code} · ` : ''}{p.name}</option>)}
        </Select>
      </div>
      {isLoading ? <Skeleton className="h-40" /> : months.length === 0 ? <EmptyState title={t('done.empty')} /> : months.map(([month, items]) => (
        <section key={month} className="card overflow-hidden">
          <h2 className="flex h-12 items-center gap-2.5 px-5 text-base font-semibold">
            {month}<span className="rounded-full bg-sand px-2.5 py-px font-num text-xs font-bold">{items.length}</span>
          </h2>
          {items.map((x) => (
            <TaskRow key={x.id} task={x} project={x.project_id ? projectById.get(x.project_id) : undefined} onOpen={() => panel.open(x.id)} />
          ))}
        </section>
      ))}
    </div>
  )
}
