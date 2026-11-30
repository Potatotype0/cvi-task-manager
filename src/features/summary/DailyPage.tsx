/**
 * ملخص اليوم — the one summary page for every manager (the top manager sees the whole
 * office; a lower manager starts on their own team). Big numbers first, then who is
 * doing what, then the lists. Large text, names before details.
 */
import { CalendarClock, CheckCircle2, Hand, MessageCircle, TriangleAlert } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Skeleton } from '@/components/ui/bits'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { useLabels } from '@/features/tasks/workApi'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { formatDue, todayISO } from '@/lib/dates'
import { canSeeEverything } from '@/lib/permissions'
import { useSummary, type OfficeSummary, type SummaryTask } from './api'

const baghdadDay = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3600_000).toISOString().slice(0, 10)

export function DailyPage() {
  const { t, locale, pick } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const { data: labels = [] } = useLabels()
  const teams = labels.filter((l) => l.kind === 'team')
  const myTeam = teams.find((l) => l.manager_id === me.id)?.id ?? null
  const [team, setTeam] = useState<string | null>(canSeeEverything(me) ? null : myTeam)
  const { data: s, isLoading } = useSummary(team)
  const panel = useTaskPanel()
  const today = todayISO()

  if (isLoading || !s) return <div className="mx-auto max-w-3xl space-y-4 p-6"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>

  const name = (id: string | null | undefined) => byId.get(id ?? '')?.full_name ?? '—'
  const doers = (x: { doers?: string[]; assignee_id?: string | null }) =>
    (x.doers?.length ? x.doers : x.assignee_id ? [x.assignee_id] : []).map(name).join('، ') || '—'
  const dueToday = s.due_soon.filter((x) => x.due_at && baghdadDay(x.due_at) === today)
  const asked = s.free.map((f) => name(f.profile_id))
  const date = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-IQ' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Baghdad' }).format(new Date())
  const people = [...s.workload].sort((a, b) => Number(b.asked) - Number(a.asked) || b.late - a.late || a.open - b.open)

  const share = () => {
    const lines = [
      `${t('daily.title')} — ${date}`,
      `${t('daily.late')}: ${s.late.length}`, ...s.late.map((x) => `• ${doers(x)} — ${x.title}`),
      `${t('daily.today')}: ${dueToday.length}`, ...dueToday.map((x) => `• ${doers(x)} — ${x.title}`),
      `${t('daily.finishedYesterday')}: ${s.finished_yesterday.length}`,
      ...(asked.length ? [`${t('daily.free')}: ${asked.join('، ')}`] : []),
    ]
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 pb-16 md:p-8">
      <header className="space-y-3">
        <div>
          <h1 className="text-[28px] font-bold leading-tight md:text-[34px]">{t('daily.greeting')}</h1>
          <p className="mt-1 text-lg text-muted">{date}</p>
        </div>
        {teams.length > 1 && (
          <div className="flex w-fit rounded-full border border-line bg-surface p-1">
            {[{ id: null, label: t('summary.allOffice') }, ...teams.map((l) => ({ id: l.id, label: pick(l) }))].map((o) => (
              <button key={o.id ?? 'all'} onClick={() => setTeam(o.id)}
                className={cn('press h-9 rounded-full px-4 text-sm text-muted', team === o.id && 'bg-fg text-bg')}>{o.label}</button>
            ))}
          </div>
        )}
      </header>

      <div className="grid grid-cols-2 gap-3">
        <Big n={s.late.length} label={t('daily.late')} icon={<TriangleAlert />} alert={s.late.length > 0} />
        <Big n={dueToday.length} label={t('daily.today')} icon={<CalendarClock />} />
        <Big n={s.finished_yesterday.length} label={t('daily.finishedYesterday')} icon={<CheckCircle2 />} />
        <Big n={asked.length} label={t('daily.free')} icon={<Hand />} />
      </div>

      <Card title={t('daily.workload')} empty={t('daily.noPeople')}>
        {people.map((p) => (
          <li key={p.profile_id} className="px-5 py-3.5">
            <div className="flex items-center gap-2">
              <span className="flex-1 text-xl font-semibold">{name(p.profile_id)}</span>
              {p.asked && <Badge dark>{t('daily.asked')}</Badge>}
              {!p.asked && p.open === 0 && <Badge>{t('daily.noTasks')}</Badge>}
              {p.late > 0 && <Badge red>{t('daily.lateN', { n: p.late })}</Badge>}
              {p.open > 0 && <span className="font-num text-lg text-muted">{t('daily.openN', { n: p.open })}</span>}
            </div>
            {p.next && (
              <button onClick={() => panel.open(p.next!.id)} className="mt-0.5 block w-full text-start">
                <span className="bidi text-lg text-muted">{p.next.title}</span>
                {p.next.due_at && <span className="ms-2 font-num text-base text-muted">· {formatDue(p.next.due_at, locale)}</span>}
              </button>
            )}
          </li>
        ))}
      </Card>

      <Card title={t('daily.late')} empty={t('daily.noneLate')} alert={s.late.length > 0}>
        {s.late.map((x) => (
          <Row key={x.id} onClick={() => panel.open(x.id)} who={doers(x)} what={x.title}
            note={x.days_late ? t('daily.daysLate', { count: x.days_late }) : t('daily.dueToday')} alert />
        ))}
      </Card>

      <Card title={t('daily.today')} empty={t('daily.noneToday')}>
        {dueToday.map((x) => <Row key={x.id} onClick={() => panel.open(x.id)} who={doers(x)} what={x.title} />)}
      </Card>

      {s.to_review.length > 0 && (
        <Card title={t('daily.toApprove')} empty="">
          {s.to_review.map((x) => (
            <Row key={x.id} onClick={() => panel.open(x.id)} who={doers(x)} what={x.title}
              note={t('daily.waitingFor', { name: name(x.reviewer_id) })} />
          ))}
        </Card>
      )}

      {s.given_yesterday.length > 0 && (
        <Card title={t('daily.givenYesterday')} empty="">
          {s.given_yesterday.map((x) => (
            <Row key={x.id} onClick={() => panel.open(x.id)} who={`${name(x.given_by)} ← ${doers(x)}`} what={x.title}
              note={x.due_at ? formatDue(x.due_at, locale) : undefined} />
          ))}
        </Card>
      )}

      {s.finished_yesterday.length > 0 && (
        <Card title={t('daily.finishedYesterday')} empty="">
          {s.finished_yesterday.map((x) => <Row key={x.id} onClick={() => panel.open(x.id)} who={doers(x)} what={x.title} />)}
        </Card>
      )}

      {s.not_opened.length > 0 && (
        <Card title={t('daily.notOpened')} empty="">
          {s.not_opened.map((x) => (
            <Row key={x.id} onClick={() => panel.open(x.id)} who={doers(x)} what={x.title} note={t('daily.givenBy', { name: name(x.given_by) })} />
          ))}
        </Card>
      )}

      <Card title={t('daily.projects')} empty={t('daily.noProjects')}>
        {s.projects.map((p) => <ProjectLine key={p.id} p={p} />)}
      </Card>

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

function Card({ title, empty, alert, children }: { title: string; empty: string; alert?: boolean; children: ReactNode }) {
  const items = (Array.isArray(children) ? children : [children]).filter(Boolean)
  return (
    <section className="overflow-hidden rounded-2xl bg-surface shadow-card">
      <h2 className={cn('border-b border-border px-5 py-3 text-xl font-bold', alert && 'text-accent-ink')}>{title}</h2>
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
        {note && <span className={cn('text-base font-medium', alert ? 'text-accent-ink' : 'text-muted')}>{note}</span>}
      </button>
    </li>
  )
}

function Badge({ children, red, dark }: { children: ReactNode; red?: boolean; dark?: boolean }) {
  return (
    <span className={cn('rounded-full px-3 py-0.5 text-sm font-semibold', red ? 'bg-accent-soft text-accent-ink' : dark ? 'bg-fg text-bg' : 'bg-raised text-muted')}>{children}</span>
  )
}

function ProjectLine({ p }: { p: OfficeSummary['projects'][number] }) {
  const { t } = useT()
  const pct = p.total ? (100 * p.done) / p.total : 0
  return (
    <li>
      <Link to={`/projects/${p.id}`} className="block px-5 py-3.5 hover:bg-raised">
        <div className="mb-1.5 flex items-baseline gap-2">
          <span className="bidi flex-1 text-lg font-semibold">{p.name}</span>
          <span className="font-num text-lg">{p.done}/{p.total}</span>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-raised"><div className="h-full bg-fg" style={{ width: `${pct}%` }} /></div>
        {(p.late > 0 || p.stalled) && (
          <div className="mt-1.5 flex gap-3 text-base font-medium text-accent-ink">
            {p.late > 0 && <span>{t('daily.lateN', { n: p.late })}</span>}
            {p.stalled && <span>{t('summary.stalled')}</span>}
          </div>
        )}
      </Link>
    </li>
  )
}

export type { SummaryTask }
