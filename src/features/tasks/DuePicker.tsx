/**
 * Deadline picker built for phones: one-tap choices, a "+/- work days" counter,
 * a strip of work days (Friday never shown or counted) and three common times.
 * The value is a due_at instant (or null), like the old date + time inputs.
 */
import { CalendarDays, ChevronDown, Minus, Plus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import {
  DEFAULT_DUE_TIME, addWorkdays, formatDue, nextWorkday, quickDueDays, toDueAt, todayISO, workdayStrip, workdaysBetween,
} from '@/lib/dates'

const TIMES = ['10:00', '12:00', DEFAULT_DUE_TIME] as const
const chip = 'press h-9 shrink-0 rounded-full px-3.5 text-[13px] disabled:opacity-60'
const on = 'bg-fg text-bg'
const off = 'bg-raised text-fg'

function baghdadParts(iso: string) {
  const d = new Date(new Date(iso).getTime() + 3 * 3600_000).toISOString()
  return { date: d.slice(0, 10), time: d.slice(11, 16) }
}

export function DuePicker({ value, onChange, disabled, compact }: {
  value: string | null; onChange: (dueAt: string | null) => void; disabled?: boolean
  /** Task panel: show the deadline as one line that opens the picker. */
  compact?: boolean
}) {
  const { t, locale } = useT()
  const [open, setOpen] = useState(!compact)
  const today = todayISO()
  const parts = value ? baghdadParts(value) : null
  const date = parts?.date ?? null
  const time = parts?.time ?? DEFAULT_DUE_TIME
  const set = (d: string | null, tm: string = time) => onChange(d ? toDueAt(d, tm) : null)
  const quick = quickDueDays(today)
  const strip = workdayStrip(today, 14)
  const n = date ? Math.max(0, workdaysBetween(nextWorkday(today), date)) : null
  const nativeRef = useRef<HTMLInputElement>(null)
  const weekday = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-IQ' : 'en-GB', { weekday: 'short', timeZone: 'UTC' })
  const month = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-IQ-u-nu-latn' : 'en-GB', { month: 'short', timeZone: 'UTC' })
  const timeLabel = (tm: string) => t(`due.time_${tm.slice(0, 2)}`)

  const summary = (
    <span className={cn('font-num text-sm', !value && 'text-muted')}>{value ? formatDue(value, locale) : t('due.none')}</span>
  )
  if (compact && !open) {
    return (
      <button type="button" disabled={disabled} onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 hover:bg-raised disabled:pointer-events-none">
        {summary}{!disabled && <ChevronDown className="size-3.5 text-muted" />}
      </button>
    )
  }

  const quickChoices = [
    ['today', quick.today], ['tomorrow', quick.tomorrow], ['in2', quick.in2], ['nextWeek', quick.nextWeek],
  ] as const

  return (
    <div className={cn('flex w-full flex-col gap-2.5', disabled && 'pointer-events-none opacity-70')}>
      {/* One tap */}
      <div className="flex flex-wrap gap-1.5">
        {quickChoices.map(([k, d]) => (
          <button key={k} type="button" disabled={disabled} onClick={() => set(d)} className={cn(chip, date === d ? on : off)}>{t(`due.${k}`)}</button>
        ))}
        <button type="button" disabled={disabled} onClick={() => nativeRef.current?.showPicker?.() ?? nativeRef.current?.click()}
          className={cn(chip, off, 'inline-flex items-center gap-1.5')}>
          <CalendarDays className="size-4" />{t('due.other')}
        </button>
        <input ref={nativeRef} type="date" tabIndex={-1} aria-hidden className="sr-only" value={date ?? ''}
          onChange={(e) => set(e.target.value || null)} />
      </div>

      {/* Work days from now: Friday is never counted */}
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted">{t('due.after')}</span>
        <button type="button" aria-label="-" disabled={disabled || !n} onClick={() => set(addWorkdays(nextWorkday(today), Math.max(0, (n ?? 0) - 1)))}
          className="press grid size-9 place-items-center rounded-full bg-raised disabled:opacity-40"><Minus className="size-4" /></button>
        <input type="number" inputMode="numeric" min={0} max={120} aria-label={t('due.workdays')}
          value={n ?? ''} placeholder="0"
          onChange={(e) => { const v = parseInt(e.target.value, 10); set(Number.isFinite(v) ? addWorkdays(nextWorkday(today), Math.min(120, Math.max(0, v))) : null) }}
          className="h-9 w-14 rounded-md border border-line bg-surface text-center font-num text-sm" />
        <button type="button" aria-label="+" disabled={disabled} onClick={() => set(addWorkdays(nextWorkday(today), (n ?? 0) + 1))}
          className="press grid size-9 place-items-center rounded-full bg-raised"><Plus className="size-4" /></button>
        <span className="text-muted">{t('due.workdays')}</span>
      </div>

      {/* Work days strip (two weeks, no Fridays) */}
      <div className="scrollbar-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {strip.map((d) => {
          const day = new Date(`${d}T00:00:00Z`)
          const picked = date === d
          return (
            <button key={d} type="button" disabled={disabled} onClick={() => set(d)} aria-pressed={picked}
              className={cn('press flex w-[52px] shrink-0 flex-col items-center rounded-xl py-1.5', picked ? on : off)}>
              <span className={cn('text-[11px]', !picked && 'text-muted')}>{weekday.format(day)}</span>
              <span className="font-num text-base font-semibold leading-6">{day.getUTCDate()}</span>
              <span className={cn('text-[10px]', !picked && 'text-muted')}>{month.format(day)}</span>
            </button>
          )
        })}
      </div>

      {/* Time */}
      <div className="flex flex-wrap items-center gap-1.5">
        {TIMES.map((tm) => (
          <button key={tm} type="button" disabled={disabled || !date} onClick={() => set(date, tm)}
            className={cn(chip, date && time === tm ? on : off)}>{timeLabel(tm)}</button>
        ))}
        <input type="time" value={TIMES.includes(time as (typeof TIMES)[number]) ? '' : time} disabled={disabled || !date}
          aria-label={t('task.deadlineTime')} onChange={(e) => e.target.value && set(date, e.target.value)}
          className="h-9 w-[112px] rounded-full border border-line bg-surface px-3 font-num text-sm disabled:opacity-50" />
      </div>

      <div className="flex items-center gap-2">
        <span className="flex-1">{value && <>→ {summary}</>}</span>
        {value && !disabled && (
          <button type="button" onClick={() => set(null)} className="inline-flex items-center gap-1 text-xs text-muted hover:text-fg">
            <X className="size-3.5" />{t('due.clear')}
          </button>
        )}
        {compact && <button type="button" onClick={() => setOpen(false)} className="text-xs text-muted hover:text-fg">{t('due.close')}</button>}
      </div>
    </div>
  )
}
