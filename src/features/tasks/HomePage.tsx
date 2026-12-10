/**
 * An employee's first screen in the morning: what to do now, and nothing else.
 *   one dark card "Start with this"  the most urgent task (late first, then today)
 *   Late · Today · Waiting on you (sent back for edits, mentioned in a chat) · Rest of the week
 * The full list stays on My tasks (/my).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DoneArt, Skeleton } from '@/components/ui/bits'
import { useMe } from '@/features/auth/AuthProvider'
import { FreeButton } from '@/features/people/FreeButton'
import { usePeople } from '@/features/people/api'
import { useProjects } from '@/features/projects/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { daysBetween, dueLabel, TIME_ZONE, todayISO, weekEndOf } from '@/lib/dates'
import { supabase } from '@/lib/supabase'
import { assigneeIds, changesRequested, type Task } from '@/lib/types'
import { useTasks } from './api'
import { useTaskPanel } from './TaskPanel'

interface Mention { id: string; task_id: string | null; detail: string | null; created_at: string }

/** Chats I was mentioned in that I have not opened yet (last week). */
function useMyMentions(meId: string) {
  return useQuery({
    queryKey: ['mentions', meId], staleTime: 30_000,
    queryFn: async () => {
      const since = new Date(Date.now() - 7 * 864e5).toISOString()
      const { data, error } = await supabase.from('notifications').select('id, task_id, detail, created_at')
        .eq('user_id', meId).eq('kind', 'mentioned').is('read_at', null).gte('created_at', since)
        .order('created_at', { ascending: false }).limit(10)
      if (error) throw error
      return (data ?? []) as Mention[]
    },
  })
}

export function HomePage() {
  const { t, locale } = useT()
  const me = useMe()
  const qc = useQueryClient()
  const panel = useTaskPanel()
  const { data: tasks, isLoading } = useTasks()
  const { data: projects = [] } = useProjects()
  const { byId } = usePeople()
  const { data: mentions = [] } = useMyMentions(me.id)
  const today = todayISO()
  const now = Date.now()
  const projectName = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])

  const g = useMemo(() => {
    // Mine and still in my hands (handed-in work waits on the reviewer, not on me).
    const mine = (tasks ?? []).filter((x) => assigneeIds(x).includes(me.id) && x.status !== 'done' && x.status !== 'in_review')
    const dueMs = (x: Task) => (x.due_at ? Date.parse(x.due_at) : x.due_date ? Date.parse(`${x.due_date}T16:00:00+03:00`) : Infinity)
    const byDue = (a: Task, b: Task) => dueMs(a) - dueMs(b)
    const late = mine.filter((x) => dueMs(x) < now).sort(byDue)
    const todayList = mine.filter((x) => dueMs(x) >= now && x.due_date === today).sort(byDue)
    const sentBack = mine.filter(changesRequested)
    const week = mine.filter((x) => x.due_date && x.due_date > today && x.due_date <= weekEndOf(today)).sort(byDue)
    const later = mine.filter((x) => !x.due_date || x.due_date > weekEndOf(today)).sort(byDue)
    return { mine, late, todayList, sentBack, week, later }
  }, [tasks, me.id, now, today])

  const focus = g.late[0] ?? g.todayList[0] ?? g.sentBack[0] ?? g.week[0]
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: TIME_ZONE }).format(new Date()))
  const firstName = me.full_name.split(/\s+/)[0]
  const dateLine = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TIME_ZONE }).format(new Date())
  const clock = (iso: string) => new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE }).format(new Date(iso))
  const lateBy = (x: Task) => Math.max(1, daysBetween(x.due_date ?? today, today))
  const giver = (x: Task) => (x.given_by && x.given_by !== me.id ? byId.get(x.given_by)?.full_name : null)
  const proj = (x: Task) => (x.project_id ? projectName.get(x.project_id) : null)
  const Go = locale === 'ar' ? ArrowLeft : ArrowRight

  const openMention = async (m: Mention) => {
    if (m.task_id) panel.open(m.task_id)
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', m.id)
    qc.invalidateQueries({ queryKey: ['mentions', me.id] })
  }

  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-5 px-4 pb-14 pt-6 sm:px-6">
      <header className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[13px] text-muted">{dateLine}</p>
          <h1 className="mt-1 text-[28px] font-semibold leading-tight">{t(hour < 12 ? 'myTasks.morning' : 'myTasks.evening', { name: firstName })}</h1>
        </div>
        <Link to="/my" className="flex shrink-0 items-center gap-1 text-[13px] text-muted hover:text-fg">{t('nav.myTasks')} <Go className="size-3.5" /></Link>
      </header>

      {isLoading ? <><Skeleton className="h-32 rounded-2xl" /><Skeleton className="h-40 rounded-xl" /></> : (
        <>
          {focus ? (
            <button type="button" onClick={() => panel.open(focus.id)}
              className="press flex flex-col gap-1 rounded-2xl bg-fg px-5 py-4 text-start text-bg shadow-sm">
              <span className="text-xs opacity-60">{t('home.startHere')}</span>
              <span className="bidi text-lg font-semibold leading-snug">{focus.title}</span>
              <span className="flex flex-wrap items-center gap-x-2 text-[12.5px] opacity-80">
                {proj(focus) && <span className="bidi">{proj(focus)}</span>}
                {g.late[0] === focus
                  ? <span className="font-medium text-[#ff9b91]">{t('home.lateDays', { count: lateBy(focus) })}</span>
                  : focus.due_at && focus.due_date === today ? <span>{t('home.before', { time: clock(focus.due_at) })}</span>
                  : focus.due_date ? <span>{dueLabel(focus.due_date, locale, today)}</span> : null}
              </span>
              <span className="mt-2 inline-flex w-fit items-center gap-1.5 rounded-lg bg-bg px-3 py-1.5 text-[13px] font-medium text-fg">{t('home.openTask')} <Go className="size-3.5" /></span>
            </button>
          ) : (
            <section className="card flex flex-col items-center px-6 py-10 text-center">
              <DoneArt />
              <p className="mt-3 max-w-sm text-sm leading-6 text-muted">{g.mine.length ? t('home.allClear') : t('home.nothing')}</p>
              {!g.mine.length && <div className="mt-3"><FreeButton /></div>}
            </section>
          )}

          {g.late.length > 0 && (
            <Group title={t('home.late')} count={g.late.length} tone="red">
              {g.late.map((x) => (
                <Item key={x.id} bar="red" onClick={() => panel.open(x.id)} title={x.title}
                  sub={[proj(x), t('home.lateDays', { count: lateBy(x) }), giver(x) && t('home.from', { name: giver(x) })]} />
              ))}
            </Group>
          )}

          {g.todayList.length > 0 && (
            <Group title={t('home.today')} count={g.todayList.length}>
              {g.todayList.map((x) => (
                <Item key={x.id} bar="ink" onClick={() => panel.open(x.id)} title={x.title}
                  sub={[proj(x), x.due_at && t('home.before', { time: clock(x.due_at) })]} />
              ))}
            </Group>
          )}

          {(g.sentBack.length > 0 || mentions.length > 0) && (
            <Group title={t('home.waitingOnYou')} count={g.sentBack.length + mentions.length} tone="blue">
              {g.sentBack.map((x) => (
                <Item key={x.id} bar="blue" onClick={() => panel.open(x.id)} title={`${t('home.sentBack')}: ${x.title}`} sub={[proj(x), giver(x) && t('home.from', { name: giver(x) })]} />
              ))}
              {mentions.map((m) => {
                const [who = '', title = ''] = (m.detail ?? '').split('|')
                return <Item key={m.id} bar="blue" onClick={() => openMention(m)} title={t('home.mentioned', { name: who })} sub={[title]} />
              })}
            </Group>
          )}

          {g.week.length > 0 && (
            <Group title={t('home.restOfWeek')} count={g.week.length}>
              {g.week.map((x) => (
                <Item key={x.id} onClick={() => panel.open(x.id)} title={x.title} sub={[proj(x), x.due_date && dueLabel(x.due_date, locale, today)]} />
              ))}
            </Group>
          )}

          {/* Later: the next few, so a quiet week still shows what is coming. */}
          {g.later.length > 0 && (
            <Group title={t('home.later')} count={g.later.length}>
              {g.later.slice(0, 3).map((x) => (
                <Item key={x.id} onClick={() => panel.open(x.id)} title={x.title} sub={[proj(x), x.due_date && dueLabel(x.due_date, locale, today)]} />
              ))}
              {g.later.length > 3 && <Link to="/my" className="px-1 text-[13px] text-muted hover:text-fg">{t('weekly.showAll', { count: g.later.length })} · {t('nav.myTasks')}</Link>}
            </Group>
          )}
        </>
      )}
    </div>
  )
}

function Group({ title, count, tone, children }: { title: string; count: number; tone?: 'red' | 'blue'; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <span className={cn(tone === 'red' && 'text-accent-ink', tone === 'blue' && 'text-info')}>{title}</span>
        <span className="font-num text-xs font-normal text-muted">{count}</span>
      </h2>
      <div className="flex flex-col gap-1.5">{children}</div>
    </section>
  )
}

function Item({ title, sub, bar, onClick }: { title: string; sub: (string | null | undefined | false)[]; bar?: 'red' | 'blue' | 'ink'; onClick: () => void }) {
  const line = sub.filter(Boolean).join(' · ')
  return (
    <button type="button" onClick={onClick}
      className="flex items-stretch gap-3 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-start hover:bg-raised">
      <span className={cn('w-[3px] shrink-0 rounded-full', bar === 'red' ? 'bg-accent' : bar === 'blue' ? 'bg-info' : bar === 'ink' ? 'bg-fg' : 'bg-line')} />
      <span className="min-w-0 flex-1">
        <span className="bidi block truncate text-sm font-medium">{title}</span>
        {line && <span className="bidi block truncate text-xs text-muted">{line}</span>}
      </span>
    </button>
  )
}
