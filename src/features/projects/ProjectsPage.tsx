import { ArrowDownWideNarrow, Building2, FolderPlus, Search, Star } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Avatar, EmptyState, InfoTip, Skeleton } from '@/components/ui/bits'
import { isManagerRole } from '@/lib/permissions'
import { isMine, togglePin, usePins } from './pins'
import { Button } from '@/components/ui/button'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { usePhone } from '@/lib/viewport'
import { PhoneProjects } from '@/features/phone/PhoneProjects'
import { cn } from '@/lib/cn'
import { canCreateProject } from '@/lib/permissions'
import type { Project, ProjectStatus } from '@/lib/types'
import { type ProjectCount, useProjectCounts, useProjects } from './api'
import { useStalled } from './lifecycleApi'
import { findProjects, sortProjects, useProjectDir } from './projectOrder'
import { ProjectDirButton } from '@/features/tasks/pickers'
import { FolderStatus } from './FolderStatus'
import { NewProjectDialog } from './NewProjectDialog'

type Filter = 'all' | ProjectStatus
const BOARD: ProjectStatus[] = ['active', 'planning', 'on_hold']
const COLS = 'grid-cols-[120px_minmax(0,2fr)_80px_120px_110px_minmax(0,1.2fr)_64px_120px]'

export function ProjectsPage() {
  const { t, locale } = useT()
  const me = useMe()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { data: projects, isLoading } = useProjects()
  const { data: stalled = [] } = useStalled()
  const { byId } = usePeople()
  const [creating, setCreating] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const phone = usePhone()
  const view = (params.get('view') ?? 'table') as 'table' | 'board'
  const filter = (params.get('status') ?? 'all') as Filter
  const setParam = (k: string, v: string) => setParams((p) => { p.set(k, v); return p }, { replace: true })

  // Counted by the database: the task list in the app holds only current work.
  const { data: counts } = useProjectCounts()
  const stats = counts ?? new Map<string, ProjectCount>()

  const pins = usePins()
  const mgr = isManagerRole(me)
  // Managers see every project, so they start on "Mine" (projects they run or pinned).
  const scope = mgr ? (params.get('scope') ?? 'mine') : 'all'
  const [q, setQ] = useState('')
  const urgent = params.get('sort') === 'urgent'
  const [dir] = useProjectDir()
  const qs = q.trim()
  const all = findProjects(sortProjects((projects ?? []).filter((p) => !p.deleted_at && (showArchived || (!p.archived_at && p.status !== 'completed'))
    && (scope === 'all' || isMine(me, p, pins))), dir), qs)
  // Most urgent first: late tasks, then stalled, then the rest.
  const rank = (p: Project) => {
    const s = stats.get(p.id)
    return s?.late ? -1000 - s.late : stalled.includes(p.id) && p.status === 'active' ? -500 : 0
  }
  const sorted = urgent ? [...all].sort((a, b) => rank(a) - rank(b)) : all
  const list = sorted.filter((p) => filter === 'all' || p.status === filter)
  const count = (f: Filter) => (f === 'all' ? all.length : all.filter((p) => p.status === f).length)
  const filters: Filter[] = ['all', 'active', 'planning', 'on_hold', ...(showArchived ? ['completed' as const] : [])]

  const ago = (iso: string) => {
    if (!iso) return '—'
    const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
    if (days <= 0) return t('projects.today')
    if (days === 1) return t('projects.yesterday')
    return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long' }).format(new Date(iso))
  }

  const shape = (p: Project) => {
    const s = stats.get(p.id) ?? { total: 0, done: 0, late: 0, last: '' }
    const isStalled = stalled.includes(p.id) && p.status === 'active'
    return { p, s, pct: s.total ? Math.round((s.done / s.total) * 100) : 0, isStalled, lead: p.lead_id ? byId.get(p.lead_id) : undefined }
  }

  const statusChip = (p: Project, isStalled: boolean) => (
    <span className={cn('inline-flex w-fit items-center rounded-md px-2 py-0.5 text-xs',
      isStalled ? 'bg-accent-soft text-accent-ink'
        : p.status === 'on_hold' ? 'bg-info-soft text-info'
          : p.status === 'active' ? 'bg-chip text-fg' : 'border border-border text-muted')}>
      {isStalled ? t('projects.stalledShort') : t(`projectStatus.${p.status}`)}
    </span>
  )

  if (phone) {
    return (
      <>
        <PhoneProjects rows={list.map(shape)} q={q} onQ={setQ} mgr={mgr} scope={scope} onScope={(v) => setParam('scope', v)}
          allCount={(projects ?? []).filter((p) => !p.deleted_at && (showArchived || (!p.archived_at && p.status !== 'completed'))).length}
          filters={filters} filter={filter} onFilter={(f) => setParam('status', f)} urgent={urgent} onUrgent={() => setParam('sort', urgent ? '' : 'urgent')}
          banner={<FolderStatus />} archived={showArchived} onArchived={setShowArchived} onCreate={canCreateProject(me) ? () => setCreating(true) : undefined}
          empty={isLoading ? <Skeleton className="h-40" /> : <p className="text-[15px] leading-7 text-muted">{qs || filter !== 'all' ? t('projects.noneInFilter') : scope === 'mine' ? t('projects.noneMine') : t('projects.empty')}</p>} />
        <NewProjectDialog open={creating} onOpenChange={setCreating} onCreated={(id, parts) => navigate(`/projects/${id}${parts ? '?parts=1' : ''}`)} />
      </>
    )
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-[18px] px-3 py-6 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-1.5 text-[22px] font-semibold">{t('projects.title')} <InfoTip text={t('projects.stalledHint')} /></h1>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
          <label className="flex h-10 w-full items-center gap-2 rounded-md border sm:w-56 md:h-9 border-line bg-surface px-3">
            <Search className="size-4 shrink-0 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('projects.search')} dir="auto"
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none" onKeyDown={(e) => e.key === 'Escape' && setQ('')} />
          </label>
          {mgr && (
            <div role="tablist" className="flex rounded-[9px] bg-chip p-[3px]">
              {(['mine', 'all'] as const).map((v) => (
                <button key={v} role="tab" aria-selected={scope === v} onClick={() => setParam('scope', v)}
                  className={cn('h-10 md:h-[30px] rounded-[7px] px-3.5 text-[13px]', scope === v && 'bg-surface font-medium shadow-[0_1px_2px_rgba(0,0,0,.08)]')}>
                  {t(`projects.${v}`)}
                </button>
              ))}
            </div>
          )}
          <label className="flex items-center gap-2 min-h-10 text-[13px] text-muted md:min-h-0">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="accent-[hsl(var(--fg))]" />
            {t('projects.showArchived')}
          </label>
          <div role="tablist" aria-label={t('projects.viewAs')} className="flex rounded-[9px] bg-chip p-[3px]">
            {(['table', 'board'] as const).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setParam('view', v)}
                className={cn('h-10 md:h-[30px] rounded-[7px] px-3.5 text-[13px]', view === v && 'bg-surface font-medium shadow-[0_1px_2px_rgba(0,0,0,.08)]')}>
                {t(v === 'table' ? 'projects.table' : 'projects.board')}
              </button>
            ))}
          </div>
          {canCreateProject(me) && <Button variant="primary" onClick={() => setCreating(true)}><FolderPlus /> {t('projects.new')}</Button>}
        </div>
      </header>
      <FolderStatus />

      <div className="flex flex-wrap gap-1.5">
        {filters.map((f) => (
          <button key={f} onClick={() => setParam('status', f)}
            className={cn('h-9 rounded-full border px-3 text-[13px] md:h-8', filter === f ? 'border-fg bg-fg text-bg' : 'border-line bg-surface hover:bg-raised')}>
            {f === 'all' ? t('projects.allStatuses') : t(`projectStatus.${f}`)} <span className="font-num">{count(f)}</span>
          </button>
        ))}
        <span className="flex-1" />
        <ProjectDirButton className="flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[13px] hover:bg-raised" />
        <button onClick={() => setParam('sort', urgent ? '' : 'urgent')} aria-pressed={urgent}
          className={cn('flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px]', urgent ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface hover:bg-raised')}>
          <ArrowDownWideNarrow className="size-4" />{t('projects.urgentFirst')}
        </button>
      </div>

      {isLoading ? (
        <div className="space-y-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>
      ) : all.length === 0 && (scope === 'mine' || qs) ? (
        <p className="rounded-xl border border-border px-4 py-6 text-sm text-muted">{qs ? t('projects.noneInFilter') : t('projects.noneMine')}</p>
      ) : all.length === 0 ? (
        <EmptyState icon={<Building2 />} title={t('projects.empty')} hint={t('projects.emptyHint')}
          action={canCreateProject(me) && <Button variant="primary" onClick={() => setCreating(true)}><FolderPlus /> {t('projects.new')}</Button>} />
      ) : view === 'table' ? (
        <div className="scrollbar-thin overflow-x-auto rounded-xl border border-border">
          <div className="min-w-[940px]">
            <div className={cn('grid gap-2.5 border-b border-border bg-raised px-4 py-2.5 text-xs text-muted', COLS)}>
              <span>{t('projects.code')}</span><span>{t('projects.name')}</span><span>{t('projects.type')}</span><span>{t('projects.status')}</span>
              <span>{t('projects.lead')}</span><span>{t('projects.tasks')}</span><span>{t('projects.lateCol')}</span><span>{t('projects.lastActivity')}</span>
            </div>
            {list.map(shape).map(({ p, s, pct, isStalled, lead }) => (
              <Link key={p.id} to={`/projects/${p.id}`}
                className={cn('grid min-h-[46px] items-center gap-2.5 border-b border-border/60 px-4 text-[13px] last:border-0 hover:bg-raised', COLS)}>
                <span className="flex items-center gap-1.5">
                  {mgr && (
                    <button onClick={(e) => { e.preventDefault(); togglePin(p.id) }} aria-pressed={pins.includes(p.id)}
                      title={pins.includes(p.id) ? t('nav.unpin') : t('nav.pin')} className="tap text-subtle hover:text-fg">
                      <Star className={cn('size-3.5', pins.includes(p.id) && 'fill-fg text-fg')} />
                    </button>
                  )}
                  <span dir="ltr" className="text-start font-num text-xs text-muted">{p.code ?? '—'}</span>
                </span>
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="bidi truncate font-medium">{p.name}</span>
                  {(p.client_name || p.location) && <span className="bidi truncate text-[11px] text-muted">{[p.client_name, p.location].filter(Boolean).join(' · ')}</span>}
                </span>
                <span className="text-muted">{t(`projectType.${p.type}`)}</span>
                {statusChip(p, isStalled)}
                <span className="flex min-w-0 items-center gap-1.5">{lead ? <><Avatar person={lead} size={20} /><span className="truncate">{lead.full_name.split(/\s+/)[0]}</span></> : <span className="text-subtle">—</span>}</span>
                <span className="flex items-center gap-2">
                  <span className="h-1 flex-1 overflow-hidden rounded-full bg-chip"><span className="block h-full bg-fg" style={{ width: `${pct}%` }} /></span>
                  <span dir="ltr" className="font-num text-[11px] text-muted">{s.done}/{s.total}</span>
                </span>
                <span className={cn('font-num font-semibold', s.late ? 'text-accent-ink' : 'text-subtle')}>{s.late || '·'}</span>
                <span className={cn('text-xs', isStalled ? 'text-accent-ink' : 'text-muted')}>{p.status === 'on_hold' && p.pause_note ? <span className="bidi line-clamp-1">{p.pause_note}</span> : ago(s.last || p.created_at)}</span>
              </Link>
            ))}
            {list.length === 0 && <p className="px-4 py-6 text-sm text-muted">{t('projects.noneInFilter')}</p>}
          </div>
        </div>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-3">
          {BOARD.filter((k) => filter === 'all' || filter === k).map((k) => {
            const cards = sorted.filter((p) => p.status === k).map(shape)
            return (
              <section key={k} className="flex flex-col gap-2 rounded-xl bg-raised p-3">
                <h2 className="px-1 pb-1.5 text-[13px] font-semibold">{t(`projectStatus.${k}`)} <span className="font-num font-medium text-muted">{cards.length}</span></h2>
                {cards.map(({ p, s, pct, isStalled, lead }) => (
                  <Link key={p.id} to={`/projects/${p.id}`} className="flex flex-col gap-2 rounded-[10px] border border-border bg-surface p-3 hover:border-line">
                    <span className="flex justify-between gap-2 text-[11px] text-muted">
                      <span dir="ltr" className="font-num">{p.code ?? ''}</span>
                      <span>{t(`projectType.${p.type}`)}</span>
                    </span>
                    <span className="bidi text-sm font-medium">{p.name}</span>
                    <span className="h-1 overflow-hidden rounded-full bg-chip"><span className="block h-full bg-fg" style={{ width: `${pct}%` }} /></span>
                    <span className="flex justify-between text-xs text-muted">
                      <span>{lead?.full_name ?? '—'}</span>
                      <span className={cn(isStalled && 'text-accent-ink', s.late > 0 && 'text-accent-ink')}>
                        {isStalled ? t('projects.stalledShort') : s.late ? t('daily.lateN', { n: s.late }) : ago(s.last || p.created_at)}
                      </span>
                    </span>
                  </Link>
                ))}
              </section>
            )
          })}
        </div>
      )}
      <NewProjectDialog open={creating} onOpenChange={setCreating} onCreated={(id, parts) => navigate(`/projects/${id}${parts ? '?parts=1' : ''}`)} />
    </div>
  )
}
