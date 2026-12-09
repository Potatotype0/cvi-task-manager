/**
 * Weekly office report (Saturday–Thursday): the whole office, no per-person numbers.
 * Big numbers with last week beside them, then projects.
 */
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Skeleton } from '@/components/ui/bits'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { addDays, todayISO } from '@/lib/dates'
import { useWeekly } from './api'

export function WeeklyPage() {
  const { t, locale } = useT()
  const [back, setBack] = useState(0) // weeks back from this one
  const at = back ? new Date(`${addDays(todayISO(), -7 * back)}T12:00:00+03:00`).toISOString() : null
  const { data: w, isLoading } = useWeekly(at)
  const fmt = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-IQ-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
  const day = (iso: string) => fmt.format(new Date(`${iso}T00:00:00Z`))
  const Prev = locale === 'ar' ? ChevronRight : ChevronLeft
  const Next = locale === 'ar' ? ChevronLeft : ChevronRight

  if (isLoading || !w) return <div className="mx-auto max-w-3xl space-y-4 p-6"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>

  const share = () => {
    const lines = [
      `${t('weekly.title')} ${day(w.week_start)} – ${day(w.week_end)}`,
      `${t('weekly.finished')}: ${w.finished} (${t('weekly.onTime')} ${w.finished_on_time} · ${t('weekly.lateDone')} ${w.finished_late})`,
      `${t('weekly.new')}: ${w.new}`,
      `${t('weekly.lateNow')}: ${w.late_now}`,
      ...(w.projects_closed.length ? [`${t('weekly.closed')}: ${w.projects_closed.map((p) => p.name).join('، ')}`] : []),
      ...w.projects.map((p) => `• ${p.name}: ${p.done}/${p.total}`),
    ]
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank')
  }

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
        <Big n={w.new} label={t('weekly.new')} was={w.last_week.new} />
        <Big n={w.late_now} label={t('weekly.lateNow')} alert={w.late_now > 0} />
        <Big n={w.open_now} label={t('weekly.open')} />
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
        <section className="overflow-hidden rounded-xl border border-border">
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1.6fr)_80px_64px] gap-2.5 border-b border-border bg-raised px-4 py-2.5 text-xs text-muted">
            <span>{t('weekly.projects')}</span><span>{t('projects.tasks')}</span><span className="text-center">{t('weekly.thisWeekCol')}</span><span className="text-center">{t('projects.lateCol')}</span>
          </div>
          {w.projects.length === 0 && <p className="px-4 py-4 text-sm text-muted">{t('weekly.noProjects')}</p>}
          {w.projects.map((p) => (
            <Link key={p.id} to={`/projects/${p.id}`} className="grid min-h-[44px] grid-cols-[minmax(0,2fr)_minmax(0,1.6fr)_80px_64px] items-center gap-2.5 border-b border-border/60 px-4 text-[13px] last:border-0 hover:bg-raised">
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="bidi truncate font-medium">{p.name}</span>
                {p.paused && <span className="text-[11px] text-info">{t('weekly.paused')}</span>}
              </span>
              <span className="flex items-center gap-2">
                <span className="flex-1"><Bar a={p.done} b={p.total - p.done} grey /></span>
                <span dir="ltr" className="font-num text-[11px] text-muted">{p.done}/{p.total}</span>
              </span>
              <span className={cn('text-center font-num', p.done_this_week ? 'font-semibold' : 'text-subtle')}>{p.done_this_week ? `+${p.done_this_week}` : '0'}</span>
              <span className={cn('text-center font-num font-semibold', p.late ? 'text-accent-ink' : 'text-subtle')}>{p.late || '·'}</span>
            </Link>
          ))}
        </section>

        <div className="flex flex-col gap-5">
          <section className="rounded-xl border border-border p-[18px]">
            <h2 className="mb-3 text-base font-semibold">{t('weekly.howFinished')}</h2>
            <Bar a={w.finished_on_time} b={w.finished_late} />
            <div className="mt-2 flex justify-between text-sm">
              <span>{t('weekly.onTime')} <b className="font-num">{w.finished_on_time}</b></span>
              <span className={cn(w.finished_late > 0 && 'text-accent-ink')}>{t('weekly.lateDone')} <b className="font-num">{w.finished_late}</b></span>
            </div>
            {w.extensions > 0 && <p className="mt-2 text-[13px] text-muted">{t('weekly.extensions', { count: w.extensions })}</p>}
          </section>

          {w.projects_closed.length > 0 && (
            <section className="rounded-xl border border-border p-[18px]">
              <h2 className="mb-2 text-base font-semibold">{t('weekly.closed')}</h2>
              <ul className="space-y-1 text-sm">
                {w.projects_closed.map((p) => <li key={`${p.id}-${p.round}`} className="bidi border-s-[3px] border-fg ps-3">{p.name} <span className="font-num text-muted">R{p.round}</span></li>)}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

function Big({ n, label, was, alert }: { n: number; label: string; was?: number; alert?: boolean }) {
  const { t } = useT()
  const diff = was == null ? 0 : n - was
  return (
    <div className="flex flex-col gap-1.5 border-b border-s border-border/70 px-[18px] py-4 lg:border-b-0">
      <span className="text-[13px] text-muted">{label}</span>
      <span className="flex items-baseline gap-2">
        <span className={cn('font-num text-[28px] font-semibold leading-none', alert && 'text-accent-ink')}>{n}</span>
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

/** a = dark part, b = red part (or empty grey when grey is set). */
function Bar({ a, b, grey }: { a: number; b: number; grey?: boolean }) {
  const total = a + b
  return (
    <div className="flex h-1.5 overflow-hidden rounded-full bg-chip">
      <div className="bg-fg" style={{ width: total ? `${(a / total) * 100}%` : 0 }} />
      {!grey && <div className="bg-accent" style={{ width: total ? `${(b / total) * 100}%` : 0 }} />}
    </div>
  )
}
