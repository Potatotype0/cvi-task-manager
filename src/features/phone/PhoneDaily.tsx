/** Phone, "الآن" for a manager: approve first, then what is late, who has no work, and what is due today. */
import { CalendarRange, ChevronDown, MessageCircle, MoreHorizontal } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { undoable } from '@/components/UndoToast'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import type { OfficeSummary } from '@/features/summary/api'
import { useReview, useUpdateTask } from '@/features/tasks/api'
import { openNewTask } from '@/features/tasks/newTaskBus'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { formatDue } from '@/lib/dates'
import { Act, Head, Line, PAGE, SearchLink, squareBtn, Top, useWhen } from './parts'

type Row = OfficeSummary['late'][number]

export function PhoneDaily({ s, dueToday, name, doers, inReview, onShare, team, teams, onTeam, people }: {
  s: OfficeSummary; dueToday: Row[]; name: (id: string | null | undefined) => string; doers: (x: { doers?: string[]; assignee_id?: string | null }) => string
  inReview: Set<string>; onShare: () => void; team: string | null; teams: { id: string; label: string }[]; onTeam: (id: string | null) => void
  /** Who is working on what this week, a line per person. */
  people: ReactNode
}) {
  const { t, locale } = useT()
  const navigate = useNavigate()
  const panel = useTaskPanel()
  const review = useReview()
  const update = useUpdateTask()
  const when = useWhen()
  const [more, setMore] = useState(false)
  // Handed-in work is not late by its doer any more: it is in the list above, waiting for the manager.
  const late = s.late.filter((x) => !inReview.has(x.id))
  const approve = (id: string) => void undoable(t('task.approvedUndo'),
    () => review.mutateAsync({ taskId: id, decision: 'approved' }).then(() => {}),
    () => update.mutateAsync({ id, patch: { status: 'in_review' } }).then(() => {})).catch(() => {})
  const free = s.workload.filter((p) => p.asked || p.open === 0).sort((a, b) => Number(b.asked) - Number(a.asked))
  const quiet = !s.to_review.length && !late.length && !dueToday.length
  const extra = s.given_yesterday.length + s.not_opened.length + s.finished_yesterday.length + s.projects.length > 0

  return (
    <>
      <Top title={t('daily.title')} right={<>
        <Menu trigger={<button type="button" aria-label={t('common.more')} className={squareBtn}><MoreHorizontal /></button>}>
          {teams.length > 1 && <>
            {[{ id: null as string | null, label: t('summary.allOffice') }, ...teams].map((o) => <MenuItem key={o.id ?? 'all'} active={team === o.id} onSelect={() => onTeam(o.id)}>{o.label}{team === o.id && ' ✓'}</MenuItem>)}
            <MenuSeparator />
          </>}
          <MenuItem onSelect={onShare}><MessageCircle /> {t('daily.share')}</MenuItem>
          <MenuItem onSelect={() => navigate('/weekly')}><CalendarRange /> {t('nav.weekly')}</MenuItem>
        </Menu>
        <SearchLink />
      </>}>
        {team && <p className="text-sm font-semibold text-muted">{teams.find((x) => x.id === team)?.label}</p>}
      </Top>
      <div className={PAGE}>
        {quiet && <p className="py-6 text-lg font-semibold leading-8">{t('phone.quiet')}</p>}
        {s.to_review.length > 0 && (
          <section>
            <Head>{t('daily.toApprove')}</Head>
            <ul>{s.to_review.map((x) => (
              <Line key={x.id} title={x.title} sub={doers(x)} unread={x.id} onOpen={() => panel.open(x.id)}
                action={<Act disabled={review.isPending} onClick={() => approve(x.id)}>{t('task.approve')}</Act>} />
            ))}</ul>
          </section>
        )}
        {late.length > 0 && (
          <section>
            <Head tone="late">{t('daily.late')}</Head>
            <ul>{late.map((x) => <Line key={x.id} title={x.title} sub={doers(x)} unread={x.id} tone="late" end={t('phone.lateBy', { count: x.days_late ?? 0 })} onOpen={() => panel.open(x.id)} />)}</ul>
          </section>
        )}
        {free.length > 0 && (
          <section>
            <Head>{t('phone.noWork')}</Head>
            <ul>{free.map((p) => (
              <Line key={p.profile_id} title={name(p.profile_id)} sub={p.asked ? <span className="font-semibold text-info">{t('daily.asked')}</span> : t('daily.noTasks')} to="/tasks?view=follow"
                action={<Act kind={p.asked ? 'blue' : 'line'} onClick={() => openNewTask({ assignees: [p.profile_id] })}>{t('daily.giveTask')}</Act>} />
            ))}</ul>
          </section>
        )}
        {dueToday.length > 0 && (
          <section>
            <Head>{t('daily.today')}</Head>
            <ul>{dueToday.map((x) => { const w = when({ due_at: x.due_at ?? null, due_date: x.due_at ? new Date(Date.parse(x.due_at) + 3 * 36e5).toISOString().slice(0, 10) : null, status: 'todo' }); return <Line key={x.id} title={x.title} sub={doers(x)} unread={x.id} end={w.text} tone={w.tone} onOpen={() => panel.open(x.id)} /> })}</ul>
          </section>
        )}
        {people && <section><Head>{t('daily.weekTitle')}</Head><div className="mt-2">{people}</div></section>}
        {extra && (
          <button type="button" onClick={() => setMore(!more)} aria-expanded={more} className="mt-6 flex min-h-12 w-full items-center justify-between rounded-xl bg-chip px-4 text-[15px] font-semibold">
            {t('phone.restOfDay')}<ChevronDown className={cn('size-5 transition-transform', more && 'rotate-180')} />
          </button>
        )}
        {more && <>
          {s.not_opened.length > 0 && <section><Head>{t('daily.notOpened')}</Head><ul>{s.not_opened.map((x) => <Line key={x.id} title={x.title} sub={doers(x)} onOpen={() => panel.open(x.id)} />)}</ul></section>}
          {s.given_yesterday.length > 0 && <section><Head>{t('daily.givenYesterday')}</Head><ul>{s.given_yesterday.map((x) => <Line key={x.id} title={x.title} sub={x.due_at ? `${doers(x)}${t('phone.comma')}${formatDue(x.due_at, locale)}` : doers(x)} onOpen={() => panel.open(x.id)} />)}</ul></section>}
          {s.finished_yesterday.length > 0 && <section><Head>{t('daily.finishedYesterday')}</Head><ul>{s.finished_yesterday.map((x) => <Line key={x.id} title={x.title} sub={doers(x)} onOpen={() => panel.open(x.id)} />)}</ul></section>}
          {s.projects.length > 0 && <section><Head>{t('daily.projects')}</Head><ul>{s.projects.map((p) => <Line key={p.id} title={p.name} to={`/projects/${p.id}`} tone={p.stalled || p.late ? 'late' : undefined} end={p.stalled ? t('summary.stalled') : p.late ? t('daily.lateN', { n: p.late }) : t('phone.doneOf', { done: p.done, total: p.total })} />)}</ul></section>}
        </>}
      </div>
    </>
  )
}
