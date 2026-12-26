/** One company: its projects, and every task for it (direct or through a project), active or finished. */
import { ArrowRight, Briefcase, Pencil, Phone, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { EmptyState, projectTint, Skeleton } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { useMe } from '@/features/auth/AuthProvider'
import { useProjects } from '@/features/projects/api'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { TaskRow } from '@/features/tasks/TaskRow'
import { NewTaskDialog } from '@/features/tasks/NewTaskDialog'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { isManagerRole } from '@/lib/permissions'
import { useCompanies, useCompanyTasks } from './api'
import { CompanyDialog } from './CompaniesPage'

export function CompanyPage() {
  const { id } = useParams()
  const { t } = useT()
  const me = useMe()
  const panel = useTaskPanel()
  const [params, setParams] = useSearchParams()
  const show = params.get('show') === 'done' ? 'done' : 'active'
  const { data: companies = [], isLoading } = useCompanies()
  const { data: allProjects = [] } = useProjects()
  const company = companies.find((c) => c.id === id)
  const projects = useMemo(() => allProjects.filter((p) => p.company_id === id && !p.deleted_at), [allProjects, id])
  const projectById = useMemo(() => new Map(allProjects.map((p) => [p.id, p])), [allProjects])
  const { data: tasks = [], isLoading: loadingTasks } = useCompanyTasks(id, projects)
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)

  if (isLoading) return <div className="p-6"><Skeleton className="h-40" /></div>
  if (!company) return <EmptyState title={t('companies.notFound')} />

  const done = tasks.filter((x) => x.status === 'done')
  const active = tasks.filter((x) => x.status !== 'done')
  const list = show === 'done' ? done : active

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5 px-3 py-6 sm:px-6">
      <Link to="/companies" className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-fg">
        <ArrowRight className="size-4 ltr:rotate-180" />{t('companies.title')}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="bidi flex items-center gap-2 text-2xl font-semibold"><Briefcase className="size-5 shrink-0" />{company.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-muted">
            {company.phone && <a href={`tel:${company.phone}`} dir="ltr" className="inline-flex items-center gap-1 hover:text-fg"><Phone className="size-3.5" />{company.phone}</a>}
            {company.notes && <span className="bidi">{company.notes}</span>}
          </div>
        </div>
        <div className="flex gap-2">
          {isManagerRole(me) && <Button variant="ghost" onClick={() => setEditing(true)}><Pencil className="size-4" />{t('common.edit')}</Button>}
          <Button variant="primary" onClick={() => setAdding(true)}><Plus className="size-4" />{t('companies.addTask')}</Button>
        </div>
      </div>

      {projects.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-[13px] font-semibold text-muted">{t('nav.projects')}</h2>
          <div className="flex flex-wrap gap-2">
            {projects.map((p) => (
              <Link key={p.id} to={`/projects/${p.id}`} className="inline-flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-1.5 text-sm hover:bg-raised">
                <span className={cn('size-2.5 rounded-full', projectTint(p.id))} />
                <span className="bidi">{p.code ? `${p.code} · ` : ''}{p.name}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-2.5">
          <div className="flex rounded-[9px] bg-chip p-[3px]">
            {(['active', 'done'] as const).map((s) => (
              <button key={s} onClick={() => setParams((p) => { if (s === 'active') p.delete('show'); else p.set('show', s); return p })}
                className={cn('flex h-10 md:h-[30px] items-center gap-1.5 rounded-[7px] px-3 text-[13px] text-muted', show === s && 'bg-surface font-medium text-fg shadow-[0_1px_2px_rgba(0,0,0,.08)]')}>
                {t(`done.show_${s}`)}<span className="font-num text-xs opacity-70">{s === 'done' ? done.length : active.length}</span>
              </button>
            ))}
          </div>
        </div>
        {loadingTasks ? <Skeleton className="m-4 h-24" /> : list.length === 0
          ? <div className="px-5 pb-6 pt-2 text-sm text-muted">{show === 'done' ? t('companies.noneDone') : t('companies.noneActive')}</div>
          : list.map((x) => <TaskRow key={x.id} task={x} project={x.project_id ? projectById.get(x.project_id) : undefined} onOpen={() => panel.open(x.id)} />)}
      </section>

      <CompanyDialog company={company} open={editing} onOpenChange={setEditing} />
      <NewTaskDialog open={adding} onOpenChange={setAdding} defaults={{ companyId: company.id }} />
    </div>
  )
}
