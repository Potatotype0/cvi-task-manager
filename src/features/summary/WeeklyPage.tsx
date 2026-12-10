/**
 * Weekly report, for managers (Saturday–Thursday): only the work that moved.
 * Four numbers, then what needs a decision (late, waiting for review, more time asked),
 * what was finished, the projects that had work, and what is due next week.
 * Names appear on tasks; people are never ranked or compared.
 */
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, MessageCircle } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Skeleton } from '@/components/ui/bits'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { addDays, daysBetween, formatDue, todayISO } from '@/lib/dates'
import { useWeekly, type WeeklyTask } from './api'

const SHOWN = 8

export function WeeklyPage() {
  const { t, locale } = useT()
  const panel = useTaskPanel()
  const [back, setBack] = useState(0) // weeks back from this one
  const [allDone, setAllDone] = useState(false)
  const [allNext, setAllNext] = useState(false)
  const at = back ? new Date(`${addDays(todayISO(), -7 * back)}T12:00:00+03:00`).toISOString() : null
  const { data: w, isLoading } = useWeekly(at)
  const lang = locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
  const fmt = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', timeZone: 'UTC' })
  const day = (iso: string) => fmt.format(new Date(`${iso}T00:00:00Z`))
  const weekdayOf = (ts: string) => new Intl.DateTimeFormat(lang, { weekday: 'long', timeZone: 'Asia/Baghdad' }).format(new Date(ts))
  const Prev = locale === 'ar' ? ChevronRight : ChevronLeft
  const Next = locale === 'ar' ? ChevronLeft : ChevronRight

  if (isLoading || !w) return <div className="mx-auto max-w-3xl space-y-4 p-6"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>

  const today = todayISO()
  /** Whole days from a moment to today (Baghdad dates). */
  const daysSince = (ts: string) => Math.max(0, daysBetween(todayISO(new Date(ts)), today))
  const lateList = w.late_list ?? []
  const waitingList = w.waiting_list ?? []
  const extensionList = w.extension_list ?? []
  const doneList = w.done_list ?? []
  const nextList = w.next_list ?? []
  const decideCount = lateList.length + waitingList.length + extensionList.length

  // Next week by day: "السبت 2 · الأحد 1 …"
  const byDay = new Map<string, number>()
  for (const x of nextList) if (x.due_at) byDay.set(weekdayOf(x.due_at), (byDay.get(weekdayOf(x.due_at)) ?? 0) + 1)

  const share = () => {
    const lines = [
      `${t('weekly.title')} ${day(w.week_start)} – ${day(w.week_end)}`,
      `${t('weekly.finished')}: ${w.finished} (${t('weekly.onTime')} ${w.finished_on_time} · ${t('weekly.lateDone')} ${w.finished_late})`,
      `${t('weekly.lateNow')}: ${w.late_now}`,
      `${t('weekly.waiting')}: ${w.waiting_now ?? 0}`,
      `${t('weekly.nextWeek')}: ${w.next_week ?? 0}`,
      ...(lateList.length ? ['', `${t('weekly.lateNow')}:`, ...lateList.map((x) => `• ${x.title}${x.who ? ` – ${x.who}` : ''}`)] : []),
      ...(w.projects_closed.length ? ['', `${t('weekly.closed')}: ${w.projects_closed.map((p) => p.name).join('، ')}`] : []),
    ]
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank')
  }

  const sub = (x: WeeklyTask, extra?: string | null) => [x.project, x.who, extra].filter(Boolean).join(' · ')

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 p-4 pb-16 md:px-9 md:py-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-muted">{t('weekly.title')}</p>
          <h1 className="mt-1.5 text-2xl font-semibold">{day(w.week_start)} – {day(w.week_end)}</h1>
        </div>
        <div className="flex items-center gap-2">
          <button aria-label={t('weekly.prev')} onClick={() => setBack(back + 1)} className="grid size-9 place-items-center rounded-md border border-line hover:bg-raised"><Prev className="size-4" /></button>
          <button aria-label={t('weekly.next')} disabled={!back} onClick={() => setBack(back - 1)} className="grid size-9 place-items-center rounded-md border border-line hover:bg-raised disabled:opacity-30"><Next className="size-4" /></button>
          <button onClick={share} className="flex h-9 items-center gap-2 rounded-md bg-fg px-3.5 text-sm font-medium text-bg hover:bg-fg/85"><MessageCircle className="size-4" /> {t('daily.share')}</button>
        </div>
      </header>

      <section className="grid grid-cols-2 overflow-hidden rounded-xl border border-border lg:grid-cols-4">
        <Big n={w.finished} label={t('weekly.finished')} was={w.last_week.finished} />
        <Big n={w.late_now} label={t('weekly.lateNow')} tone={w.late_now > 0 ? 'red' : undefined} />
        <Big n={w.waiting_now ?? 0} label={t('weekly.waiting')} tone={(w.waiting_now ?? 0) > 0 ? 'blue' : undefined} />
        <Big n={w.next_week ?? 0} label={t('weekly.nextWeek')} />
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)]">
        <div className="flex flex-col gap-5">
          <Card title={t('weekly.decide')} note={decideCount ? t('weekly.decideNote') : undefined}>
            {decideCount === 0 && <Empty>{t('weekly.decideNone')}</Empty>}
            {lateList.map((x) => (
              <TaskRow key={`l${x.id}`} onClick={() => panel.open(x.id)} title={x.title} sub={sub(x)}
                pill={x.due_at ? t('weekly.lateDays', { count: Math.max(1, daysSince(x.due_at)) }) : t('weekly.lateNow')} tone="red" />
            ))}
            {waitingList.map((x) => (
              <TaskRow key={`w${x.id}`} onClick={() => panel.open(x.id)} title={x.title}
                sub={sub(x, x.reviewer ? t('weekly.waitingFor', { name: x.reviewer }) : null)}
                pill={daysSince(x.since) ? t('weekly.waitingDays', { count: daysSince(x.since) }) : t('weekly.waitingToday')} tone="blue" />
            ))}
            {extensionList.map((x) => (
              <TaskRow key={`e${x.id}`} onClick={() => panel.open(x.id)} title={x.title}
                sub={sub(x, t('weekly.asksUntil', { date: formatDue(x.new_due_at, locale) }))}
                pill={t('weekly.moreTime')} />
            ))}
          </Card>

          <Card title={t('weekly.doneTitle')} note={w.finished ? t('weekly.doneNote', { onTime: w.finished_on_time, late: w.finished_late }) : undefined}>
            {doneList.length === 0 && <Empty>{t('weekly.doneNone')}</Empty>}
            {(allDone ? doneList : doneList.slice(0, SHOWN)).map((x) => (
              <TaskRow key={x.id} onClick={() => panel.open(x.id)} title={x.title} sub={sub(x)}
                pill={x.on_time ? t('weekly.onTime') : t('weekly.lateDone')} tone={x.on_time ? undefined : 'red'} />
            ))}
            {doneList.length > SHOWN && (
              <button onClick={() => setAllDone(!allDone)} className="w-full px-4 py-2.5 text-start text-[13px] text-muted hover:bg-raised hover:text-fg">
                {allDone ? t('weekly.showLess') : t('weekly.showAll', { count: doneList.length })}
              </button>
            )}
          </Card>
        </div>

        <div className="flex flex-col gap-5">
          <Card title={t('weekly.activeProjects')} note={w.projects.length ? String(w.projects.length) : undefined}>
            {w.projects.length === 0 ? <Empty>{t('weekly.noProjects')}</Empty> : (
              <>
                <div className="grid grid-cols-[minmax(0,1fr)_44px_44px_44px] gap-2 bg-raised px-4 py-2 text-xs text-muted">
                  <span>{t('weekly.projects')}</span><span className="text-center">{t('weekly.colDone')}</span>
                  <span className="text-center">{t('weekly.colOpen')}</span><span className="text-center">{t('weekly.colLate')}</span>
                </div>
                {w.projects.map((p) => (
                  <Link key={p.id} to={`/projects/${p.id}`} className="grid min-h-[42px] grid-cols-[minmax(0,1fr)_44px_44px_44px] items-center gap-2 border-b border-border/60 px-4 text-[13px] last:border-0 hover:bg-raised">
                    <span className="flex min-w-0 flex-col leading-tight">
                      <span className="bidi truncate font-medium">{p.name}</span>
                      {p.paused && <span className="text-[11px] text-info">{t('weekly.paused')}</span>}
                    </span>
                    <span className={cn('text-center font-num', p.done_this_week ? 'font-semibold' : 'text-subtle')}>{p.done_this_week || '·'}</span>
                    <span className={cn('text-center font-num', p.open ? '' : 'text-subtle')}>{p.open || '·'}</span>
                    <span className={cn('text-center font-num font-semibold', p.late ? 'text-accent-ink' : 'text-subtle')}>{p.late || '·'}</span>
                  </Link>
                ))}
              </>
            )}
          </Card>

          {w.projects_closed.length > 0 && (
            <Card title={t('weekly.closed')}>
              {w.projects_closed.map((p) => (
                <Link key={`${p.id}-${p.round}`} to={`/projects/${p.id}`} className="flex items-center justify-between border-b border-border/60 px-4 py-2.5 text-sm last:border-0 hover:bg-raised">
                  <span className="bidi font-medium">{p.name}</span><span className="font-num text-xs text-muted">R{p.round}</span>
                </Link>
              ))}
            </Card>
          )}

          <Card title={t('weekly.nextWeek')} note={nextList.length ? String(nextList.length) : undefined}>
            {nextList.length === 0 ? <Empty>{t('weekly.nextNone')}</Empty> : (
              <>
                <p className="px-4 py-2.5 text-[13px] text-muted">{[...byDay].map(([d, n]) => `${d} ${n}`).join(' · ')}</p>
                {allNext && nextList.map((x) => (
                  <TaskRow key={x.id} onClick={() => panel.open(x.id)} title={x.title} sub={sub(x)} pill={x.due_at ? weekdayOf(x.due_at) : ''} />
                ))}
                <button onClick={() => setAllNext(!allNext)} className="w-full border-t border-border/60 px-4 py-2.5 text-start text-[13px] text-muted hover:bg-raised hover:text-fg">
                  {allNext ? t('weekly.showLess') : t('weekly.showAll', { count: nextList.length })}
                </button>
              </>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}

function Card({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-border">
      <h2 className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 text-[15px] font-semibold">
        <span>{title}</span>{note && <span className="text-xs font-normal text-muted">{note}</span>}
      </h2>
      {children}
    </section>
  )
}

const Empty = ({ children }: { children: ReactNode }) => <p className="px-4 py-4 text-sm text-muted">{children}</p>

function TaskRow({ title, sub, pill, tone, onClick }: { title: string; sub: string; pill: string; tone?: 'red' | 'blue'; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border/60 px-4 py-2.5 text-start last:border-0 hover:bg-raised">
      <span className="min-w-0">
        <span className="bidi block truncate text-sm font-medium">{title}</span>
        {sub && <span className="bidi block truncate text-xs text-muted">{sub}</span>}
      </span>
      {pill && (
        <span className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-xs',
          tone === 'red' ? 'bg-accent/10 text-accent-ink' : tone === 'blue' ? 'bg-info/10 text-info' : 'bg-raised text-muted')}>{pill}</span>
      )}
    </button>
  )
}

function Big({ n, label, was, tone }: { n: number; label: string; was?: number; tone?: 'red' | 'blue' }) {
  const { t } = useT()
  const diff = was == null ? 0 : n - was
  return (
    <div className="flex flex-col gap-1.5 border-b border-s border-border/70 px-[18px] py-4 lg:border-b-0">
      <span className="text-[13px] text-muted">{label}</span>
      <span className="flex items-baseline gap-2">
        <span className={cn('font-num text-[28px] font-semibold leading-none', tone === 'red' && 'text-accent-ink', tone === 'blue' && 'text-info')}>{n}</span>
        {was != null && (
          <span className="flex items-center gap-0.5 text-xs text-muted">
            {diff > 0 ? <ArrowUp className="size-3" /> : diff < 0 ? <ArrowDown className="size-3" /> : null}
            {t('weekly.lastWeek', { n: was })}
          </span>
        )}
      </span>
    </div>
  )
}
