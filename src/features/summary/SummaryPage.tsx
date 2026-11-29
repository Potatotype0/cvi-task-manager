import { AlertTriangle, CalendarClock, EyeOff, Hand, Inbox, LayoutDashboard, MessageCircle } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Avatar, AvatarStack, Skeleton } from '@/components/ui/bits'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { whatsappLink } from '@/features/tasks/whatsapp'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { useLabels } from '@/features/tasks/workApi'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { formatDue } from '@/lib/dates'
import { canSeeEverything } from '@/lib/permissions'
import { useSummary, type SummaryTask } from './api'

/** Everything a manager needs each morning, in the agreed order; every line opens its item. */
export function SummaryPage() {
  const { t, locale, pick } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const { data: labels = [] } = useLabels()
  const teams = labels.filter((l) => l.kind === 'team')
  // A lower manager starts on their own team; the top level on the whole office.
  const myTeam = teams.find((l) => l.manager_id === me.id)?.id ?? null
  const [label, setLabel] = useState<string | null>(canSeeEverything(me) ? null : myTeam)
  const { data: s, isLoading } = useSummary(label)
  const panel = useTaskPanel()

  const name = (id: string | null | undefined) => byId.get(id ?? '')?.full_name ?? '—'
  // Every person doing the task, not only the first one.
  const doersOf = (x: SummaryTask) => (x.doers?.length ? x.doers : x.assignee_id ? [x.assignee_id] : [])
  const taskLine = (x: SummaryTask, right: ReactNode, wa?: boolean) => (
    <li key={x.id} className="flex items-center gap-3 px-4 py-2.5">
      <AvatarStack people={doersOf(x).map((id) => byId.get(id))} size={26} />
      <button onClick={() => panel.open(x.id)} className="min-w-0 flex-1 text-start">
        <span className="bidi block truncate text-sm">{x.title}</span>
        <span className="text-xs text-muted">{doersOf(x).map(name).join('، ') || '—'}{x.due_at && ` · ${formatDue(x.due_at, locale)}`}</span>
      </button>
      {right}
      {wa && (
        <a href={whatsappLink(byId.get(x.assignee_id ?? '')?.phone ?? null, `${x.title}\n${formatDue(x.due_at ?? '', locale)}`)} target="_blank" rel="noreferrer"
          title={t('whatsapp.send')} className="rounded-md p-1.5 text-muted hover:bg-raised hover:text-fg"><MessageCircle className="size-4" /></a>
      )}
    </li>
  )

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 px-3 py-6 sm:px-6">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="flex flex-1 items-center gap-2 text-xl font-semibold"><LayoutDashboard className="size-5" /> {t('summary.title')}</h1>
        <div className="flex rounded-full border border-line bg-surface p-1">
          {[{ id: null, label: t('summary.allOffice') }, ...teams.map((l) => ({ id: l.id, label: pick(l) }))].map((o) => (
            <button key={o.id ?? 'all'} onClick={() => setLabel(o.id)}
              className={cn('press h-8 rounded-full px-3 text-[13px] text-muted', label === o.id && 'bg-fg text-bg')}>{o.label}</button>
          ))}
        </div>
      </header>

      {isLoading || !s ? <Skeleton className="h-64" /> : (
        <>
          <Card icon={<AlertTriangle />} title={t('summary.late')} count={s.late.length} attention={s.late.length > 0}>
            {s.late.map((x) => taskLine(x, <span className="font-num text-xs font-semibold text-accent-ink">{t('summary.daysLate', { n: x.days_late })}</span>, true))}
          </Card>
          <Card icon={<CalendarClock />} title={t('summary.dueSoon')} count={s.due_soon.length}>
            {s.due_soon.map((x) => taskLine(x, null))}
          </Card>
          <Card icon={<Hand />} title={t('summary.free')} count={s.free.length}>
            {s.free.map((f) => (
              <li key={f.profile_id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <Avatar person={byId.get(f.profile_id)} size={26} /><span className="flex-1">{name(f.profile_id)}</span>
                <span className={cn('rounded-full px-2 py-0.5 text-xs', f.reason === 'asked' ? 'bg-fg text-bg' : 'bg-raised text-muted')}>{t(`summary.reason_${f.reason}`)}</span>
              </li>
            ))}
          </Card>
          <Card icon={<EyeOff />} title={t('summary.notOpened')} count={s.not_opened.length}>
            {s.not_opened.map((x) => taskLine(x, <span className="text-xs text-muted">{name(x.given_by)}</span>))}
          </Card>
          <Card icon={<Inbox />} title={t('summary.openRequests')} count={s.open_requests.length}>
            {s.open_requests.map((r) => (
              <li key={r.id}><Link to="/requests" className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-raised">
                <span className="bidi min-w-0 flex-1 truncate">{r.title}</span>
                <span className="text-xs text-muted">{name(r.from_id)} → {name(r.to_id)}</span>
              </Link></li>
            ))}
          </Card>
          <Card icon={<LayoutDashboard />} title={t('summary.projects')} count={s.projects.length}>
            {s.projects.map((p) => (
              <li key={p.id}><Link to={`/projects/${p.id}`} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-raised">
                <span className="bidi min-w-0 flex-1 truncate">{p.name}</span>
                {p.stalled && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent-ink">{t('summary.stalled')}</span>}
                <span className="h-1.5 w-24 overflow-hidden rounded-full bg-raised"><span className="block h-full bg-fg" style={{ width: `${p.total ? (100 * p.done) / p.total : 0}%` }} /></span>
                <span className="w-12 text-end font-num text-xs text-muted">{p.done}/{p.total}</span>
              </Link></li>
            ))}
          </Card>
          <section className="grid grid-cols-3 gap-3">
            {(['assigned', 'finished', 'late'] as const).map((k) => (
              <div key={k} className="rounded-xl bg-surface p-4 text-center shadow-[0_0_0_1px_rgb(var(--line))]">
                <div className={cn('font-num text-2xl font-semibold', k === 'late' && s.yesterday.late > 0 && 'text-accent-ink')}>{s.yesterday[k]}</div>
                <div className="text-xs text-muted">{t(`summary.yesterday_${k}`)}</div>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  )
}

function Card({ icon, title, count, attention, children }: { icon: ReactNode; title: string; count: number; attention?: boolean; children: ReactNode }) {
  const { t } = useT()
  return (
    <section className="overflow-hidden rounded-xl bg-surface shadow-[0_0_0_1px_rgb(var(--line))]">
      <h2 className={cn('flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-semibold [&_svg]:size-4', attention && 'text-accent-ink')}>
        {icon}<span className="flex-1">{title}</span><span className="font-num text-muted">{count}</span>
      </h2>
      {count === 0 ? <p className="px-4 py-3 text-[13px] text-muted">{t('summary.none')}</p> : <ul className="divide-y divide-border">{children}</ul>}
    </section>
  )
}
