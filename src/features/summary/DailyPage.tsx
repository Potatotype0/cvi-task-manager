/**
 * ملخص اليوم — the one summary page for every manager (the top manager sees the whole
 * office; a lower manager starts on their own team). Big numbers first, then who is
 * doing what, then the lists. Large text, names before details.
 */
import { CheckCircle2, ChevronLeft, ChevronRight, MessageCircle, Plus, Undo2 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Avatar, InfoTip, PRIORITY_COLOR, Skeleton } from '@/components/ui/bits'
import { undoable } from '@/components/UndoToast'
import { useReview, useUpdateTask } from '@/features/tasks/api'
import { openNewTask } from '@/features/tasks/newTaskBus'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { useTasks } from '@/features/tasks/api'
import { useLabels } from '@/features/tasks/workApi'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { addDays, formatDue, todayISO, weekStartOf } from '@/lib/dates'
import { assigneeIds, type Priority } from '@/lib/types'
import { useSummary, type OfficeSummary, type SummaryTask } from './api'

const baghdadDay = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3600_000).toISOString().slice(0, 10)

export function DailyPage() {
  const { t, locale, pick } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const { data: labels = [] } = useLabels()
  const teams = labels.filter((l) => l.kind === 'team')
  // Everyone opens on the whole office (owner's call 2026-12-09); Office / Site narrow it.
  const [team, setTeam] = useState<string | null>(null)
  // Clicking one of the four numbers lights its items and jumps to its list.
  const [focus, setFocus] = useState<Focus>(null)
  const jump = (f: Exclude<Focus, null>) => {
    setFocus((cur) => (cur === f ? null : f))
    document.getElementById(`daily-${f}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const { data: s, isLoading } = useSummary(team)
  const panel = useTaskPanel()
  const today = todayISO()
  const { data: allTasks = [] } = useTasks()
  // Which week the grid shows: 0 = this week, 1 = next week, -1 = last week…
  const [weekOffset, setWeekOffset] = useState(0)
  const thisWeek = weekStartOf(today)
  const weekStart = addDays(thisWeek, weekOffset * 7)
  const weekDays = useMemo(() => Array.from({ length: 6 }, (_, i) => addDays(weekStart, i)), [weekStart])

  // Open tasks per person per day of the shown week (Sat–Thu; a Friday deadline sits on Thursday).
  // On this week, older late tasks sit on Saturday. Tasks after the shown week are counted per person.
  const { grid, later } = useMemo(() => {
    const m = new Map<string, { id: string; title: string; late: boolean; priority: Priority }[][]>()
    const after = new Map<string, number>()
    const friday = addDays(weekStart, 6)
    for (const x of allTasks) {
      if (x.status === 'done' || x.parent_id) continue
      const due = x.due_at ? baghdadDay(x.due_at) : x.due_date
      if (!due) continue
      if (due > friday) {
        for (const pid of assigneeIds(x)) after.set(pid, (after.get(pid) ?? 0) + 1)
        continue
      }
      const col = due < weekStart ? (weekOffset === 0 ? 0 : -1) : due === friday ? 5 : weekDays.indexOf(due)
      if (col < 0) continue
      for (const pid of assigneeIds(x)) {
        const row = m.get(pid) ?? weekDays.map(() => [])
        row[col].push({ id: x.id, title: x.title, late: due < today, priority: x.priority })
        m.set(pid, row)
      }
    }
    return { grid: m, later: after }
  }, [allTasks, weekDays, weekStart, weekOffset, today])

  if (isLoading || !s) return <div className="mx-auto max-w-3xl space-y-4 p-6"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>

  const name = (id: string | null | undefined) => byId.get(id ?? '')?.full_name ?? '—'
  const doers = (x: { doers?: string[]; assignee_id?: string | null }) =>
    (x.doers?.length ? x.doers : x.assignee_id ? [x.assignee_id] : []).map(name).join('، ') || '—'
  const dueToday = s.due_soon.filter((x) => x.due_at && baghdadDay(x.due_at) === today)
  const asked = s.free.map((f) => name(f.profile_id))
  const date = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Baghdad' }).format(new Date())
  const people = [...s.workload].sort((a, b) => Number(b.asked) - Number(a.asked) || b.late - a.late || b.open - a.open)
  const dayFmt = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', timeZone: 'UTC' })
  const dayNum = (iso: string) => String(Number(iso.slice(8, 10)))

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
    <div className="mx-auto max-w-[1400px] space-y-7 p-4 pb-16 md:px-9 md:py-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-muted">{date}</p>
          <h1 className="mt-1.5 text-[26px] font-semibold leading-tight">{t('daily.greeting')}{me.full_name ? `${locale === 'ar' ? '، ' : ', '}${me.full_name.split(/\s+/)[0]}` : ''}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {teams.length > 1 && (
            <div className="flex rounded-[9px] bg-chip p-[3px]">
              {[{ id: null, label: t('summary.allOffice') }, ...teams.map((l) => ({ id: l.id, label: pick(l) }))].map((o) => (
                <button key={o.id ?? 'all'} onClick={() => setTeam(o.id)}
                  className={cn('h-[30px] rounded-[7px] px-3.5 text-[13px]', team === o.id && 'bg-surface font-medium shadow-[0_1px_2px_rgba(0,0,0,.08)]')}>{o.label}</button>
              ))}
            </div>
          )}
          <Link to="/weekly" className="flex h-9 items-center rounded-md border border-line px-3.5 text-sm hover:bg-raised">{t('nav.weekly')}</Link>
          <button onClick={share} className="flex h-9 items-center gap-2 rounded-md border border-line px-3.5 text-sm hover:bg-raised"><MessageCircle className="size-4" />{t('daily.share')}</button>
        </div>
      </header>

      <section aria-label={t('daily.title')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Big n={s.late.length} label={t('daily.late')} on={focus === 'late'} onClick={() => jump('late')} sub={s.late.length ? t('daily.atPeople', { count: new Set(s.late.flatMap((x) => x.doers?.length ? x.doers : x.assignee_id ? [x.assignee_id] : [])).size }) : ''} tone={s.late.length ? 'red' : undefined} />
        <Big n={dueToday.length} label={t('daily.today')} on={focus === 'today'} onClick={() => jump('today')} sub="" />
        <Big n={s.to_review.length} label={t('daily.toApprove')} on={focus === 'approve'} onClick={() => jump('approve')} sub="" tone={s.to_review.length ? 'blue' : undefined} />
        <Big n={asked.length} label={t('daily.free')} on={focus === 'free'} onClick={() => jump('free')} sub={asked.join('، ')} tone={asked.length ? 'blue' : undefined} />
      </section>

      {/* The two lists a manager acts on first, right under the numbers. */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card id="daily-late" lit={focus === 'late'} title={t('daily.late')} count={s.late.length} empty={t('daily.noneLate')} alert={s.late.length > 0}>
          {s.late.map((x) => (
            <Row key={x.id} onClick={() => panel.open(x.id)} who={doers(x)} what={x.title}
              note={x.days_late ? t('daily.daysLate', { count: x.days_late }) : t('daily.dueToday')} alert />
          ))}
        </Card>
        <Card id="daily-approve" lit={focus === 'approve'} title={t('daily.toApprove')} count={s.to_review.length} empty={t('daily.noneToApprove')}>
          {s.to_review.map((x) => (
            <ApproveRow key={x.id} id={x.id} onOpen={() => panel.open(x.id)} who={doers(x)} what={x.title} note={t('daily.waitingFor', { name: name(x.reviewer_id) })} />
          ))}
        </Card>
      </div>

      <section id="daily-free" aria-label={t('daily.workload')} className="scroll-mt-4 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <h2 className="text-lg font-semibold">{weekOffset === 0 ? t('daily.weekTitle') : t('daily.weekOf', { from: `${dayNum(weekDays[0])}/${Number(weekDays[0].slice(5, 7))}`, to: `${dayNum(weekDays[5])}/${Number(weekDays[5].slice(5, 7))}` })}</h2>
          <InfoTip text={t('daily.weekHint')} />
          <span className="flex-1" />
          <div className="flex items-center gap-1">
            <button onClick={() => setWeekOffset((w) => w - 1)} title={t('weekly.prev')} className="press flex size-8 items-center justify-center rounded-md border border-line hover:bg-raised">
              <ChevronRight className="size-4 ltr:rotate-180" />
            </button>
            {weekOffset !== 0 && (
              <button onClick={() => setWeekOffset(0)} className="press h-8 rounded-md border border-line px-3 text-[13px] hover:bg-raised">{t('daily.thisWeek')}</button>
            )}
            <button onClick={() => setWeekOffset((w) => w + 1)} title={t('weekly.next')} className="press flex h-8 items-center gap-1 rounded-md border border-line px-2.5 text-[13px] hover:bg-raised">
              {t('weekly.next')}<ChevronLeft className="size-4 ltr:rotate-180" />
            </button>
          </div>
        </div>
        {people.length === 0 ? <p className="text-muted">{t('daily.noPeople')}</p> : (
          <div className="scrollbar-thin overflow-x-auto rounded-xl border border-border">
            <div className="min-w-[1100px]">
              <div className="grid grid-cols-[250px_repeat(6,minmax(0,1fr))_64px_64px_64px] border-b border-border bg-raised text-xs text-muted">
                <span className="px-3.5 py-2.5">{t('daily.person')}</span>
                {weekDays.map((d) => (
                  <span key={d} className={cn('px-2 py-2.5', d === today && 'bg-info-soft font-semibold text-info')}>
                    {dayFmt.format(new Date(`${d}T00:00:00Z`))}{d === today ? ` · ${t('daily.todayShort')}` : ''} <span className="font-num">{dayNum(d)}</span>
                  </span>
                ))}
                <span className="px-2 py-2.5 text-center" title={t('daily.laterHint')}>{t('daily.later')}</span>
                <span className="px-2 py-2.5 text-center">{t('daily.open')}</span>
                <span className="px-2 py-2.5 text-center">{t('daily.late')}</span>
              </div>
              {people.map((p) => {
                const row = grid.get(p.profile_id) ?? weekDays.map(() => [])
                const idle = p.asked || p.open === 0
                const person = byId.get(p.profile_id)
                return (
                  <div key={p.profile_id} className={cn('grid min-h-[48px] grid-cols-[250px_repeat(6,minmax(0,1fr))_64px_64px_64px] border-b border-border/70 transition-opacity last:border-0', idle && 'bg-info-soft/60',
                    focus === 'free' && !idle && 'opacity-35')}>
                    <div className="flex min-w-0 items-center gap-2.5 px-3.5 py-1.5">
                      <Avatar person={person} size={28} />
                      <span className="flex min-w-0 flex-1 flex-col leading-tight">
                        <span className="truncate text-[13px] font-medium">{name(p.profile_id)}</span>
                        {p.asked ? <span className="text-[11px] text-info">{t('daily.asked')}</span>
                          : p.open === 0 ? <span className="text-[11px] text-info">{t('daily.noTasks')}</span> : null}
                      </span>
                      {idle && p.profile_id !== me.id && (
                        <button onClick={() => openNewTask({ assignees: [p.profile_id] })} title={t('daily.giveTask')}
                          className="press flex h-7 shrink-0 items-center gap-1 rounded-md bg-fg px-2 text-[11px] font-medium text-bg hover:bg-fg/85">
                          <Plus className="size-3.5" />{t('daily.giveTask')}
                        </button>
                      )}
                    </div>
                    {row.map((cell, i) => (
                      <div key={i} className={cn('flex min-w-0 flex-col gap-1 p-1.5', weekDays[i] === today && !idle && 'bg-info-soft/40')}>
                        {cell.slice(0, 3).map((x) => (
                          <button key={x.id} onClick={() => panel.open(x.id)} title={x.title}
                            style={{ borderInlineStartColor: PRIORITY_COLOR[x.priority] }}
                            className={cn('bidi block truncate rounded-md border-s-[3px] px-2 py-[3px] text-start text-xs leading-snug transition-opacity', x.late ? 'bg-accent-soft text-accent-ink' : 'bg-chip hover:bg-line',
                              focus === 'late' && !x.late && 'opacity-30', focus === 'late' && x.late && 'ring-2 ring-accent',
                              focus === 'today' && weekDays[i] !== today && 'opacity-30')}>
                            {x.title}
                          </button>
                        ))}
                        {cell.length > 3 && <span className="px-2 font-num text-[11px] text-muted">+{cell.length - 3}</span>}
                      </div>
                    ))}
                    <button onClick={() => setWeekOffset((w) => w + 1)} disabled={!later.get(p.profile_id)} title={t('daily.laterHint')}
                      className="flex items-center justify-center font-num text-[13px] text-info enabled:hover:underline disabled:text-subtle">{later.get(p.profile_id) || '·'}</button>
                    <span className="flex items-center justify-center font-num text-[13px]">{p.open || '·'}</span>
                    <span className={cn('flex items-center justify-center font-num text-[13px] font-semibold', p.late ? 'text-accent-ink' : 'text-subtle')}>{p.late || '·'}</span>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card id="daily-today" lit={focus === 'today'} title={t('daily.today')} count={dueToday.length} empty={t('daily.noneToday')}>
          {dueToday.map((x) => <Row key={x.id} onClick={() => panel.open(x.id)} who={doers(x)} what={x.title} />)}
        </Card>
        <Card title={t('daily.projects')} empty={t('daily.noProjects')} link={<Link to="/projects" className="text-[13px] text-info hover:underline">{t('daily.allProjects')}</Link>}>
          {s.projects.map((p) => <ProjectLine key={p.id} p={p} />)}
        </Card>
        {s.given_yesterday.length > 0 && (
          <Card title={t('daily.givenYesterday')} count={s.given_yesterday.length} empty="">
            {s.given_yesterday.map((x) => (
              <Row key={x.id} onClick={() => panel.open(x.id)} who={`${name(x.given_by)} ← ${doers(x)}`} what={x.title}
                note={x.due_at ? formatDue(x.due_at, locale) : undefined} />
            ))}
          </Card>
        )}
        {s.not_opened.length > 0 && (
          <Card title={t('daily.notOpened')} count={s.not_opened.length} empty="">
            {s.not_opened.map((x) => (
              <Row key={x.id} onClick={() => panel.open(x.id)} who={doers(x)} what={x.title} note={t('daily.givenBy', { name: name(x.given_by) })} />
            ))}
          </Card>
        )}
        {/* Done yesterday is good news, not work: it goes last. */}
        {s.finished_yesterday.length > 0 && (
          <Card title={t('daily.finishedYesterday')} count={s.finished_yesterday.length} empty="">
            {s.finished_yesterday.map((x) => <Row key={x.id} onClick={() => panel.open(x.id)} who={doers(x)} what={x.title} />)}
          </Card>
        )}
      </div>
    </div>
  )
}

type Focus = 'late' | 'today' | 'approve' | 'free' | null

function Big({ n, label, sub, tone, on, onClick }: { n: number; label: string; sub: string; tone?: 'red' | 'blue'; on?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={cn('press flex flex-col items-start gap-1.5 rounded-xl border px-[18px] py-4 text-start transition-colors hover:bg-raised',
        on ? 'border-fg shadow-[inset_0_0_0_1px_hsl(var(--fg))]' : 'border-border')}>
      <span className={cn('font-num text-[32px] font-semibold leading-none', tone === 'red' && 'text-accent-ink', tone === 'blue' && 'text-info')}>{n}</span>
      <span className="text-sm font-medium">{label}</span>
      {sub && <span className="max-w-full truncate text-xs text-muted">{sub}</span>}
    </button>
  )
}

/** One handed-in task: approve or send back right here, without opening it. */
function ApproveRow({ id, who, what, note, onOpen }: { id: string; who: string; what: string; note: string; onOpen: () => void }) {
  const { t } = useT()
  const review = useReview()
  const update = useUpdateTask()
  const [asking, setAsking] = useState(false)
  const [comment, setComment] = useState('')
  const busy = review.isPending
  return (
    <li className="flex flex-col gap-2 py-2.5">
      <div className="flex items-center gap-2">
        <button onClick={onOpen} className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-start hover:underline">
          <span className="bidi max-w-full truncate text-sm font-medium">{what}</span>
          <span className="text-xs text-muted">{who} · {note}</span>
        </button>
        {!asking && (
          <>
            <button disabled={busy} onClick={() => void undoable(t('task.approvedUndo'),
              () => review.mutateAsync({ taskId: id, decision: 'approved' }).then(() => {}),
              () => update.mutateAsync({ id, patch: { status: 'in_review' } }).then(() => {}))}
              className="press flex h-8 shrink-0 items-center gap-1 rounded-md bg-fg px-2.5 text-xs font-medium text-bg hover:bg-fg/85 disabled:opacity-50">
              <CheckCircle2 className="size-3.5" />{t('task.approve')}
            </button>
            <button disabled={busy} onClick={() => setAsking(true)}
              className="press flex h-8 shrink-0 items-center gap-1 rounded-md border border-line px-2.5 text-xs hover:bg-raised disabled:opacity-50">
              <Undo2 className="size-3.5 rtl:-scale-x-100" />{t('task.requestChanges')}
            </button>
          </>
        )}
      </div>
      {asking && (
        <div className="flex flex-col gap-2">
          <textarea autoFocus value={comment} onChange={(e) => setComment(e.target.value)} dir="auto" placeholder={t('task.changesComment')}
            className="bidi min-h-[60px] w-full rounded-md border border-line bg-surface px-3 py-2 text-sm" />
          <div className="flex gap-2">
            <button disabled={!comment.trim() || busy}
              onClick={() => void undoable(t('task.sentBackUndo'),
                () => review.mutateAsync({ taskId: id, decision: 'changes_requested', comment }).then(() => { setAsking(false); setComment('') }),
                () => update.mutateAsync({ id, patch: { status: 'in_review' } }).then(() => {}))}
              className="press h-8 rounded-md bg-fg px-3 text-xs font-medium text-bg disabled:opacity-50">{t('task.requestChanges')}</button>
            <button onClick={() => setAsking(false)} className="h-8 px-3 text-xs text-muted hover:text-fg">{t('common.cancel')}</button>
          </div>
        </div>
      )}
    </li>
  )
}

function Card({ id, lit, title, count, empty, alert, link, children }: { id?: string; lit?: boolean; title: string; count?: number; empty: string; alert?: boolean; link?: ReactNode; children: ReactNode }) {
  const items = (Array.isArray(children) ? children : [children]).filter(Boolean)
  return (
    <section id={id} className={cn('flex scroll-mt-4 flex-col rounded-xl border p-[18px] transition-colors', lit ? 'border-fg shadow-[inset_0_0_0_1px_hsl(var(--fg))]' : 'border-border')}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className={cn('text-base font-semibold', alert && 'text-accent-ink')}>{title} {count ? <span className="font-num font-medium text-muted">{count}</span> : null}</h2>
        {link}
      </div>
      {items.length ? <ul className="divide-y divide-border/70 border-t border-border/70">{children}</ul> : <p className="border-t border-border/70 pt-3 text-sm text-muted">{empty}</p>}
    </section>
  )
}

function Row({ who, what, note, alert, onClick }: { who: string; what: string; note?: string; alert?: boolean; onClick: () => void }) {
  return (
    <li>
      <button onClick={onClick} className="flex w-full flex-col items-start gap-0.5 py-2.5 text-start hover:bg-raised">
        <span className="bidi text-sm font-medium">{what}</span>
        <span className="text-xs text-muted">{who}{note && <> · <span className={cn(alert && 'font-medium text-accent-ink')}>{note}</span></>}</span>
      </button>
    </li>
  )
}

function ProjectLine({ p }: { p: OfficeSummary['projects'][number] }) {
  const { t } = useT()
  const pct = p.total ? (100 * p.done) / p.total : 0
  return (
    <li>
      <Link to={`/projects/${p.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-2.5 hover:bg-raised">
        <span className="bidi truncate text-[13px] font-medium">{p.name}</span>
        <span className={cn('text-xs', p.stalled || p.late ? 'text-accent-ink' : 'text-muted')}>
          {p.stalled ? t('summary.stalled') : p.late ? t('daily.lateN', { n: p.late }) : <span className="font-num" dir="ltr">{p.done}/{p.total}</span>}
        </span>
        <div className="col-span-2 h-1 overflow-hidden rounded-full bg-chip"><div className="h-full bg-fg" style={{ width: `${pct}%` }} /></div>
      </Link>
    </li>
  )
}

export type { SummaryTask }
