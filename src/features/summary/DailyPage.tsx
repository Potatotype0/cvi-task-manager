/**
 * Daily summary for the top manager: big numbers first, then short lists of names.
 * Large text, almost no small print, one button to share it on WhatsApp.
 */
import { CalendarClock, CheckCircle2, Hand, MessageCircle, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/bits'
import { usePeople } from '@/features/people/api'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { todayISO } from '@/lib/dates'
import { useSummary, type SummaryTask } from './api'

const baghdadDay = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3600_000).toISOString().slice(0, 10)

export function DailyPage() {
  const { t, locale } = useT()
  const { byId } = usePeople()
  const { data: s, isLoading } = useSummary(null)
  const panel = useTaskPanel()
  const today = todayISO()

  if (isLoading || !s) return <div className="mx-auto max-w-3xl space-y-4 p-6"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>

  const dueToday = s.due_soon.filter((x) => x.due_at && baghdadDay(x.due_at) === today)
  const names = (x: SummaryTask) => (x.doers?.length ? x.doers : x.assignee_id ? [x.assignee_id] : [])
    .map((id) => byId.get(id)?.full_name ?? '—').join('، ')
  const free = s.free.map((f) => byId.get(f.profile_id)?.full_name).filter(Boolean) as string[]
  const date = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-IQ' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Baghdad' }).format(new Date())

  const share = () => {
    const lines = [
      `${t('daily.title')} — ${date}`,
      `${t('daily.late')}: ${s.late.length}`,
      ...s.late.map((x) => `• ${names(x)} — ${x.title}`),
      `${t('daily.today')}: ${dueToday.length}`,
      ...dueToday.map((x) => `• ${names(x)} — ${x.title}`),
      `${t('daily.finishedYesterday')}: ${s.yesterday.finished}`,
      ...(free.length ? [`${t('daily.free')}: ${free.join('، ')}`] : []),
    ]
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 pb-16 md:p-8">
      <header>
        <h1 className="text-[28px] font-bold leading-tight md:text-[34px]">{t('daily.greeting')}</h1>
        <p className="mt-1 text-lg text-muted">{date}</p>
      </header>

      <div className="grid grid-cols-2 gap-3">
        <Big n={s.late.length} label={t('daily.late')} icon={<TriangleAlert />} alert={s.late.length > 0} />
        <Big n={dueToday.length} label={t('daily.today')} icon={<CalendarClock />} />
        <Big n={s.yesterday.finished} label={t('daily.finishedYesterday')} icon={<CheckCircle2 />} />
        <Big n={free.length} label={t('daily.free')} icon={<Hand />} />
      </div>

      <List title={t('daily.late')} empty={t('daily.noneLate')} alert>
        {s.late.map((x) => (
          <Row key={x.id} onClick={() => panel.open(x.id)} who={names(x)} what={x.title}
            note={x.days_late ? t('daily.daysLate', { count: x.days_late }) : undefined} alert />
        ))}
      </List>

      <List title={t('daily.today')} empty={t('daily.noneToday')}>
        {dueToday.map((x) => <Row key={x.id} onClick={() => panel.open(x.id)} who={names(x)} what={x.title} />)}
      </List>

      <List title={t('daily.free')} empty={t('daily.noneFree')}>
        {free.length > 0 && <li className="px-5 py-4 text-xl font-semibold">{free.join('، ')}</li>}
      </List>

      <button onClick={share}
        className="press flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-fg text-lg font-semibold text-bg">
        <MessageCircle className="size-6" /> {t('daily.share')}
      </button>
    </div>
  )
}

function Big({ n, label, icon, alert }: { n: number; label: string; icon: ReactNode; alert?: boolean }) {
  return (
    <div className={cn('flex flex-col gap-1 rounded-2xl p-5', alert ? 'bg-accent text-white' : 'bg-surface shadow-card')}>
      <span className={cn('[&_svg]:size-6', alert ? 'text-white/90' : 'text-muted')}>{icon}</span>
      <span className="font-num text-[56px] font-bold leading-none">{n}</span>
      <span className={cn('text-lg font-medium', !alert && 'text-muted')}>{label}</span>
    </div>
  )
}

function List({ title, empty, alert, children }: { title: string; empty: string; alert?: boolean; children: ReactNode }) {
  const items = Array.isArray(children) ? children.filter(Boolean) : children ? [children] : []
  return (
    <section className="overflow-hidden rounded-2xl bg-surface shadow-card">
      <h2 className={cn('border-b border-border px-5 py-3 text-xl font-bold', alert && items.length > 0 && 'text-accent-ink')}>{title}</h2>
      {items.length ? <ul className="divide-y divide-border">{children}</ul> : <p className="px-5 py-4 text-lg text-muted">{empty}</p>}
    </section>
  )
}

function Row({ who, what, note, alert, onClick }: { who: string; what: string; note?: string; alert?: boolean; onClick: () => void }) {
  return (
    <li>
      <button onClick={onClick} className="flex w-full flex-col items-start gap-0.5 px-5 py-3.5 text-start hover:bg-raised">
        <span className="text-xl font-semibold">{who}</span>
        <span className="bidi text-lg text-muted">{what}</span>
        {note && <span className={cn('text-base font-medium', alert && 'text-accent-ink')}>{note}</span>}
      </button>
    </li>
  )
}
