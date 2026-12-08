/**
 * Deadline picker built for phones, in three short rows:
 *   1. "in [-] N [+] work days" and a calendar button (Friday is never counted)
 *   2. a strip of the next work days to tap
 *   3. a strip of hours (8 am … 6 pm) and a "half past" switch
 * The value is a due_at instant (or null), like the old date + time inputs.
 */
import { CalendarDays, ChevronDown, Minus, Plus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { DEFAULT_DUE_TIME, addWorkdays, formatDue, nextWorkday, toDueAt, todayISO, workdayStrip, workdaysBetween } from '@/lib/dates'

const HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]
const on = 'bg-fg text-bg'
const off = 'bg-raised text-fg'

function baghdadParts(iso: string) {
  const d = new Date(new Date(iso).getTime() + 3 * 3600_000).toISOString()
  return { date: d.slice(0, 10), time: d.slice(11, 16) }
}

export function DuePicker({ value, onChange, disabled, compact }: {
  value: string | null; onChange: (dueAt: string | null) => void; disabled?: boolean
  /** Task window: show the deadline as one line that opens the picker. */
  compact?: boolean
}) {
  const { t, locale } = useT()
  const [open, setOpen] = useState(!compact)
  const nativeRef = useRef<HTMLInputElement>(null)
  const today = todayISO()
  const start = nextWorkday(today)
  const parts = value ? baghdadParts(value) : null
  const date = parts?.date ?? null
  const [hh, mm] = (parts?.time ?? DEFAULT_DUE_TIME).split(':').map(Number)
  const n = date ? Math.max(0, workdaysBetween(start, date)) : null
  const strip = workdayStrip(today, 14)
  const set = (d: string | null, h = hh, m = mm) => onChange(d ? toDueAt(nextWorkday(d), `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`) : null)
  const lang = locale === 'ar' ? 'ar-IQ-u-nu-latn' : 'en-GB'
  const weekday = new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' })
  const clock = (h: number, m = 0) => new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: m ? '2-digit' : undefined, hour12: true, timeZone: 'UTC' })
    .format(new Date(Date.UTC(2000, 0, 1, h, m)))
  const hours = HOURS.includes(hh) ? HOURS : [...HOURS, hh].sort((a, b) => a - b)

  const summary = <span className={cn('font-num text-sm', !value && 'text-muted')}>{value ? formatDue(value, locale) : t('due.none')}</span>
  if (compact && !open) {
    return (
      <button type="button" disabled={disabled} onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 hover:bg-raised disabled:pointer-events-none">
        {summary}{!disabled && <><span className="text-xs text-info">{t('due.change')}</span><ChevronDown className="size-3.5 text-muted" /></>}
      </button>
    )
  }

  return (
    <div className={cn('flex w-full flex-col gap-3', disabled && 'pointer-events-none opacity-70')}>
      {/* 1. work days from now */}
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted">{t('due.after')}</span>
        <button type="button" aria-label="-" disabled={disabled || !n} onClick={() => set(addWorkdays(start, Math.max(0, (n ?? 0) - 1)))}
          className="press grid size-9 place-items-center rounded-full bg-raised disabled:opacity-40"><Minus className="size-4" /></button>
        <input type="number" inputMode="numeric" min={0} max={120} aria-label={t('due.workdays')} value={n ?? ''} placeholder="0"
          onChange={(e) => { const v = parseInt(e.target.value, 10); set(Number.isFinite(v) ? addWorkdays(start, Math.min(120, Math.max(0, v))) : null) }}
          className="h-9 w-14 rounded-md border border-line bg-surface text-center font-num text-sm" />
        <button type="button" aria-label="+" disabled={disabled} onClick={() => set(addWorkdays(start, (n ?? 0) + 1))}
          className="press grid size-9 place-items-center rounded-full bg-raised"><Plus className="size-4" /></button>
        <span className="flex-1 text-muted">{t('due.workdays')}</span>
        <button type="button" disabled={disabled} aria-label={t('due.other')} title={t('due.other')}
          onClick={() => nativeRef.current?.showPicker?.() ?? nativeRef.current?.click()}
          className="press grid size-9 place-items-center rounded-full bg-raised"><CalendarDays className="size-[18px]" /></button>
        <input ref={nativeRef} type="date" tabIndex={-1} aria-hidden className="sr-only" value={date ?? ''}
          onChange={(e) => set(e.target.value || null)} />
      </div>

      {/* 2. the next work days */}
      <div className="scrollbar-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {strip.map((d) => {
          const day = new Date(`${d}T00:00:00Z`)
          const picked = date === d
          return (
            <button key={d} type="button" disabled={disabled} onClick={() => set(d)} aria-pressed={picked}
              className={cn('press flex w-[60px] shrink-0 flex-col items-center rounded-xl py-2', picked ? on : off)}>
              <span className={cn('text-[12px]', !picked && 'text-muted')}>{weekday.format(day)}</span>
              <span className="font-num text-[15px] font-semibold leading-7" dir="ltr">{day.getUTCDate()}/{day.getUTCMonth() + 1}</span>
            </button>
          )
        })}
      </div>

      {/* 3. the hour: tap one; "half past" adds 30 minutes */}
      <div className="flex flex-wrap gap-1.5">
        {hours.map((h) => (
          <button key={h} type="button" disabled={disabled || !date} onClick={() => set(date, h, mm)} aria-pressed={date !== null && hh === h}
            className={cn('press h-10 w-[58px] rounded-full font-num text-sm font-medium disabled:opacity-50', date && hh === h ? on : off)}>
            {clock(h)}
          </button>
        ))}
        <button type="button" disabled={disabled || !date} aria-pressed={mm === 30} onClick={() => set(date, hh, mm === 30 ? 0 : 30)}
          className={cn('press h-10 rounded-full px-4 text-sm font-medium disabled:opacity-50', mm === 30 ? on : off)}>
          {t('due.half')}
        </button>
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
