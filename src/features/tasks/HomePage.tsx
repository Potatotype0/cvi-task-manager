/**
 * The top of My tasks for a member: what to do now.
 *   one dark card "Start with this"  the most urgent task (late first, then today, then sent back)
 *   Waiting on you: tasks sent back for edits and chats that mention you
 * The grouped list below it is the rest of My tasks.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { Skeleton } from '@/components/ui/bits'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useProjects } from '@/features/projects/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { daysBetween, dueLabel, isPastDue, TIME_ZONE, todayISO, weekEndOf } from '@/lib/dates'
import { useNow } from '@/lib/useNow'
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

/** The chats that mention me, and opening one (which reads it). */
export function useMentions() {
  const me = useMe()
  const qc = useQueryClient()
  const panel = useTaskPanel()
  const { data: mentions = [] } = useMyMentions(me.id)
  const open = async (m: Mention) => {
    if (m.task_id) panel.open(m.task_id)
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', m.id)
    qc.invalidateQueries({ queryKey: ['mentions', me.id] })
  }
  return { mentions, open }
}

export function FocusPanel() {
  const { t, locale } = useT()
  const me = useMe()
  const panel = useTaskPanel()
  const { data: tasks, isLoading } = useTasks()
  const { data: projects = [] } = useProjects()
  const { byId } = usePeople()
  const { mentions, open: openMention } = useMentions()
  const today = todayISO()
  const now = useNow()
  const projectName = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])

  const g = useMemo(() => {
    // Mine and still in my hands (handed-in work waits on the reviewer, not on me).
    const mine = (tasks ?? []).filter((x) => assigneeIds(x).includes(me.id) && x.status !== 'done' && x.status !== 'in_review')
    const dueMs = (x: Task) => (x.due_at ? Date.parse(x.due_at) : x.due_date ? Date.parse(`${x.due_date}T16:00:00+03:00`) : Infinity)
    const byDue = (a: Task, b: Task) => dueMs(a) - dueMs(b)
    const late = mine.filter((x) => isPastDue(x, now)).sort(byDue)
    const todayList = mine.filter((x) => !isPastDue(x, now) && x.due_date === today).sort(byDue)
    const sentBack = mine.filter(changesRequested)
    const week = mine.filter((x) => x.due_date && x.due_date > today && x.due_date <= weekEndOf(today)).sort(byDue)
    const later = mine.filter((x) => !x.due_date || x.due_date > weekEndOf(today)).sort(byDue)
    return { mine, late, todayList, sentBack, week, later }
  }, [tasks, me.id, now, today])

  const focus = g.late[0] ?? g.todayList[0] ?? g.sentBack[0] ?? g.week[0]
  const clock = (iso: string) => new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE }).format(new Date(iso))
  const lateBy = (x: Task) => Math.max(0, daysBetween(x.due_date ?? today, today))
  const giver = (x: Task) => (x.given_by && x.given_by !== me.id ? byId.get(x.given_by)?.full_name : null)
  const proj = (x: Task) => (x.project_id ? projectName.get(x.project_id) : null)
  const Go = locale === 'ar' ? ArrowLeft : ArrowRight

  if (isLoading) return <Skeleton className="h-32 rounded-2xl" />
  // Nothing to point at: My tasks shows its own empty state.
  if (!focus && !mentions.length) return null
  return (
    <div className="flex flex-col gap-5">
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
          ) : null}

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
