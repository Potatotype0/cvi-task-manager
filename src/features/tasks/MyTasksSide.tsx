import { useMemo } from 'react'
import { Avatar } from '@/components/ui/bits'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { addDays, isPastDue, isWorkday, todayISO, weekStartOf } from '@/lib/dates'
import { useNow } from '@/lib/useNow'
import { assigneeIds, ownerIds, type Task } from '@/lib/types'

const card = 'card p-4'

export function WeekStrip({ tasks, selected, onSelect }: { tasks: Task[]; selected: string | null; onSelect: (d: string | null) => void }) {
  const { t, locale } = useT()
  const me = useMe()
  const today = todayISO()
  const now = useNow()
  const days = useMemo(() => {
    const start = weekStartOf(today)
    return Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter(isWorkday)
  }, [today])
  const counts = useMemo(() => {
    const m = new Map<string, { n: number; late: boolean }>()
    for (const x of tasks) {
      if (x.status === 'done' || !x.due_date || !assigneeIds(x).includes(me.id)) continue
      const d = x.due_date < today ? today : x.due_date
      const v = m.get(d) ?? { n: 0, late: false }
      m.set(d, { n: v.n + 1, late: v.late || isPastDue(x, now) })
    }
    return m
  }, [tasks, me.id, today, now])
  const fmt = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'short', timeZone: 'UTC' })

  return (
    <section className={card}>
      <div className="flex items-center justify-between px-1 pb-3">
        <b className="text-[15px] font-semibold">{t('side.week')}</b>
        {selected ? <button onClick={() => onSelect(null)} className="text-xs text-muted underline underline-offset-4">{t('side.showAll')}</button>
          : <span className="text-xs text-subtle">{t('side.weekRange')}</span>}
      </div>
      <div className="grid grid-cols-6 gap-1.5">
        {days.map((d) => {
          const c = counts.get(d)
          const on = selected === d
          const isToday = d === today
          return (
            <button key={d} aria-pressed={on} onClick={() => onSelect(on ? null : d)}
              className={cn('press flex flex-col items-center gap-1 rounded-lg pb-2 pt-2.5 transition-colors',
                on ? 'bg-fg text-bg' : isToday ? 'bg-sand' : 'bg-raised hover:bg-sand', d < today && !on && 'opacity-50')}>
              <span className="text-[11px] opacity-80">{fmt.format(new Date(`${d}T00:00:00Z`))}</span>
              <span className="font-num text-lg font-bold leading-none">{Number(d.slice(8))}</span>
              <span className="flex h-1.5 items-center gap-0.5">
                {Array.from({ length: Math.min(c?.n ?? 0, 4) }, (_, i) => (
                  <span key={i} className={cn('size-[5px] rounded-full', c?.late && i === 0 ? 'bg-accent' : on ? 'bg-bg' : 'bg-fg')} />
                ))}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

/** Work I handed out or must review that is stuck with someone. */
export function WaitingOnOthers({ tasks, onOpen, skipReview }: { tasks: Task[]; onOpen: (id: string) => void; skipReview?: boolean }) {
  const { t } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const today = todayISO()
  const now = useNow()
  const list = tasks.filter((x) => x.status !== 'done' && (
    (!skipReview && x.status === 'in_review' && ownerIds(x).includes(me.id) && !assigneeIds(x).includes(me.id))
    || (x.created_by === me.id && !assigneeIds(x).includes(me.id) && x.status !== 'in_review' && !!x.due_date && x.due_date <= addDays(today, 1))
  )).slice(0, 5)
  if (!list.length) return null
  return (
    <section className={card}>
      <div className="flex items-center justify-between px-1 pb-2">
        <b className="text-[15px] font-semibold">{t('side.waiting')}</b>
        <span className="rounded-full bg-sand px-2 font-num text-xs font-bold">{list.length}</span>
      </div>
      {list.map((x) => {
        const who = byId.get(assigneeIds(x)[0] ?? '')
        const review = x.status === 'in_review'
        const late = isPastDue(x, now)
        return (
          <button key={x.id} onClick={() => onOpen(x.id)} className="flex w-full items-center gap-3 border-t border-border/70 px-1 py-2.5 text-start">
            <Avatar person={who} size={32} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="bidi truncate text-[13px] font-medium">{x.title}</span>
              <span className={cn('text-xs', late && !review ? 'text-accent-ink' : 'text-muted')}>
                {review ? t('side.needsYourReview') : late ? t('side.lateWith', { name: who?.full_name ?? '—' }) : t('side.dueSoonWith', { name: who?.full_name ?? '—' })}
              </span>
            </span>
            <span className="shrink-0 rounded-md border border-line px-2.5 py-1 text-xs font-semibold">{review ? t('side.review') : t('common.open')}</span>
          </button>
        )
      })}
    </section>
  )
}

/** Project end dates with progress. */
