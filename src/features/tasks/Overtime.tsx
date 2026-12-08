/**
 * Overtime on a task: a doer taps "I worked overtime", picks today or yesterday and the hours,
 * and can add a short note. Everyone who sees the task sees the list; only the person who
 * logged a row can remove it (for 7 days, the database checks).
 */
import { Moon, X } from 'lucide-react'
import { useState } from 'react'
import { Avatar } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { addDays, todayISO } from '@/lib/dates'
import { assigneeIds, type Task } from '@/lib/types'
import { useLogOvertime, useOvertime, useRemoveOvertime } from './workApi'

const HOURS = [1, 2, 3, 4]
const chip = (on: boolean) => cn('press h-9 min-w-[44px] rounded-full px-3 font-num text-sm font-medium', on ? 'bg-fg text-bg' : 'bg-raised text-fg')

export function Overtime({ task }: { task: Task }) {
  const { t, locale } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const { data: rows = [] } = useOvertime(task.id)
  const log = useLogOvertime(task.id)
  const remove = useRemoveOvertime(task.id)
  const today = todayISO()
  const yesterday = addDays(today, -1)
  const [open, setOpen] = useState(false)
  const [day, setDay] = useState(today)
  const [hours, setHours] = useState<number | null>(null)
  const [note, setNote] = useState('')

  const isDoer = assigneeIds(task).includes(me.id)
  if (!isDoer && rows.length === 0) return null

  const total = rows.reduce((s, r) => s + r.hours, 0)
  const lang = locale === 'ar' ? 'ar-IQ-u-nu-latn' : 'en-GB'
  const dayName = (d: string) => d === today ? t('due.today') : d === yesterday ? t('overtime.yesterday')
    : new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))
  const hrs = (h: number) => t('overtime.hours', { n: h })

  const start = () => {
    const mine = rows.find((r) => r.user_id === me.id && r.day === today)
    setDay(today); setHours(mine?.hours ?? null); setNote(mine?.note ?? ''); setOpen(true)
  }
  const save = () => hours && log.mutate({ day, hours, note }, { onSuccess: () => setOpen(false) })

  return (
    <section>
      <div className="mb-1.5 flex items-center gap-2">
        <h3 className="flex-1 text-[13px] font-semibold text-muted">
          {t('overtime.title')}{total > 0 && <span className="font-num"> · {hrs(total)}</span>}
        </h3>
        {isDoer && !open && (
          <Button variant="ghost" onClick={start}><Moon className="size-4" /> {t('overtime.add')}</Button>
        )}
      </div>

      {open && (
        <div className="mb-2 flex flex-col gap-3 rounded-[10px] bg-raised p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="w-14 text-xs text-muted">{t('overtime.day')}</span>
            {[today, yesterday].map((d) => (
              <button key={d} type="button" aria-pressed={day === d} onClick={() => {
                setDay(d); const mine = rows.find((r) => r.user_id === me.id && r.day === d); setHours(mine?.hours ?? hours)
              }} className={chip(day === d)}>{dayName(d)}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="w-14 text-xs text-muted">{t('overtime.howLong')}</span>
            {HOURS.map((h) => (
              <button key={h} type="button" aria-pressed={hours === h} onClick={() => setHours(h)} className={chip(hours === h)}>{hrs(h)}</button>
            ))}
            <input type="number" inputMode="decimal" min={0.5} max={12} step={0.5} aria-label={t('overtime.other')}
              placeholder={t('overtime.other')} value={hours && !HOURS.includes(hours) ? hours : ''}
              onChange={(e) => { const v = parseFloat(e.target.value); setHours(Number.isFinite(v) ? Math.min(12, Math.max(0.5, Math.round(v * 2) / 2)) : null) }}
              className="h-9 w-20 rounded-full border border-line bg-surface px-3 text-center font-num text-sm" />
          </div>
          <input dir="auto" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={t('overtime.note')}
            className="bidi h-9 rounded-md border border-line bg-surface px-3 text-sm" />
          <div className="flex gap-2">
            <Button variant="primary" disabled={!hours || log.isPending} onClick={save}>{t('common.save')}</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <ul className="divide-y divide-border">
          {rows.map((r) => {
            const who = byId.get(r.user_id)
            const mine = r.user_id === me.id && r.day >= addDays(today, -7)
            return (
              <li key={r.id} className="flex items-center gap-2.5 py-2 text-sm">
                <Avatar person={who} size={24} />
                <span className="font-medium">{who?.full_name ?? '—'}</span>
                <span className="text-muted">{dayName(r.day)}</span>
                <span className="font-num font-semibold">{hrs(r.hours)}</span>
                <span className="bidi flex-1 truncate text-muted" dir="auto">{r.note}</span>
                {mine && (
                  <button type="button" aria-label={t('common.delete')} onClick={() => remove.mutate(r.id)}
                    className="grid size-7 place-items-center rounded-full text-muted hover:bg-raised hover:text-fg"><X className="size-3.5" /></button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
