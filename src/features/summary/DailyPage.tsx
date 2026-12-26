/**
 * ملخص اليوم — the one summary page for every manager (the top manager sees the whole
 * office; a lower manager starts on their own team). Big numbers first, then who is
 * doing what, then the lists. Large text, names before details.
 */
import { Check, CheckCircle2, ChevronDown, MessageCircle, Plus, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Avatar, InfoTip, PRIORITY_COLOR, Skeleton } from '@/components/ui/bits'
import { undoable } from '@/components/UndoToast'
import { useReview, useUpdateTask } from '@/features/tasks/api'
import { PhoneDaily } from '@/features/phone/PhoneDaily'
import { openNewTask } from '@/features/tasks/newTaskBus'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useProfileLabels } from '@/features/people/teams'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { useTasks } from '@/features/tasks/api'
import { useLabels } from '@/features/tasks/workApi'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { usePhone } from '@/lib/viewport'
import { addDays, formatDue, isPastDue, todayISO, weekStartOf } from '@/lib/dates'
import { useNow } from '@/lib/useNow'
import { TaskUnread } from '@/features/comments/unread'
import { assigneeIds, type Priority } from '@/lib/types'
import { useSummary, type OfficeSummary, type SummaryTask } from './api'

const baghdadDay = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3600_000).toISOString().slice(0, 10)

export function DailyPage() {
  const { t, locale, pick } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const { data: labels = [] } = useLabels()
  const teams = labels.filter((l) => l.kind === 'team')
  // Team colour: first team olive, second plum (by the order teams are listed).
  const { data: links = [] } = useProfileLabels()
  const teamIndex = (labelId: string) => { const i = teams.findIndex((l) => l.id === labelId); return i >= 0 && i < 2 ? String(i) : undefined }
  const teamOf = (profileId: string) => {
    for (const x of links) if (x.profile_id === profileId) { const i = teamIndex(x.label_id); if (i) return i }
    return undefined
  }
  // Everyone opens on the whole office (owner's call 2026-12-09); Office / Site narrow it.
  const [team, setTeam] = useState<string | null>(null)
  // Clicking one of the four numbers lights its items and jumps to its list.
  const [focus, setFocus] = useState<Focus>(null)
  const jump = (f: Exclude<Focus, null>) => {
    setFocus((cur) => (cur === f ? null : f))
    document.getElementById(`daily-${f}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const { data: s, isLoading, refetch } = useSummary(team)
  const panel = useTaskPanel()
  const today = todayISO()
  const { data: allTasks = [] } = useTasks()
  const now = useNow()
  // The numbers come from the database: ask again when a deadline passes, so they turn late with the rest of the page.
  const pastDue = useMemo(() => allTasks.filter((x) => x.status !== 'done' && isPastDue(x, now)).length, [allTasks, now])
  const lastPastDue = useRef(pastDue)
  useEffect(() => {
    if (lastPastDue.current !== pastDue) { lastPastDue.current = pastDue; void refetch() }
  }, [pastDue, refetch])
  // One long timeline you scroll sideways: from this week's Saturday to the furthest deadline
  // (at least 6 weeks), working days only; a Friday deadline sits on Thursday, older late work on the first day.
  const weekStart = weekStartOf(today)
  const { days, grid } = useMemo(() => {
    const dueOf = (x: (typeof allTasks)[number]) => (x.due_at ? baghdadDay(x.due_at) : x.due_date)
    let last = addDays(weekStart, 6 * 7 - 1)
    for (const x of allTasks) { const d = dueOf(x); if (x.status !== 'done' && d && d > last) last = d }
    const cap = addDays(weekStart, 26 * 7)
    if (last > cap) last = cap
    const list: string[] = []
    for (let d = weekStart; d <= last; d = addDays(d, 1)) if (new Date(`${d}T00:00:00Z`).getUTCDay() !== 5) list.push(d)
    // kind: one mark on the deadline day, or a bar from the start day (start, mid, end = the deadline day).
    type Mark = { id: string; label: string; title: string; late: boolean; priority: Priority; kind: 'single' | 'start' | 'mid' | 'end' }
    const m = new Map<string, Mark[][]>()
    for (const x of allTasks) {
      if (x.status === 'done') continue
      const due = dueOf(x)
      if (!due) continue
      let d = due < weekStart ? weekStart : due > last ? last : due
      if (new Date(`${d}T00:00:00Z`).getUTCDay() === 5) d = addDays(d, -1)
      const col = list.indexOf(d)
      if (col < 0) continue
      // The first column of the bar: the start day (never before this week), or the deadline day when there is no start.
      const startDay = x.start_at ? baghdadDay(x.start_at) : null
      const first = startDay && startDay < d ? Math.max(0, list.findIndex((day) => day >= startDay)) : col
      for (const pid of assigneeIds(x)) {
        const row = m.get(pid) ?? list.map(() => [])
        for (let c = first; c <= col; c++) {
          const kind = first === col ? 'single' : c === first ? 'start' : c === col ? 'end' : 'mid'
          row[c].push({ id: x.id, label: x.subject?.trim() || x.title, title: x.title, late: isPastDue(x, now), priority: x.priority, kind })
        }
        m.set(pid, row)
      }
    }
    return { days: list, grid: m }
  }, [allTasks, weekStart, now])
  const scroller = useRef<HTMLDivElement>(null)
  const phone = usePhone()
  // Phone: the person whose week is open in the list.
  const [openPerson, setOpenPerson] = useState<string | null>(null)
  // Open on today: scroll so today's column sits just after the names.
  useEffect(() => {
    const el = scroller.current?.querySelector<HTMLElement>('[data-today]')
    const box = scroller.current
    if (!el || !box) return
    const e = el.getBoundingClientRect(), r = box.getBoundingClientRect()
    // 362 px = the fixed name + open + late columns.
    box.scrollLeft += document.dir === 'rtl' ? e.right - (r.right - 362) : e.left - (r.left + 362)
  }, [days.length, isLoading, phone]) // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading || !s) return <div className="mx-auto max-w-3xl space-y-4 p-6"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>

  const name = (id: string | null | undefined) => byId.get(id ?? '')?.full_name ?? '—'
  const inReview = new Set(s.to_review.map((x) => x.id))
  const doers = (x: { doers?: string[]; assignee_id?: string | null }) =>
    (x.doers?.length ? x.doers : x.assignee_id ? [x.assignee_id] : []).map(name).join('، ') || '—'
  const dueToday = s.due_soon.filter((x) => x.due_at && baghdadDay(x.due_at) === today)
  const asked = s.free.map((f) => name(f.profile_id))
  const date = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Baghdad' }).format(new Date())
  const people = [...s.workload].sort((a, b) => Number(b.asked) - Number(a.asked) || b.late - a.late || b.open - a.open)
  const dayFmt = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', timeZone: 'UTC' })
  const dayNum = (iso: string) => String(Number(iso.slice(8, 10)))

  // Phone: the names, how many tasks are open and late, and a tap shows the person's coming days.
  const teamList = (
    <ul className="overflow-hidden rounded-xl border border-border">
      {people.map((p) => {
        const idle = p.asked || p.open === 0
        const isOpen = openPerson === p.profile_id
        const row = grid.get(p.profile_id)
        // Each task once, on its deadline day.
        const work = row ? days.flatMap((d, i) => row[i].filter((x) => x.kind === 'single' || x.kind === 'end').map((x) => ({ ...x, day: d }))) : []
        return (
          <li key={p.profile_id} data-team={teamOf(p.profile_id)} className={cn('team-edge border-b border-border/70 last:border-0', idle && 'bg-info-soft', focus === 'free' && !idle && 'opacity-35')}>
            <div className="flex items-center gap-2 pe-2">
              <button type="button" onClick={() => setOpenPerson(isOpen ? null : p.profile_id)} aria-expanded={isOpen} disabled={!work.length}
                className="flex min-h-14 min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-start">
                <Avatar person={byId.get(p.profile_id)} size={32} />
                <span className="flex min-w-0 flex-1 flex-col leading-snug">
                  <span className="truncate text-sm font-medium">{name(p.profile_id)}</span>
                  <span className="text-xs text-muted">
                    {p.asked ? <span className="text-info">{t('daily.asked')}</span> : p.open === 0 ? <span className="text-info">{t('daily.noTasks')}</span>
                      : <>{t('daily.open')} <b className="font-num font-semibold text-fg">{p.open}</b></>}
                    {p.late > 0 && <span className="font-medium text-accent-ink"> · {t('daily.late')} <b className="font-num">{p.late}</b></span>}
                  </span>
                </span>
                {work.length > 0 && <ChevronDown className={cn('size-4 shrink-0 text-muted transition-transform', isOpen && 'rotate-180')} />}
              </button>
              {idle && p.profile_id !== me.id && (
                <button type="button" onClick={() => openNewTask({ assignees: [p.profile_id] })}
                  className="press flex h-10 shrink-0 items-center gap-1 rounded-md bg-fg px-3 text-xs font-medium text-bg"><Plus className="size-4" />{t('daily.giveTask')}</button>
              )}
            </div>
            {isOpen && (
              <ul className="flex flex-col gap-1 px-3 pb-3">
                {work.map((x) => (
                  <li key={x.id}>
                    <button type="button" onClick={() => panel.open(x.id)} style={{ borderInlineStartColor: PRIORITY_COLOR[x.priority] }}
                      className={cn('flex min-h-10 w-full items-center gap-2 rounded-md border-s-[3px] px-2.5 py-1.5 text-start text-[13px]', x.late ? 'bg-accent-soft text-accent-ink' : 'bg-chip')}>
                      <span className="bidi min-w-0 flex-1 truncate">{x.title}</span>
                      <TaskUnread taskId={x.id} className="h-4 min-w-4 px-1 text-[10px]" />
                      <span className="shrink-0 text-xs opacity-80">{x.day === today ? t('daily.todayShort') : dayFmt.format(new Date(`${x.day}T00:00:00Z`))} <span className="font-num">{dayNum(x.day)}/{Number(x.day.slice(5, 7))}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        )
      })}
    </ul>
  )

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

  if (phone) {
    return (
      <PhoneDaily s={s} dueToday={dueToday} name={name} doers={doers} inReview={inReview} onShare={share} team={team} onTeam={setTeam}
        teams={teams.map((l) => ({ id: l.id, label: pick(l) }))} people={people.length > 0 && teamList} />
    )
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
                <button key={o.id ?? 'all'} onClick={() => setTeam(o.id)} data-team={o.id ? teamIndex(o.id) : undefined}
                  className={cn('team-chip h-10 md:h-[30px] rounded-[7px] px-3.5 text-[13px]', team === o.id && 'bg-surface font-medium shadow-[0_1px_2px_rgba(0,0,0,.08)]')}>{o.label}</button>
              ))}
            </div>
          )}
          <Link to="/weekly" className="flex h-9 items-center rounded-md border border-line px-3.5 text-sm hover:bg-raised">{t('nav.weekly')}</Link>
          <button onClick={share} className="flex h-9 items-center gap-2 rounded-md border border-line px-3.5 text-sm hover:bg-raised"><MessageCircle className="size-4" />{t('daily.share')}</button>
        </div>
      </header>

      <section aria-label={t('daily.title')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Big n={s.late.length} label={t('daily.late')} tile="late" on={focus === 'late'} onClick={() => jump('late')} sub={s.late.length ? t('daily.atPeople', { count: new Set(s.late.flatMap((x) => x.doers?.length ? x.doers : x.assignee_id ? [x.assignee_id] : [])).size }) : ''} tone={s.late.length ? 'red' : undefined} />
        <Big n={dueToday.length} label={t('daily.today')} tile="today" on={focus === 'today'} onClick={() => jump('today')} sub="" />
        <Big n={s.to_review.length} label={t('daily.toApprove')} tile="review" on={focus === 'approve'} onClick={() => jump('approve')} sub="" tone={s.to_review.length ? 'blue' : undefined} />
        <Big n={asked.length} label={t('daily.free')} tile="free" on={focus === 'free'} onClick={() => jump('free')} sub={asked.join('، ')} tone={asked.length ? 'blue' : undefined} />
      </section>

      {/* The two lists a manager acts on first, right under the numbers. */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card id="daily-late" lit={focus === 'late'} title={t('daily.late')} count={s.late.length} empty={t('daily.noneLate')} alert={s.late.length > 0}>
          {/* Past the deadline: work not finished first (red), work already handed in and waiting for approval after (blue). */}
          {[...s.late].sort((a, b) => Number(inReview.has(a.id)) - Number(inReview.has(b.id))).map((x) => (
            <Row key={x.id} onClick={() => panel.open(x.id)} who={doers(x)} what={x.title} handedIn={inReview.has(x.id)} handedNote={t('daily.handedIn')}
              note={t('daily.daysLate', { count: x.days_late ?? 0 })} alert />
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
          <h2 className="text-lg font-semibold">{t('daily.weekTitle')}</h2>
          <InfoTip text={t('daily.weekHint')} />
        </div>
        {people.length === 0 ? <p className="text-muted">{t('daily.noPeople')}</p> : (
          <div ref={scroller} className="scrollbar-thin overflow-x-auto rounded-xl border border-border">
            <div className="grid w-max" style={{ gridTemplateColumns: `250px 56px 56px repeat(${days.length}, 132px)` }}>
              <span className="sticky start-0 z-20 border-b border-border bg-raised px-3.5 py-2.5 text-xs text-muted">{t('daily.person')}</span>
              <span className="sticky start-[250px] z-20 border-b border-border bg-raised px-1 py-2.5 text-center text-xs text-muted">{t('daily.open')}</span>
              <span className="sticky start-[306px] z-20 border-b border-e border-border bg-raised px-1 py-2.5 text-center text-xs text-muted">{t('daily.late')}</span>
              {days.map((d) => {
                const sat = new Date(`${d}T00:00:00Z`).getUTCDay() === 6
                return (
                  <span key={d} data-today={d === today ? '' : undefined}
                    className={cn('border-b border-border bg-raised px-2 py-2.5 text-xs text-muted', sat && 'border-s border-s-line', d === today && 'bg-info-soft font-semibold text-info')}>
                    {dayFmt.format(new Date(`${d}T00:00:00Z`))}{d === today ? ` · ${t('daily.todayShort')}` : ''} <span className="font-num">{dayNum(d)}/{Number(d.slice(5, 7))}</span>
                  </span>
                )
              })}
              {people.map((p) => {
                const row = grid.get(p.profile_id) ?? days.map(() => [])
                const idle = p.asked || p.open === 0
                const person = byId.get(p.profile_id)
                const rowBg = idle ? 'bg-[hsl(var(--info-soft))]' : 'bg-surface'
                return (
                  <div key={p.profile_id} className={cn('contents', focus === 'free' && !idle && '[&>*]:opacity-35')}>
                    <div data-team={teamOf(p.profile_id)} className={cn('team-edge sticky start-0 z-10 flex min-h-[48px] min-w-0 items-center gap-2.5 border-b border-border/70 px-3.5 py-1.5', rowBg)}>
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
                    <span className={cn('sticky start-[250px] z-10 flex items-center justify-center border-b border-border/70 font-num text-[13px]', rowBg)}>{p.open || '·'}</span>
                    <span className={cn('sticky start-[306px] z-10 flex items-center justify-center border-b border-e border-border/70 font-num text-[13px] font-semibold', rowBg, p.late ? 'text-accent-ink' : 'text-subtle')}>{p.late || '·'}</span>
                    {row.map((cell, i) => (
                      <div key={days[i]} className={cn('flex min-w-0 flex-col gap-1 border-b border-border/70 p-1.5', idle && 'bg-info-soft/60',
                        new Date(`${days[i]}T00:00:00Z`).getUTCDay() === 6 && 'border-s border-s-line', days[i] === today && !idle && 'bg-info-soft/40')}>
                        {cell.slice(0, 3).map((x) => (
                          <button key={x.id} onClick={() => panel.open(x.id)} title={x.title}
                            style={{ borderInlineStartColor: PRIORITY_COLOR[x.priority] }}
                            className={cn('bidi block truncate rounded-md border-s-[3px] px-2 py-[3px] text-start text-xs leading-snug transition-opacity', x.late ? 'bg-accent-soft text-accent-ink' : 'bg-chip hover:bg-line',
                              // A bar: the middle days are joined strips with no label; the deadline day closes it.
                              x.kind === 'start' && '-me-1.5 rounded-e-none', x.kind === 'mid' && '-mx-1.5 h-[22px] rounded-none border-s-0 opacity-70',
                              x.kind === 'end' && '-ms-1.5 rounded-s-none border-s-0 font-semibold',
                              focus === 'late' && !x.late && 'opacity-30', focus === 'late' && x.late && 'ring-2 ring-accent',
                              focus === 'today' && days[i] !== today && 'opacity-30')}>
                            {x.kind === 'mid' ? '' : x.label}
                            {x.kind !== 'mid' && x.kind !== 'start' && <TaskUnread taskId={x.id} className="ms-1.5 h-4 min-w-4 px-1 text-[10px]" />}
                          </button>
                        ))}
                        {cell.length > 3 && <span className="px-2 font-num text-[11px] text-muted">+{cell.length - 3}</span>}
                      </div>
                    ))}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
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

function Big({ n, label, sub, tone, tile, on, onClick }: { n: number; label: string; sub: string; tone?: 'red' | 'blue'; tile: 'late' | 'today' | 'review' | 'free'; on?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} data-tile={tile}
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
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={onOpen} className="flex min-w-0 basis-full flex-col items-start gap-0.5 text-start hover:underline sm:flex-1 sm:basis-0">
          <span className="bidi max-w-full truncate text-sm font-medium">{what}</span>
          <span className="text-xs text-muted">{who} · {note}</span>
        </button>
        {!asking && (
          <>
            <button disabled={busy} onClick={() => void undoable(t('task.approvedUndo'),
              () => review.mutateAsync({ taskId: id, decision: 'approved' }).then(() => {}),
              () => update.mutateAsync({ id, patch: { status: 'in_review' } }).then(() => {}))}
              className="press flex h-10 flex-1 items-center justify-center gap-1 rounded-md bg-fg px-2.5 sm:h-8 sm:flex-none text-xs font-medium text-bg hover:bg-fg/85 disabled:opacity-50">
              <CheckCircle2 className="size-3.5" />{t('task.approve')}
            </button>
            <button disabled={busy} onClick={() => setAsking(true)}
              className="press flex h-10 flex-1 items-center justify-center gap-1 rounded-md border sm:h-8 sm:flex-none border-line px-2.5 text-xs hover:bg-raised disabled:opacity-50">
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
              className="press h-10 rounded-md bg-fg px-3 sm:h-8 text-xs font-medium text-bg disabled:opacity-50">{t('task.requestChanges')}</button>
            <button onClick={() => setAsking(false)} className="h-10 px-3 text-xs text-muted hover:text-fg sm:h-8">{t('common.cancel')}</button>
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

function Row({ who, what, note, alert, handedIn, handedNote, onClick }: { who: string; what: string; note?: string; alert?: boolean; handedIn?: boolean; handedNote?: string; onClick: () => void }) {
  return (
    <li>
      <button onClick={onClick} className={cn('flex w-full flex-col items-start gap-0.5 py-2.5 text-start hover:bg-raised', handedIn && 'border-s-[3px] border-info ps-2.5')}>
        <span className="bidi text-sm font-medium">{what}</span>
        <span className="text-xs text-muted">{who}{note && <> · <span className={cn(alert && !handedIn && 'font-medium text-accent-ink', handedIn && 'text-muted line-through decoration-muted/50')}>{note}</span></>}</span>
        {handedIn && <span className="mt-0.5 inline-flex items-center gap-1 rounded-md bg-info-soft px-2 py-0.5 text-[11px] font-medium text-info"><Check className="size-3" />{handedNote}</span>}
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
