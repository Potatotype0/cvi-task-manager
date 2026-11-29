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
  const fmt = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-IQ' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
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
    <div className="mx-auto max-w-3xl space-y-6 p-4 pb-16 md:p-8">
      <header className="flex items-center gap-2">
        <div className="flex-1">
          <h1 className="text-[28px] font-bold leading-tight md:text-[34px]">{t('weekly.title')}</h1>
          <p className="mt-1 text-lg text-muted">{day(w.week_start)} – {day(w.week_end)}</p>
        </div>
        <button aria-label={t('weekly.prev')} onClick={() => setBack(back + 1)} className="press grid size-11 place-items-center rounded-full bg-raised"><Prev className="size-5" /></button>
        <button aria-label={t('weekly.next')} disabled={!back} onClick={() => setBack(back - 1)} className="press grid size-11 place-items-center rounded-full bg-raised disabled:opacity-30"><Next className="size-5" /></button>
      </header>

      <div className="grid grid-cols-2 gap-3">
        <Big n={w.finished} label={t('weekly.finished')} was={w.last_week.finished} />
        <Big n={w.new} label={t('weekly.new')} was={w.last_week.new} />
        <Big n={w.late_now} label={t('weekly.lateNow')} alert={w.late_now > 0} />
        <Big n={w.open_now} label={t('weekly.open')} />
      </div>

      <section className="rounded-2xl bg-surface p-5 shadow-card">
        <h2 className="mb-3 text-xl font-bold">{t('weekly.howFinished')}</h2>
        <Bar a={w.finished_on_time} b={w.finished_late} />
        <div className="mt-2 flex justify-between text-lg">
          <span>{t('weekly.onTime')} <b className="font-num">{w.finished_on_time}</b></span>
          <span className={cn(w.finished_late > 0 && 'text-accent-ink')}>{t('weekly.lateDone')} <b className="font-num">{w.finished_late}</b></span>
        </div>
        {w.extensions > 0 && <p className="mt-2 text-base text-muted">{t('weekly.extensions', { count: w.extensions })}</p>}
      </section>

      {w.projects_closed.length > 0 && (
        <section className="rounded-2xl bg-surface p-5 shadow-card">
          <h2 className="mb-2 text-xl font-bold">{t('weekly.closed')}</h2>
          <ul className="space-y-1 text-lg">
            {w.projects_closed.map((p) => <li key={`${p.id}-${p.round}`} className="bidi">✓ {p.name} <span className="text-muted">R{p.round}</span></li>)}
          </ul>
        </section>
      )}

      <section className="overflow-hidden rounded-2xl bg-surface shadow-card">
        <h2 className="border-b border-border px-5 py-3 text-xl font-bold">{t('weekly.projects')}</h2>
        {w.projects.length === 0 && <p className="px-5 py-4 text-lg text-muted">{t('weekly.noProjects')}</p>}
        <ul className="divide-y divide-border">
          {w.projects.map((p) => (
            <li key={p.id}>
              <Link to={`/projects/${p.id}`} className="block px-5 py-3.5 hover:bg-raised">
                <div className="mb-1.5 flex items-baseline gap-2">
                  <span className="bidi flex-1 text-lg font-semibold">{p.name}</span>
                  <span className="font-num text-lg">{p.done}/{p.total}</span>
                </div>
                <Bar a={p.done} b={p.total - p.done} grey />
                <div className="mt-1 flex gap-3 text-base text-muted">
                  <span>{t('weekly.thisWeek', { count: p.done_this_week })}</span>
                  {p.late > 0 && <span className="text-accent-ink">{t('weekly.projectLate', { count: p.late })}</span>}
                  {p.paused && <span>{t('weekly.paused')}</span>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <button onClick={share} className="press flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-fg text-lg font-semibold text-bg">
        <MessageCircle className="size-6" /> {t('daily.share')}
      </button>
    </div>
  )
}

function Big({ n, label, was, alert }: { n: number; label: string; was?: number; alert?: boolean }) {
  const { t } = useT()
  const diff = was == null ? 0 : n - was
  return (
    <div className={cn('flex flex-col gap-1 rounded-2xl p-5', alert ? 'bg-accent text-white' : 'bg-surface shadow-card')}>
      <span className="font-num text-[56px] font-bold leading-none">{n}</span>
      <span className={cn('text-lg font-medium', !alert && 'text-muted')}>{label}</span>
      {was != null && (
        <span className="flex items-center gap-1 text-base text-muted">
          {diff > 0 ? <ArrowUp className="size-4" /> : diff < 0 ? <ArrowDown className="size-4" /> : null}
          {t('weekly.lastWeek', { n: was })}
        </span>
      )}
    </div>
  )
}

/** a = dark part, b = red part (or empty grey when grey is set). */
function Bar({ a, b, grey }: { a: number; b: number; grey?: boolean }) {
  const total = a + b
  return (
    <div className="flex h-3 overflow-hidden rounded-full bg-raised">
      <div className="bg-fg" style={{ width: total ? `${(a / total) * 100}%` : 0 }} />
      {!grey && <div className="bg-accent" style={{ width: total ? `${(b / total) * 100}%` : 0 }} />}
    </div>
  )
}
