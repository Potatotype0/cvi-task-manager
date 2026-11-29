import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Avatar, Code } from '@/components/ui/bits'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { addDays, daysBetween, formatDateTime, isWorkday, todayISO, weekStartOf } from '@/lib/dates'
import { assigneeIds, ownerIds, taskKey, type Project, type Task } from '@/lib/types'
import { useRecentActivity } from './api'

const card = 'card p-4'

/** Ring with how many of today's tasks are done. */
export function TodayProgress({ tasks }: { tasks: Task[] }) {
  const { t } = useT()
  const me = useMe()
  const today = todayISO()
  const mine = tasks.filter((x) => assigneeIds(x).includes(me.id))
  const doneToday = mine.filter((x) => x.status === 'done' && x.completed_at && todayISO(new Date(x.completed_at)) === today).length
  const openToday = mine.filter((x) => x.status !== 'done' && x.due_date && x.due_date <= today).length
  const total = doneToday + openToday
  const c = 2 * Math.PI * 34
  const frac = total ? doneToday / total : 0
  return (
    <section className="flex items-center gap-4 rounded-[22px] bg-fg p-5 text-bg">
      <svg role="img" aria-label={`${doneToday}/${total}`} width="88" height="88" viewBox="0 0 88 88" className="shrink-0">
        <circle cx="44" cy="44" r="34" fill="none" stroke="hsl(var(--bg) / .15)" strokeWidth="9" />
        <circle cx="44" cy="44" r="34" fill="none" stroke="hsl(var(--bg))" strokeWidth="9" strokeLinecap="round"
          strokeDasharray={`${(c * frac).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 44 44)" className="transition-all duration-500" />
        <text x="44" y="51" textAnchor="middle" fontFamily="Saira, sans-serif" fontSize="22" fontWeight="700" fill="hsl(var(--bg))">{doneToday}/{total}</text>
      </svg>
      <div className="flex flex-col gap-1">
        <b className="text-base font-semibold">{t('side.progress')}</b>
        <span className="text-[13px] leading-6 opacity-75">
          {total === 0 ? t('side.progressNone') : openToday === 0 ? t('side.progressAll') : t('side.progressLeft', { done: doneToday, total, left: openToday })}
        </span>
      </div>
    </section>
  )
}

/** Saturday–Thursday, with a dot per open task. Clicking a day filters the list. */
export function WeekStrip({ tasks, selected, onSelect }: { tasks: Task[]; selected: string | null; onSelect: (d: string | null) => void }) {
  const { t, locale } = useT()
  const me = useMe()
  const today = todayISO()
  const days = useMemo(() => {
    const start = weekStartOf(today)
    return Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter(isWorkday)
  }, [today])
  const counts = useMemo(() => {
    const m = new Map<string, { n: number; late: boolean }>()
    for (const x of tasks) {
      if (x.status === 'done' || !x.due_date || !assigneeIds(x).includes(me.id)) continue
      const d = x.due_date < today ? today : x.due_date
      const v = m.get(d) ?? { n: 0, late: false }
      m.set(d, { n: v.n + 1, late: v.late || x.due_date < today })
    }
    return m
  }, [tasks, me.id, today])
  const fmt = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-IQ' : 'en-GB', { weekday: 'short', timeZone: 'UTC' })

  return (
    <section className={card}>
      <div className="flex items-center justify-between px-1 pb-3">
        <b className="text-[15px] font-semibold">{t('side.week')}</b>
        {selected ? <button onClick={() => onSelect(null)} className="text-xs text-muted underline underline-offset-4">{t('side.showAll')}</button>
          : <span className="text-xs text-subtle">{t('side.weekRange')}</span>}
      </div>
      <div className="grid grid-cols-6 gap-1.5">
        {days.map((d) => {
          const c = counts.get(d)
          const on = selected === d
          const isToday = d === today
          return (
            <button key={d} aria-pressed={on} onClick={() => onSelect(on ? null : d)}
              className={cn('press flex flex-col items-center gap-1 rounded-lg pb-2 pt-2.5 transition-colors',
                on ? 'bg-fg text-bg' : isToday ? 'bg-sand' : 'bg-raised hover:bg-sand', d < today && !on && 'opacity-50')}>
              <span className="text-[11px] opacity-80">{fmt.format(new Date(`${d}T00:00:00Z`))}</span>
              <span className="font-num text-lg font-bold leading-none">{Number(d.slice(8))}</span>
              <span className="flex h-1.5 items-center gap-0.5">
                {Array.from({ length: Math.min(c?.n ?? 0, 4) }, (_, i) => (
                  <span key={i} className={cn('size-[5px] rounded-full', c?.late && i === 0 ? 'bg-accent' : on ? 'bg-bg' : 'bg-fg')} />
                ))}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

/** Work I handed out or must review that is stuck with someone. */
export function WaitingOnOthers({ tasks, onOpen }: { tasks: Task[]; onOpen: (id: string) => void }) {
  const { t } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const today = todayISO()
  const list = tasks.filter((x) => x.status !== 'done' && (
    (x.status === 'in_review' && ownerIds(x).includes(me.id) && !assigneeIds(x).includes(me.id))
    || (x.created_by === me.id && !assigneeIds(x).includes(me.id) && x.status !== 'in_review' && !!x.due_date && x.due_date <= addDays(today, 1))
  )).slice(0, 5)
  if (!list.length) return null
  return (
    <section className={card}>
      <div className="flex items-center justify-between px-1 pb-2">
        <b className="text-[15px] font-semibold">{t('side.waiting')}</b>
        <span className="rounded-full bg-sand px-2 font-num text-xs font-bold">{list.length}</span>
      </div>
      {list.map((x) => {
        const who = byId.get(assigneeIds(x)[0] ?? '')
        const review = x.status === 'in_review'
        const late = !!x.due_date && x.due_date < today
        return (
          <button key={x.id} onClick={() => onOpen(x.id)} className="flex w-full items-center gap-3 border-t border-border/70 px-1 py-2.5 text-start">
            <Avatar person={who} size={32} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="bidi truncate text-[13px] font-medium">{x.title}</span>
              <span className={cn('text-xs', late && !review ? 'text-accent-ink' : 'text-muted')}>
                {review ? t('side.needsYourReview') : late ? t('side.lateWith', { name: who?.full_name ?? '—' }) : t('side.dueSoonWith', { name: who?.full_name ?? '—' })}
              </span>
            </span>
            <span className="shrink-0 rounded-md border border-line px-2.5 py-1 text-xs font-semibold">{review ? t('side.review') : t('common.open')}</span>
          </button>
        )
      })}
    </section>
  )
}

/** Project end dates with progress. */
export function ProjectDeadlines({ projects, tasks }: { projects: Project[]; tasks: Task[] }) {
  const { t } = useT()
  const today = todayISO()
  const rows = projects
    .filter((p) => !p.archived_at && p.end_date && p.status !== 'completed' && p.status !== 'cancelled')
    .sort((a, b) => (a.end_date ?? '').localeCompare(b.end_date ?? ''))
    .slice(0, 4)
    .map((p) => {
      const ts = tasks.filter((x) => x.project_id === p.id && !x.parent_id)
      const pct = ts.length ? Math.round((ts.filter((x) => x.status === 'done').length / ts.length) * 100) : 0
      return { p, pct, left: daysBetween(today, p.end_date!) }
    })
  if (!rows.length) return null
  return (
    <section className={card}>
      <b className="block px-1 pb-3 text-[15px] font-semibold">{t('side.deadlines')}</b>
      <div className="flex flex-col gap-2.5">
        {rows.map(({ p, pct, left }) => (
          <Link key={p.id} to={`/projects/${p.id}`} className={cn('flex flex-col gap-2 rounded-xl px-3.5 py-3', left < 0 ? 'bg-accent-soft' : 'bg-sand')}>
            <span className="flex items-center gap-2">
              {p.code && <Code solid>{p.code}</Code>}
              <span className="bidi min-w-0 flex-1 truncate text-[13px] font-medium">{p.name}</span>
            </span>
            <span className="h-1.5 overflow-hidden rounded-full bg-fg/10"><span className="block h-full rounded-full bg-fg" style={{ width: `${pct}%` }} /></span>
            <span className="flex justify-between text-xs text-muted">
              <span><b className="font-num text-fg">{pct}</b>% {t('side.complete')}</span>
              <span className={cn('font-semibold', left < 0 ? 'text-accent-ink' : 'text-fg')}>
                {left < 0 ? t('side.lateDays', { n: -left }) : t('side.daysLeft', { n: left })}
              </span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  )
}

/** Latest movement on tasks I can see. */
export function RecentActivity({ tasks, onOpen }: { tasks: Task[]; onOpen: (id: string) => void }) {
  const { t, locale } = useT()
  const { byId } = usePeople()
  const { data: items = [] } = useRecentActivity(6)
  const taskById = useMemo(() => new Map(tasks.map((x) => [x.id, x])), [tasks])
  const line = (a: (typeof items)[number]) => {
    if (a.action === 'assigned') return t('side.act.assigned', { name: byId.get(a.new_value ?? '')?.full_name ?? '—' })
    if (a.action === 'reviewed') return t(`side.act.${a.new_value}`)
    if (a.action === 'changed') return t('side.act.status', { status: t(`status.${a.new_value}`) })
    return t('side.act.created')
  }
  const shown = items.filter((a) => a.task_id && taskById.has(a.task_id))
  if (!shown.length) return null
  return (
    <section className={card}>
      <b className="block px-1 pb-2 text-[15px] font-semibold">{t('side.activity')}</b>
      {shown.map((a) => {
        const task = taskById.get(a.task_id!)!
        return (
          <button key={a.id} onClick={() => onOpen(task.id)} className="flex w-full items-start gap-3 border-t border-border/70 px-1 py-2.5 text-start">
            <Avatar person={byId.get(a.actor_id ?? '')} size={28} />
            <span className="min-w-0 flex-1 text-[13px] leading-6">
              <b className="font-semibold">{byId.get(a.actor_id ?? '')?.full_name ?? '—'}</b> {line(a)} <Code className="text-muted">{taskKey(task)}</Code>
            </span>
            <span className="shrink-0 pt-0.5 text-[11px] text-subtle">{formatDateTime(a.created_at, locale)}</span>
          </button>
        )
      })}
    </section>
  )
}
