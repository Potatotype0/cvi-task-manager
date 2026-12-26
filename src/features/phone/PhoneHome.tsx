/** Phone, "الآن" for an employee: the one task to start with, then what is due, by day. */
import { useMemo, useState } from 'react'
import { DoneArt, Skeleton } from '@/components/ui/bits'
import { useMe } from '@/features/auth/AuthProvider'
import { FreeButton } from '@/features/people/FreeButton'
import { usePeople } from '@/features/people/api'
import { useProjects } from '@/features/projects/api'
import { useTasks } from '@/features/tasks/api'
import { useMentions } from '@/features/tasks/HomePage'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { useAcknowledge } from '@/features/tasks/workApi'
import { useT } from '@/i18n'
import { daysBetween, formatDue, isPastDue, todayISO } from '@/lib/dates'
import { changesRequested, ownerIds, type Task } from '@/lib/types'
import { useNow } from '@/lib/useNow'
import { HandInSheet } from './handIn'
import { groupMine } from './logic'
import { Act, Head, Line, PAGE, SearchLink, Top, useWhen } from './parts'

export function PhoneHome() {
  const { t, locale } = useT()
  const me = useMe()
  const panel = useTaskPanel()
  const { data: tasks, isLoading } = useTasks()
  const { data: projects = [] } = useProjects()
  const { byId } = usePeople()
  const { mentions, open: openMention } = useMentions()
  const ack = useAcknowledge()
  const when = useWhen()
  const now = useNow()
  const [sending, setSending] = useState<string | null>(null)
  const names = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  const g = useMemo(() => groupMine(tasks ?? [], me.id, todayISO(), now), [tasks, me.id, now])

  const proj = (x: Task) => (x.project_id ? names.get(x.project_id) : null) ?? t('task.noProject')
  const sub = (x: Task) => (changesRequested(x) ? `${t('home.sentBack')}${t('phone.comma')}${proj(x)}` : proj(x))
  const line = (x: Task) => {
    const w = when(x)
    return (
      <Line key={x.id} title={x.title} sub={sub(x)} end={w.text} tone={w.tone} unread={x.id} onOpen={() => panel.open(x.id)}
        action={!x.acknowledged_at ? <Act kind="line" disabled={ack.isPending} onClick={() => ack.mutate(x.id)}>{t('phone.gotIt')}</Act> : undefined} />
    )
  }
  const group = (title: string, list: Task[], tone?: 'late' | 'wait') => {
    const rows = list.filter((x) => x.id !== g.focus?.id)
    return rows.length > 0 && <section><Head tone={tone}>{title}</Head><ul>{rows.map(line)}</ul></section>
  }
  const f = g.focus
  const fLate = !!f && isPastDue(f, now)

  return (
    <>
      <Top title={t('nav.myTasks')} right={<SearchLink />} />
      <div className={PAGE}>
        {isLoading ? <Skeleton className="h-44 rounded-[18px]" /> : f ? (
          <section className="mt-1.5 rounded-[18px] bg-fg p-[18px] text-bg">
            <button type="button" onClick={() => panel.open(f.id)} className="block w-full text-start">
              <span className={fLate ? 'text-sm font-semibold text-[#F2A892] dark:text-[#A3412A]' : 'text-sm font-semibold'}>
                {fLate ? t('home.lateDays', { count: Math.max(0, daysBetween(f.due_date ?? todayISO(), todayISO())) }) : f.due_at ? formatDue(f.due_at, locale) : t('home.startHere')}
              </span>
              <span className="mt-0.5 block text-[22px] font-bold leading-[1.55]"><bdi>{f.title}</bdi></span>
              <span className="mb-3.5 mt-0.5 block text-sm opacity-80"><bdi>{sub(f)}</bdi></span>
            </button>
            {!f.acknowledged_at
              ? <Act kind="light" className="w-full" disabled={ack.isPending} onClick={() => ack.mutate(f.id)}>{t('phone.gotIt')}</Act>
              : <Act kind="light" className="w-full" onClick={() => setSending(f.id)}>{t(f.approval_required ? 'phone.handIn' : 'task.markDone')}</Act>}
          </section>
        ) : (
          <div className="flex flex-col items-center py-12 text-center">
            <DoneArt />
            <p className="mt-4 text-lg font-bold">{t('myTasks.emptyTitle')}</p>
            <p className="mt-1 max-w-[280px] text-sm leading-6 text-muted">{t('home.nothing')}</p>
          </div>
        )}
        {mentions.length > 0 && (
          <section>
            <Head tone="wait">{t('home.waitingOnYou')}</Head>
            <ul>{mentions.map((m) => { const [who = '', title = ''] = (m.detail ?? '').split('|'); return <Line key={m.id} title={t('home.mentioned', { name: who })} sub={title} onOpen={() => void openMention(m)} /> })}</ul>
          </section>
        )}
        {group(t('home.late'), g.late, 'late')}
        {group(t('home.today'), g.today)}
        {group(t('home.restOfWeek'), g.week)}
        {group(t('home.later'), g.later)}
        {g.waiting.length > 0 && (
          <section>
            <Head tone="wait">{t('daily.toApprove')}</Head>
            <ul>{g.waiting.map((x) => <Line key={x.id} title={x.title} unread={x.id} onOpen={() => panel.open(x.id)}
              sub={t('phone.with', { name: ownerIds(x).map((id) => byId.get(id)?.full_name).filter(Boolean).join(t('phone.comma')) || '—' })} />)}</ul>
          </section>
        )}
        <div className="pt-7 [&>button]:h-12 [&>button]:w-full"><FreeButton /></div>
      </div>
      <HandInSheet task={(tasks ?? []).find((x) => x.id === sending) ?? null} onClose={() => setSending(null)} />
    </>
  )
}
