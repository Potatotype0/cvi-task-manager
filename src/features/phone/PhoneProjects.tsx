/** Phone, projects: number, name and how far each one is; and one project with its tasks by status. */
import { ArrowRight, Copy, FolderPlus, MoreHorizontal, Star } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Select } from '@/components/ui/input'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { usePeople } from '@/features/people/api'
import { togglePin, usePins } from '@/features/projects/pins'
import { useProjectDir } from '@/features/projects/projectOrder'
import { ProjectExports } from '@/features/tasks/Export'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { copyText } from '@/features/tasks/TaskWhere'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { assigneeIds, type BoardColumn, type Phase, type Project, type ProjectStatus, type Task } from '@/lib/types'
import { Head, Line, MenuLine, PAGE, SearchField, Segments, squareBtn, Top, useWhen } from './parts'

type Row = { p: Project; s: { total: number; done: number; late: number }; pct: number; isStalled: boolean }

export function PhoneProjects({ rows, q, onQ, mgr, scope, allCount, onScope, filters, filter, onFilter, urgent, onUrgent, archived, onArchived, onCreate, empty, banner }: {
  rows: Row[]; q: string; onQ: (v: string) => void; mgr: boolean; scope: string; allCount: number; onScope: (v: string) => void
  filters: ('all' | ProjectStatus)[]; filter: 'all' | ProjectStatus; onFilter: (f: 'all' | ProjectStatus) => void
  urgent: boolean; onUrgent: () => void; archived: boolean; onArchived: (v: boolean) => void; onCreate?: () => void; empty: ReactNode; banner?: ReactNode
}) {
  const { t } = useT()
  const [dir, flip] = useProjectDir()
  const tick = (on: boolean) => (on ? ' ✓' : '')
  return (
    <>
      <Top title={t('nav.projects')} right={<>
        <Menu trigger={<button type="button" aria-label={t('phone.listOptions')} className={squareBtn}><MoreHorizontal /></button>}>
          <MenuItem active={urgent} onSelect={onUrgent}>{t('projects.urgentFirst')}{tick(urgent)}</MenuItem>
          <MenuItem onSelect={flip}>{dir === 'asc' ? '1 → 9' : '9 → 1'}</MenuItem>
          <MenuSeparator />
          {filters.map((f) => <MenuItem key={f} active={filter === f} onSelect={() => onFilter(f)}>{f === 'all' ? t('projects.allStatuses') : t(`projectStatus.${f}`)}{tick(filter === f)}</MenuItem>)}
          <MenuSeparator />
          <MenuItem active={archived} onSelect={() => onArchived(!archived)}>{t('projects.showArchived')}{tick(archived)}</MenuItem>
        </Menu>
        {onCreate && <button type="button" onClick={onCreate} aria-label={t('projects.new')} className={squareBtn}><FolderPlus /></button>}
      </>}>
        <div className="mt-1.5 flex flex-col gap-2.5">
          <SearchField value={q} onChange={onQ} label={t('phone.searchProjects')} />
          {mgr && <Segments value={scope} onChange={onScope} items={[{ key: 'mine', label: t('projects.mine') }, { key: 'all', label: `${t('projects.all')} ${allCount}` }]} />}
        </div>
      </Top>
      <div className={PAGE}>
        {banner}
        {!rows.length && <div className="pt-6">{empty}</div>}
        <ul>
          {rows.map(({ p, s, pct, isStalled }) => (
            <li key={p.id} className="border-b border-border">
              <Link to={`/projects/${p.id}`} className="block py-3.5">
                <span className="flex items-baseline gap-2.5">
                  <span dir="ltr" className="w-9 shrink-0 text-start text-[15px] font-semibold tabular-nums text-muted">{p.code?.slice(0, 3) ?? '—'}</span>
                  <b className="min-w-0 flex-1 text-base font-semibold leading-[1.55]"><bdi>{p.name}</bdi></b>
                  <span className={cn('shrink-0 text-[13px] font-semibold tabular-nums', isStalled || s.late ? 'text-accent-ink' : 'text-muted')}>
                    {s.late ? t('daily.lateN', { n: s.late }) : isStalled ? t('projects.stalledShort') : p.status !== 'active' ? t(`projectStatus.${p.status}`) : s.total ? t('phone.doneOf', { done: s.done, total: s.total }) : t('daily.noTasks')}
                  </span>
                </span>
                <span aria-hidden className="ms-[46px] mt-2 block h-1 overflow-hidden rounded-full bg-chip"><span className="block h-full rounded-full bg-fg" style={{ width: `${pct}%` }} /></span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}

export function PhoneProject({ project, columns, tasks, phases, phase, onPhase, team, menu, rounds, banner }: {
  project: Project; columns: BoardColumn[]; tasks: Task[]; phases: Phase[]; phase: string; onPhase: (v: string) => void
  team: [string, number][]; menu: ReactNode; rounds: ReactNode; banner: ReactNode
}) {
  const { t, pick } = useT()
  const panel = useTaskPanel()
  const when = useWhen()
  const pins = usePins()
  const { byId } = usePeople()
  const [chosen, setChosen] = useState<string | null>(null)
  useEffect(() => setChosen(null), [project.id])
  const lanes = useMemo(() => {
    const m = new Map<string, Task[]>(columns.map((c) => [c.id, []]))
    const core = new Map(columns.filter((c) => c.is_core).map((c) => [c.status, c.id]))
    for (const x of tasks) m.get(x.column_id && m.has(x.column_id) ? x.column_id : core.get(x.status) ?? '')?.push(x)
    // Soonest first; the finished ones newest first.
    for (const [id, l] of m) l.sort((a, b) => (columns.find((c) => c.id === id)?.status === 'done' ? (b.completed_at ?? '').localeCompare(a.completed_at ?? '') : (a.due_at ?? a.due_date ?? '9').localeCompare(b.due_at ?? b.due_date ?? '9')))
    return m
  }, [tasks, columns])
  const has = (c: BoardColumn) => (lanes.get(c.id)?.length ?? 0) > 0
  // Opens on the work under way, or else on the first status that has tasks.
  const col = columns.find((c) => c.id === chosen) ?? columns.find((c) => c.status === 'in_progress' && has(c)) ?? columns.find(has) ?? columns[0]
  const list = (col && lanes.get(col.id)) ?? []
  const pinned = pins.includes(project.id)
  const who = (x: Task) => assigneeIds(x).map((id) => byId.get(id)?.full_name).filter(Boolean).join(t('phone.comma')) || t('common.unassigned')
  const icon = 'press grid size-12 shrink-0 place-items-center rounded-xl [&_svg]:size-6'
  return (
    <>
      <div className="flex items-center gap-1 px-2 pt-[calc(8px+var(--sat))]">
        <Link to="/projects" aria-label={t('common.back')} className={icon}><ArrowRight className="ltr:rotate-180" /></Link>
        <span dir="ltr" className="flex-1 truncate text-start text-[15px] font-medium text-muted">{project.code}</span>
        <button type="button" onClick={() => togglePin(project.id)} aria-pressed={pinned} aria-label={t(pinned ? 'nav.unpin' : 'nav.pin')} className={icon}><Star className={cn('!size-[21px]', pinned && 'fill-fg')} /></button>
        {menu}
      </div>
      <div className="px-5 pt-1">
        <h1 className="text-[25px] font-bold leading-[1.45]"><bdi>{project.name}</bdi></h1>
        <p className="pb-3 text-[15px] leading-6 text-muted">
          {t('phone.projectDone', { done: tasks.filter((x) => x.status === 'done').length, total: tasks.length })}{project.status !== 'active' && `${t('phone.comma')}${t(`projectStatus.${project.status}`)}`}
        </p>
        {rounds && <div className="pb-2.5 empty:hidden">{rounds}</div>}
      </div>
      {banner}
      <div className="sticky top-0 z-10 bg-bg px-5 pb-1 pt-1">
        {col && <Segments value={col.id} onChange={setChosen} items={columns.map((c) => ({ key: c.id, label: <>{pick(c)} {lanes.get(c.id)?.length || ''}</> }))} />}
      </div>
      <div className={PAGE}>
        {phases.length > 0 && (
          <Select value={phase} onChange={(e) => onPhase(e.target.value)} aria-label={t('projects.allPhases')} className="mt-2.5 h-12">
            <option value="">{t('projects.allPhases')}</option>
            {phases.map((x) => <option key={x.id} value={x.id}>{pick(x)}</option>)}
          </Select>
        )}
        <ul>{list.map((x) => { const w = when(x); return <Line key={x.id} title={x.title} sub={who(x)} unread={x.id} end={x.status === 'done' ? undefined : w.text} tone={w.tone} onOpen={() => panel.open(x.id)} /> })}</ul>
        {!list.length && <p className="py-8 text-center text-[15px] text-muted">{t('common.noTasks')}</p>}
        <Head>{t('phone.forClient')}</Head>
        <div className="flex flex-col gap-2 pt-1 empty:hidden [&>button]:h-[52px] [&>button]:justify-start [&>button]:text-base"><ProjectExports projectId={project.id} projectName={project.name} /></div>
        {project.folder_path && <MenuLine icon={<Copy />} label={t('phone.folder')} value={<span dir="ltr">{project.folder_path}</span>} onClick={() => copyText(project.folder_path!, t('folder.copied'))} />}
        {team.length > 0 && <><Head>{t('phone.whoWorks')}</Head><ul>{team.map(([id, n]) => <li key={id} className="flex min-h-12 items-center justify-between border-b border-border text-base"><span className="bidi">{byId.get(id)?.full_name ?? '—'}</span><span className="text-sm font-semibold tabular-nums text-muted">{n}</span></li>)}</ul></>}
      </div>
    </>
  )
}
