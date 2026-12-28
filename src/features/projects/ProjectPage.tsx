import { ArrowLeft, Columns3, FolderTree, LayoutList, Plus, Settings, Star, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Avatar, EmptyState, Skeleton } from '@/components/ui/bits'
import { MenuItem } from '@/components/ui/menu'
import { usePeople } from '@/features/people/api'
import { assigneeIds } from '@/lib/types'
import { togglePin, usePins } from './pins'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input, Select } from '@/components/ui/input'
import { useMe } from '@/features/auth/AuthProvider'
import { useTasks } from '@/features/tasks/api'
import { Board } from '@/features/tasks/Board'
import { NewTaskDialog, type NewTaskDefaults } from '@/features/tasks/NewTaskDialog'
import { TaskTable } from '@/features/tasks/TaskTable'
import { ProjectExports } from '@/features/tasks/Export'
import { useT } from '@/i18n'
import { useCompanies } from '@/features/companies/api'
import { cn } from '@/lib/cn'
import { isManagerRole, managesProject } from '@/lib/permissions'
import { STATUSES, type TaskStatus } from '@/lib/types'
import { useColumns, useDeleteColumn, useDeletePhase, usePhases, useProject, useSaveColumn, useSavePhase, useSaveProject } from './api'
import { FolderStatus } from './FolderStatus'
import { PartsDialog } from './PartsDialog'
import { ProjectDialog } from './ProjectDialog'
import { useRounds } from './lifecycleApi'
import { LifecycleActions, RoundTabs, SinceYouLeftCard, StallBanner } from './ProjectLife'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { PhoneProject } from '@/features/phone/PhoneProjects'
import { usePhone } from '@/lib/viewport'

export function ProjectPage() {
  const { id = '' } = useParams()
  const { t, pick } = useT()
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'list' ? 'list' : 'board'
  // Active, finished or all of the project's tasks.
  const show = (['active', 'done'] as const).find((s) => s === params.get('show')) ?? 'all'
  const { data: project, isLoading } = useProject(id)
  const { data: companies = [] } = useCompanies()
  const company = companies.find((c) => c.id === project?.company_id)
  const { data: tasks = [] } = useTasks(id)
  const { data: phases = [] } = usePhases(id)
  const { data: columns = [] } = useColumns(id)
  const [phase, setPhase] = useState('')
  const [newTask, setNewTask] = useState<NewTaskDefaults | null>(null)
  const [editing, setEditing] = useState(false)
  const [structure, setStructure] = useState(false)
  const { data: rounds = [] } = useRounds(id)
  const [roundPick, setRoundPick] = useState<string | null>(null)
  const panel = useTaskPanel()
  const round = roundPick ?? rounds[rounds.length - 1]?.id ?? null
  const roundClosed = !!rounds.find((r) => r.id === round)?.closed_at

  const inRound = useMemo(() => tasks.filter((x) => (!phase || x.phase_id === phase) && (!round || !x.round_id || x.round_id === round)), [tasks, phase, round])
  const visible = useMemo(() => inRound.filter((x) => show === 'all' || (show === 'done') === (x.status === 'done')), [inRound, show])
  const showCount = { all: inRound.length, done: inRound.filter((x) => x.status === 'done').length, active: inRound.filter((x) => x.status !== 'done').length }
  const pins = usePins()
  const phone = usePhone()
  const { byId } = usePeople()
  const team = useMemo(() => {
    const m = new Map<string, number>()
    for (const x of tasks) {
      if (x.status === 'done') continue
      for (const pid of assigneeIds(x)) m.set(pid, (m.get(pid) ?? 0) + 1)
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [tasks])

  if (isLoading) return <div className="p-6"><Skeleton className="h-10 w-72" /></div>
  if (!project) return <EmptyState title={t('errors.notAllowed')} />

  const manage = managesProject(me, project) || project.created_by === me.id
  const done = showCount.done
  // A big project opens its parts right after it is made (?parts=1).
  const parts = params.get('parts') === '1'
  const setParts = (on: boolean) => setParams((p) => { if (on) p.set('parts', '1'); else p.delete('parts'); return p }, { replace: true })
  const partsItem = isManagerRole(me) && (project.folder_id || project.folder_path) && <MenuItem onSelect={() => setParts(true)}><FolderTree /> {t('namer.parts')}</MenuItem>
  const setView = (v: string) => setParams((p) => { p.set('view', v); return p })

  if (phone) {
    return (
      <>
        <PhoneProject project={project} columns={columns} tasks={inRound} phases={phases} phase={phase} onPhase={setPhase} team={team}
          rounds={rounds.length > 1 ? <RoundTabs rounds={rounds} value={round} onChange={setRoundPick} /> : null}
          menu={manage && <div className="flex items-center gap-1 pe-1 [&>button]:min-h-11 [&>button]:min-w-11"><LifecycleActions project={project} rounds={rounds} tasks={tasks} menuItems={<>
            {partsItem}
            <MenuItem onSelect={() => setStructure(true)}><Columns3 /> {t('projects.phases')}</MenuItem>
            <MenuItem onSelect={() => setEditing(true)}><Settings /> {t('projects.settings')}</MenuItem>
          </>} /></div>}
          banner={<><div className="px-5 empty:hidden"><FolderStatus projectId={id} /></div><StallBanner project={project} canRun={manage} /><SinceYouLeftCard project={project} tasks={tasks} onOpenTask={panel.open} /></>} />
        <ProjectDialog open={editing} onOpenChange={setEditing} project={project} />
        <PartsDialog open={parts && !!partsItem} onOpenChange={setParts} project={project} />
        <StructureDialog open={structure} onOpenChange={setStructure} projectId={id} />
      </>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <div className="px-3 pb-3 pt-5 sm:px-8">
        <nav aria-label={t('projects.title')} className="mb-2.5 flex items-center gap-1.5 text-[13px] text-muted">
          <Link to="/projects" className="inline-flex items-center gap-1 text-info hover:underline">
            <ArrowLeft className="size-3.5 rtl:-scale-x-100" /> {t('projects.title')}
          </Link>
          {project.code && <><span>/</span><span dir="ltr" className="font-num">{project.code}</span></>}
        </nav>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 basis-full space-y-2 sm:flex-1 sm:basis-0">
            <h1 className="bidi line-clamp-2 text-[22px] font-semibold leading-tight sm:truncate sm:text-[26px]">{project.name}</h1>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className={cn('rounded-md px-2 py-0.5', project.status === 'on_hold' ? 'bg-info-soft text-info' : 'bg-chip')}>{t(`projectStatus.${project.status}`)}</span>
              <span className="rounded-md border border-line px-2 py-0.5">{t(`projectType.${project.type}`)}</span>
              {project.location && <span className="bidi rounded-md border border-line px-2 py-0.5">{project.location}</span>}
              {project.client_name && <span className="bidi rounded-md border border-line px-2 py-0.5">{project.client_name}</span>}
              {company && <Link to={`/companies/${company.id}`} className="bidi rounded-md border border-line px-2 py-0.5 hover:bg-raised">{company.name}</Link>}
              <span className="flex items-center gap-2 ps-2 text-muted">
                <span className="h-1.5 w-24 overflow-hidden rounded-full bg-chip"><span className="block h-full bg-fg" style={{ width: `${inRound.length ? (100 * done) / inRound.length : 0}%` }} /></span>
                <span>{t('projects.progress', { done, total: inRound.length })}</span>
              </span>
            </div>
            {/* Who is working on this project, with how many open tasks each has here. */}
            {team.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-xs text-muted">{t('projects.team')}</span>
                {team.map(([pid, n]) => (
                  <span key={pid} className="flex items-center gap-1.5 rounded-full bg-chip py-0.5 pe-2.5 ps-0.5 text-xs">
                    <Avatar person={byId.get(pid)} size={22} />
                    <span className="bidi">{byId.get(pid)?.full_name.split(/\s+/)[0] ?? '—'}</span>
                    <span className="font-num text-muted">{n}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
          <button onClick={() => togglePin(project.id)} aria-pressed={pins.includes(project.id)} title={pins.includes(project.id) ? t('nav.unpin') : t('nav.pin')}
            className="grid size-10 place-items-center rounded-md text-muted hover:bg-raised hover:text-fg md:size-8">
            <Star className={cn('size-4', pins.includes(project.id) && 'fill-fg text-fg')} />
          </button>
          {manage && (
            <LifecycleActions project={project} rounds={rounds} tasks={tasks} menuItems={<>
              {partsItem}
              <MenuItem onSelect={() => setStructure(true)}><Columns3 /> {t('projects.phases')}</MenuItem>
              <MenuItem onSelect={() => setEditing(true)}><Settings /> {t('projects.settings')}</MenuItem>
            </>} />
          )}
          {project.status !== 'completed' && <Button variant="primary" onClick={() => setNewTask({ projectId: id, phaseId: phase || null })}><Plus /> {t('task.new')}</Button>}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <div className="flex rounded-[9px] bg-chip p-[3px]">
            {(['board', 'list'] as const).map((v) => (
              <button key={v} onClick={() => setView(v)}
                className={cn('flex h-10 items-center gap-1.5 rounded-[7px] px-3.5 md:h-[30px] text-[13px] text-muted', view === v && 'bg-surface font-medium text-fg shadow-[0_1px_2px_rgba(0,0,0,.08)]')}>
                {v === 'board' ? <Columns3 className="size-4" /> : <LayoutList className="size-4" />} {t(`projects.${v}`)}
              </button>
            ))}
          </div>
          <div className="flex rounded-[9px] bg-chip p-[3px]">
            {(['active', 'done', 'all'] as const).map((s) => (
              <button key={s} onClick={() => setParams((p) => { if (s === 'all') p.delete('show'); else p.set('show', s); return p })}
                className={cn('flex h-10 items-center gap-1.5 rounded-[7px] px-3 text-[13px] md:h-[30px] text-muted', show === s && 'bg-surface font-medium text-fg shadow-[0_1px_2px_rgba(0,0,0,.08)]')}>
                {t(`done.show_${s}`)}<span className="font-num text-xs opacity-70">{showCount[s]}</span>
              </button>
            ))}
          </div>
          <RoundTabs rounds={rounds} value={round} onChange={setRoundPick} />
          {roundClosed && <span className="rounded-full bg-raised px-3 py-1 text-xs text-muted">{t('projects.roundClosed')}</span>}
          <Select value={phase} onChange={(e) => setPhase(e.target.value)} className="h-10 w-auto md:h-8">
            <option value="">{t('projects.allPhases')}</option>
            {phases.map((p) => <option key={p.id} value={p.id}>{pick(p)}</option>)}
          </Select>
          <ProjectExports projectId={id} projectName={project.name} />
        </div>
      </div>

      <div className="px-3 pb-3 empty:hidden sm:px-8"><FolderStatus projectId={id} /></div>
      <StallBanner project={project} canRun={manage} />
      <SinceYouLeftCard project={project} tasks={tasks} onOpenTask={panel.open} />

      <div className="min-h-0 flex-1">
        {view === 'board'
          ? <Board columns={columns} tasks={visible} onAdd={(col) => setNewTask({ projectId: id, status: col.status, columnId: col.id, phaseId: phase || null })} />
          : <TaskTable tasks={visible} project={project} phases={phases} />}
      </div>

      <NewTaskDialog open={!!newTask} onOpenChange={(o) => !o && setNewTask(null)} defaults={newTask ?? {}} />
      <ProjectDialog open={editing} onOpenChange={setEditing} project={project} />
      <PartsDialog open={parts && !!partsItem} onOpenChange={setParts} project={project} />
      <StructureDialog open={structure} onOpenChange={setStructure} projectId={id} />
    </div>
  )
}

/** Rename/add/remove phases and extra board columns. */
function StructureDialog({ open, onOpenChange, projectId }: { open: boolean; onOpenChange: (o: boolean) => void; projectId: string }) {
  const { t, locale, pick } = useT()
  const { data: phases = [] } = usePhases(projectId)
  const { data: columns = [] } = useColumns(projectId)
  const { data: project } = useProject(projectId)
  const savePhase = useSavePhase(projectId)
  const delPhase = useDeletePhase(projectId)
  const saveCol = useSaveColumn(projectId)
  const delCol = useDeleteColumn(projectId)
  const saveProject = useSaveProject()
  const [phaseName, setPhaseName] = useState('')
  const [colName, setColName] = useState('')
  const [colStatus, setColStatus] = useState<TaskStatus>('in_progress')
  const nameField = locale === 'ar' ? 'name_ar' : 'name_en'

  const addPhase = () => {
    if (!phaseName.trim()) return
    savePhase.mutate({ name_ar: phaseName.trim(), name_en: phaseName.trim(), position: phases.length + 1 })
    setPhaseName('')
  }
  const addColumn = () => {
    if (!colName.trim()) return
    const core = columns.find((c) => c.is_core && c.status === colStatus)
    saveCol.mutate({ name_ar: colName.trim(), name_en: colName.trim(), status: colStatus, position: (core?.position ?? 0) + 5 })
    setColName('')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('projects.settings')} className="max-w-xl">
      <div className="space-y-6">
        <section>
          <h3 className="mb-2 text-sm font-semibold">{t('projects.phases')}</h3>
          <ul className="space-y-1">
            {phases.map((p) => (
              <li key={p.id} className="group flex items-center gap-2">
                <span className="w-5 text-xs text-muted">{p.position}</span>
                <Input defaultValue={pick(p)} key={pick(p)} className="bidi h-8" dir="auto"
                  onBlur={(e) => e.target.value.trim() && e.target.value !== pick(p) && savePhase.mutate({ id: p.id, [nameField]: e.target.value.trim() })} />
                <button onClick={() => delPhase.mutate(p.id)} className="tap rounded p-1.5 text-muted hover:text-danger"><Trash2 className="size-4" /></button>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <Input value={phaseName} onChange={(e) => setPhaseName(e.target.value)} placeholder={t('projects.phaseName')} className="h-8" dir="auto"
              onKeyDown={(e) => e.key === 'Enter' && addPhase()} />
            <Button size="sm" onClick={addPhase}><Plus /> {t('projects.addPhase')}</Button>
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold">{t('projects.columns')}</h3>
          <ul className="space-y-1">
            {columns.filter((c) => !c.is_core).map((c) => (
              <li key={c.id} className="flex items-center gap-2 text-sm">
                <span className="bidi flex-1">{pick(c)}</span>
                <span className="text-xs text-muted">{t('projects.columnStatus')} {t(`status.${c.status}`)}</span>
                <button onClick={() => delCol.mutate(c.id)} className="tap rounded p-1.5 text-muted hover:text-danger"><Trash2 className="size-4" /></button>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-2">
            <Input value={colName} onChange={(e) => setColName(e.target.value)} placeholder={t('projects.columnName')} className="h-8 flex-1" dir="auto" />
            <Select value={colStatus} onChange={(e) => setColStatus(e.target.value as TaskStatus)} className="h-8 w-36">
              {STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
            </Select>
            <Button size="sm" onClick={addColumn}><Plus /> {t('projects.addColumn')}</Button>
          </div>
        </section>

        {project && (
          <Button variant="ghost" className="text-muted"
            onClick={() => saveProject.mutate({ id: project.id, name: project.name, archived_at: project.archived_at ? null : new Date().toISOString() })}>
            {project.archived_at ? t('projects.unarchive') : t('projects.archive')}
          </Button>
        )}
      </div>
    </Dialog>
  )
}
