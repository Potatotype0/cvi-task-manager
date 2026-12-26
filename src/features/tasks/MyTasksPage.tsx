import { ChevronDown, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { isManagerRole } from '@/lib/permissions'
import { DoneArt, Skeleton } from '@/components/ui/bits'
import { useMe } from '@/features/auth/AuthProvider'
import { useProjects } from '@/features/projects/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { dueBucket, isPastDue, TIME_ZONE, todayISO, type DueBucket } from '@/lib/dates'
import { useNow } from '@/lib/useNow'
import { changesRequested, taskKey, type Project, type Task } from '@/lib/types'
import { useTasks } from './api'
import { FocusPanel } from './HomePage'
import { WaitingOnOthers, WeekStrip } from './MyTasksSide'
import { QuickAdd } from './QuickAdd'
import { buildViews, VIEWS, type View } from './myTasksViews'
import { FreeButton } from '@/features/people/FreeButton'
import { useTaskPanel } from './TaskPanel'
import { TaskRow } from './TaskRow'

const ORDER: DueBucket[] = ['overdue', 'today', 'week', 'later', 'none']
const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 }
const sortTasks = (a: Task, b: Task) =>
  (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]

export function MyTasksPage() {
  const { t, locale } = useT()
  const me = useMe()
  const mgr = isManagerRole(me)
  const { data: tasks, isLoading } = useTasks()
  const { data: projects = [] } = useProjects()
  const panel = useTaskPanel()
  const [view, setView] = useState<View>('mine')
  const [q, setQ] = useState('')
  const [day, setDay] = useState<string | null>(null)
  const quickRef = useRef<HTMLInputElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
  const all = tasks ?? []
  const today = todayISO()
  const now = useNow()

  // N = new task, / = search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'n' || e.key === 'N' || e.key === 'ى') { e.preventDefault(); quickRef.current?.focus() }
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const { views, counts } = useMemo(() => buildViews(all, me.id), [all, me.id])

  const groups = useMemo(() => {
    const s = q.trim().toLowerCase()
    let list = views[view].filter((x) => !s || x.title.toLowerCase().includes(s) || taskKey(x).toLowerCase().includes(s)
      || (projectById.get(x.project_id ?? '')?.name.toLowerCase().includes(s) ?? false))
    if (day) list = list.filter((x) => x.due_date && (x.due_date === day || (day === today && x.due_date < today)))
    const open = list.filter((x) => x.status !== 'done')
    const byBucket = new Map<DueBucket, Task[]>()
    for (const x of open) {
      const b = dueBucket(x.due_date, today, isPastDue(x, now))
      byBucket.set(b, [...(byBucket.get(b) ?? []), x])
    }
    const doneToday = list.filter((x) => x.status === 'done' && x.completed_at && todayISO(new Date(x.completed_at)) === today)
    return [
      ...ORDER.map((b) => ({ key: b as string, items: (byBucket.get(b) ?? []).sort(sortTasks) })),
      { key: 'doneToday', items: doneToday },
    ].filter((g) => g.items.length)
  }, [views, view, q, day, today, now, projectById])

  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: TIME_ZONE }).format(new Date()))
  const firstName = me.full_name.split(/\s+/)[0]
  const dateLine = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TIME_ZONE }).format(new Date())

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-5 px-4 pb-12 pt-6 sm:px-6">
      <header className="flex flex-wrap items-center gap-3.5">
        <div className="flex min-w-[min(260px,100%)] flex-1 flex-col gap-1">
          <span className="text-[13px] text-muted">{dateLine}</span>
          <h1 className="text-[26px] sm:text-[30px] font-semibold leading-tight">{t(hour < 12 ? 'myTasks.morning' : 'myTasks.evening', { name: firstName })}</h1>
        </div>
        <label className="flex h-11 w-full items-center gap-2.5 rounded-lg border border-line bg-surface px-3.5 sm:w-64">
          <Search className="size-[18px] shrink-0 text-muted" />
          <span className="sr-only">{t('common.search')}</span>
          <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('myTasks.search')}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none" onKeyDown={(e) => e.key === 'Escape' && (setQ(''), e.currentTarget.blur())} />
          <span className="kbd" dir="ltr">/</span>
        </label>
        <div className="md:hidden"><FreeButton /></div>
      </header>

      <QuickAdd ref={quickRef} />

      {/* A member sees first what to do now: the task to start with, and what waits on them. */}
      {!mgr && <div className="w-full max-w-[720px]"><FocusPanel /></div>}

      <div role="tablist" aria-label={t('myTasks.views')} className="flex flex-wrap items-center gap-2">
        {VIEWS.filter((v) => !(mgr && v === 'review')).map((v) => (
          <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
            className={cn('press inline-flex h-[38px] items-center gap-2 rounded-full border px-4 text-[13px] font-medium transition-colors',
              view === v ? 'border-fg bg-fg text-bg' : 'border-line bg-surface hover:border-subtle')}>
            {t(`myTasks.view.${v}`)}
            <span className="font-num text-xs font-bold opacity-75">{counts[v]}</span>
          </button>
        ))}
        {/* Managers approve on Today, so here it is only a pointer. */}
        {mgr && counts.review > 0 && (
          <Link to="/daily" className="inline-flex h-[38px] items-center gap-2 rounded-full bg-info-soft px-4 text-[13px] text-info hover:underline">
            {t('myTasks.reviewOnToday', { n: counts.review })} · <b className="font-medium">{t('myTasks.reviewOnTodayLink')}</b>
          </Link>
        )}
        {day && (
          <button onClick={() => setDay(null)} className="inline-flex h-[38px] items-center gap-2 rounded-full bg-sand px-4 text-[13px]">
            {t('myTasks.dayFilter')} <b className="font-num">{Number(day.slice(8))}</b> ✕
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          {isLoading ? (
            Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-44 rounded-xl" />)
          ) : groups.length === 0 ? (
            <section className="card flex flex-col items-center px-6 py-12 text-center">
              <DoneArt />
              <h2 className="mt-3 text-lg font-semibold">{q || day ? t('myTasks.noMatch') : t('myTasks.emptyTitle')}</h2>
              <p className="mt-1 max-w-sm text-sm leading-6 text-muted">{q || day ? t('myTasks.noMatchHint') : t('myTasks.emptyHint')}</p>
            </section>
          ) : groups.map((g) => (
            <Group key={g.key} id={g.key} items={g.items} projectById={projectById} onOpen={panel.open} />
          ))}
        </div>

        <aside className="flex min-w-[min(280px,100%)] flex-[1_1_300px] flex-col gap-4 lg:max-w-[340px]">
          <WeekStrip tasks={all} selected={day} onSelect={setDay} />
          <WaitingOnOthers tasks={all} onOpen={panel.open} skipReview={mgr} />
        </aside>
      </div>
    </div>
  )
}

function Group({ id, items, projectById, onOpen }: { id: string; items: Task[]; projectById: Map<string, Project>; onOpen: (id: string) => void }) {
  const { t } = useT()
  const [open, setOpen] = useState(id !== 'doneToday')
  const tone = id === 'overdue' ? 'text-accent-ink' : id === 'doneToday' ? 'text-muted' : ''
  const chip = id === 'overdue' ? 'bg-accent-soft text-accent-ink' : id === 'today' ? 'bg-fg text-bg' : 'bg-sand'
  return (
    <section className="card overflow-hidden">
      <button onClick={() => setOpen(!open)} className="flex h-14 w-full items-center gap-2.5 px-5 text-start">
        <ChevronDown className={cn('size-4 text-muted transition-transform', !open && '-rotate-90 rtl:rotate-90')} />
        <h2 className={cn('text-base font-semibold', tone)}>{t(`myTasks.${id}`)}</h2>
        <span className={cn('rounded-full px-2.5 py-px font-num text-xs font-bold', chip)}>{items.length}</span>
        <span className="ms-auto text-xs text-subtle">{t(`myTasks.note.${id}`, { defaultValue: '' })}</span>
      </button>
      {open && items.map((x) => (
        <TaskRow key={x.id} task={x} project={x.project_id ? projectById.get(x.project_id) : undefined}
          onOpen={() => onOpen(x.id)} changesRequested={changesRequested(x)} />
      ))}
    </section>
  )
}
