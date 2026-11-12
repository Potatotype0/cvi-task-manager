import { Building2, FolderPlus, MapPin } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Avatar, EmptyState, Skeleton, Tag } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useTasks } from '@/features/tasks/api'
import { useT } from '@/i18n'
import { todayISO } from '@/lib/dates'
import { canCreateProject } from '@/lib/permissions'
import { useProjects } from './api'
import { ProjectDialog } from './ProjectDialog'

export function ProjectsPage() {
  const { t, pick } = useT()
  const me = useMe()
  const navigate = useNavigate()
  const { data: projects, isLoading } = useProjects()
  const { data: tasks = [] } = useTasks()
  const { byId, deptById } = usePeople()
  const [creating, setCreating] = useState(false)
  const [showArchived, setShowArchived] = useState(false)

  const stats = useMemo(() => {
    const m = new Map<string, { total: number; done: number; late: number }>()
    const today = todayISO()
    for (const x of tasks) {
      if (!x.project_id || x.parent_id) continue
      const s = m.get(x.project_id) ?? { total: 0, done: 0, late: 0 }
      s.total++
      if (x.status === 'done') s.done++
      else if (x.due_date && x.due_date < today) s.late++
      m.set(x.project_id, s)
    }
    return m
  }, [tasks])

  const list = (projects ?? []).filter((p) => showArchived || !p.archived_at)

  return (
    <div className="mx-auto max-w-6xl px-3 py-6 sm:px-6">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="flex-1 text-xl font-semibold">{t('projects.title')}</h1>
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="accent-[hsl(var(--gold))]" />
          {t('projects.showArchived')}
        </label>
        {canCreateProject(me) && <Button variant="primary" onClick={() => setCreating(true)}><FolderPlus /> {t('projects.new')}</Button>}
      </div>

      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-40" />)}</div>
      ) : list.length === 0 ? (
        <EmptyState icon={<Building2 />} title={t('projects.empty')} hint={t('projects.emptyHint')}
          action={canCreateProject(me) && <Button variant="primary" onClick={() => setCreating(true)}><FolderPlus /> {t('projects.new')}</Button>} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((p) => {
            const s = stats.get(p.id) ?? { total: 0, done: 0, late: 0 }
            const pct = s.total ? Math.round((s.done / s.total) * 100) : 0
            return (
              <Link key={p.id} to={`/projects/${p.id}`}
                className="group flex flex-col rounded-lg border border-border bg-surface p-4 transition-colors hover:border-gold/50">
                <div className="mb-2 flex items-center gap-2">
                  {p.code && <span className="font-mono text-[11px] text-muted" dir="ltr">{p.code}</span>}
                  <Tag>{t(`projectType.${p.type}`)}</Tag>
                  {p.archived_at ? <Tag>{t('projects.archived')}</Tag> : p.status !== 'active' && <Tag>{t(`projectStatus.${p.status}`)}</Tag>}
                </div>
                <h2 className="bidi line-clamp-2 font-semibold group-hover:text-gold">{p.name}</h2>
                <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted">
                  {p.client_name && <span className="bidi">{p.client_name}</span>}
                  {p.location && <span className="bidi inline-flex items-center gap-1"><MapPin className="size-3" />{p.location}</span>}
                  {p.department_id && <span>{pick(deptById.get(p.department_id))}</span>}
                </div>
                <div className="mt-auto pt-4">
                  <div className="mb-1.5 flex justify-between text-xs text-muted">
                    <span>{t('projects.progress', { done: s.done, total: s.total })}</span>
                    {s.late > 0 && <span className="text-danger">{t('myTasks.overdue')} {s.late}</span>}
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-raised">
                    <div className="h-full rounded-full bg-gold" style={{ width: `${pct}%` }} />
                  </div>
                  {p.lead_id && <div className="mt-3 flex items-center gap-2 text-xs text-muted"><Avatar person={byId.get(p.lead_id)} size={20} />{byId.get(p.lead_id)?.full_name}</div>}
                </div>
              </Link>
            )
          })}
        </div>
      )}
      <ProjectDialog open={creating} onOpenChange={setCreating} onSaved={(p) => navigate(`/projects/${p.id}`)} />
    </div>
  )
}
