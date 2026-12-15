/**
 * Deadline picker: one field. Click it and a small window opens with a month
 * calendar (Fridays and past days can't be picked) beside a list of times
 * (8:00 AM … 6:30 PM, every half hour). Pick a day, then a time; picking the
 * time closes the window. The value is a due_at instant (or null).
 */
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Popover } from '@/components/ui/menu'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { DEFAULT_DUE_TIME, WEEK_START, addDays, isWorkday, toDueAt, todayISO } from '@/lib/dates'

/** Half-hour slots from 8:00 to 18:30, as minutes after midnight. */
const SLOTS = Array.from({ length: 22 }, (_, i) => 8 * 60 + i * 30)
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

function baghdadParts(iso: string) {
  const d = new Date(new Date(iso).getTime() + 3 * 3600_000).toISOString()
  return { date: d.slice(0, 10), time: d.slice(11, 16) }
}

/** The 6×7 grid of ISO dates for a month, weeks starting Saturday. */
function monthGrid(month: string) {
  const first = `${month}-01`
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() - WEEK_START + 7) % 7
  const start = addDays(first, -lead)
  return Array.from({ length: 42 }, (_, i) => addDays(start, i))
}

const shiftMonth = (month: string, n: number) => {
  const d = new Date(`${month}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 7)
}

export function DuePicker({ value, onChange, disabled, defaultTime = DEFAULT_DUE_TIME, placeholder }: {
  value: string | null; onChange: (dueAt: string | null) => void; disabled?: boolean
  /** The hour a day picked alone gets (the deadline: 4 PM; the start: 8 AM). */
  defaultTime?: string
  /** Shown when empty, instead of "pick a deadline". */
  placeholder?: string
  /** Kept for older callers; the picker is always one field now. */
  compact?: boolean
}) {
  const { t, locale } = useT()
  const [open, setOpen] = useState(false)
  const today = todayISO()
  const parts = value ? baghdadParts(value) : null
  const [date, setDate] = useState<string | null>(parts?.date ?? null)
  const time = parts?.time ?? defaultTime
  const [month, setMonth] = useState((parts?.date ?? today).slice(0, 7))
  const listRef = useRef<HTMLDivElement>(null)

  // Opening shows the chosen day's month, and the chosen time in the list.
  useEffect(() => {
    if (!open) return
    const p = value ? baghdadParts(value) : null
    setDate(p?.date ?? null)
    setMonth((p?.date ?? today).slice(0, 7))
    requestAnimationFrame(() => listRef.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'center' }))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const lang = locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US'
  const clock = (min: number) => new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'UTC' })
    .format(new Date(Date.UTC(2000, 0, 1, Math.floor(min / 60), min % 60)))
  const monthName = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))
  const dayHead = new Intl.DateTimeFormat(lang, { weekday: 'narrow', timeZone: 'UTC' })
  const grid = monthGrid(month)
  const rtl = locale === 'ar'
  const Prev = rtl ? ChevronRight : ChevronLeft
  const Next = rtl ? ChevronLeft : ChevronRight

  // A day alone is kept here; it is saved when a time is picked or the window closes.
  const pickDay = (d: string) => setDate(d)
  const openChange = (o: boolean) => {
    if (!o && date && date !== parts?.date) onChange(toDueAt(date, time))
    setOpen(o)
  }
  const pickTime = (min: number) => { if (!date) return; onChange(toDueAt(date, hhmm(min))); setOpen(false) }
  const curMin = (() => { const [h, m] = time.split(':').map(Number); return h * 60 + m })()
  const slots = SLOTS.includes(curMin) ? SLOTS : [...SLOTS, curMin].sort((a, b) => a - b)

  const trigger = (
    <button type="button" disabled={disabled}
      className={cn('inline-flex h-10 w-full max-w-[320px] items-center gap-2 rounded-md border border-line bg-surface px-3 text-start text-sm',
        'hover:border-fg/40 disabled:pointer-events-none disabled:border-transparent disabled:bg-transparent disabled:px-1')}>
      <CalendarDays className="size-4 shrink-0 text-muted" />
      {value && parts ? <>
        <span className="min-w-0 flex-1 truncate font-num">{new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${parts.date}T00:00:00Z`))}</span>
        <span className="shrink-0 font-num font-semibold">{clock(curMin)}</span>
      </> : <span className="flex-1 text-muted">{placeholder ?? t('due.pick')}</span>}
    </button>
  )

  return (
    <Popover open={open} onOpenChange={openChange} trigger={trigger} className="w-auto p-0">
      <div className="flex flex-col sm:flex-row">
        {/* the month */}
        <div className="w-[268px] p-3">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" aria-label="prev" onClick={() => setMonth(shiftMonth(month, -1))}
              disabled={month <= today.slice(0, 7)}
              className="grid size-8 place-items-center rounded-full hover:bg-raised disabled:opacity-30"><Prev className="size-4" /></button>
            <span className="text-sm font-semibold">{monthName}</span>
            <button type="button" aria-label="next" onClick={() => setMonth(shiftMonth(month, 1))}
              className="grid size-8 place-items-center rounded-full hover:bg-raised"><Next className="size-4" /></button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center">
            {grid.slice(0, 7).map((d) => (
              <span key={d} className="pb-1 text-[11px] text-muted">{dayHead.format(new Date(`${d}T00:00:00Z`))}</span>
            ))}
            {grid.map((d) => {
              const inMonth = d.slice(0, 7) === month
              const off = d < today || !isWorkday(d)
              const picked = d === date
              return (
                <button key={d} type="button" disabled={off} onClick={() => pickDay(d)} aria-pressed={picked}
                  className={cn('h-8 rounded-md font-num text-[13px]',
                    !inMonth && 'opacity-40',
                    off ? 'text-muted/50 line-through decoration-transparent' : 'hover:bg-raised',
                    d === today && !picked && 'ring-1 ring-inset ring-fg/30',
                    picked && 'bg-fg font-semibold text-bg hover:bg-fg')}>
                  {Number(d.slice(8))}
                </button>
              )
            })}
          </div>
          {value && (
            <button type="button" onClick={() => { onChange(null); setDate(null); setOpen(false) }}
              className="mt-2 inline-flex items-center gap-1 text-xs text-muted hover:text-fg">
              <X className="size-3.5" />{t('due.clear')}
            </button>
          )}
        </div>

        {/* the time */}
        <div className="border-t border-line sm:w-[116px] sm:border-s sm:border-t-0">
          <div className="px-3 pb-1 pt-3 text-xs text-muted">{date ? t('due.time') : t('due.pickDayFirst')}</div>
          <div ref={listRef} className="scrollbar-thin flex max-h-[220px] flex-row gap-1 overflow-auto px-2 pb-2 sm:max-h-[248px] sm:flex-col">
            {slots.map((min) => {
              const picked = !!date && min === curMin
              return (
                <button key={min} type="button" disabled={!date} onClick={() => pickTime(min)} aria-pressed={picked}
                  className={cn('shrink-0 rounded-md px-2.5 py-1.5 text-start font-num text-[13px] disabled:opacity-40',
                    picked ? 'bg-fg font-semibold text-bg' : 'hover:bg-raised')}>
                  {clock(min)}
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </Popover>
  )
}
