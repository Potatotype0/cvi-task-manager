/**
 * Dates for CVI: Baghdad time, work week Saturday–Thursday, Friday off.
 * due_date is the Baghdad calendar day of due_at (kept in step by the database).
 * Deadlines (due_at) are instants; toDueAt builds one from a Baghdad date and time.
 */
export const TIME_ZONE = 'Asia/Baghdad'
export const DAY_OFF = 5 // Friday (0 = Sunday)
export const WEEK_START = 6 // Saturday

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })

/** Today's date in Baghdad as YYYY-MM-DD. */
export const todayISO = (now: Date = new Date()) => fmt.format(now)

const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`)
const toISO = (d: Date) => d.toISOString().slice(0, 10)

export const weekday = (iso: string) => toDate(iso).getUTCDay()
export const addDays = (iso: string, n: number) => {
  const d = toDate(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return toISO(d)
}
export const isWorkday = (iso: string) => weekday(iso) !== DAY_OFF

/** The same day if it's a workday, otherwise the next one. */
export const nextWorkday = (iso: string) => (isWorkday(iso) ? iso : addDays(iso, 1))

/** Move forward n working days (skipping Fridays). */
export const addWorkdays = (iso: string, n: number) => {
  let d = iso
  let left = n
  while (left > 0) {
    d = addDays(d, 1)
    if (isWorkday(d)) left--
  }
  return d
}

/** The next `count` work days starting at iso (iso itself if it is one). */
export const workdayStrip = (iso: string, count: number) => {
  const out: string[] = []
  let d = nextWorkday(iso)
  while (out.length < count) {
    out.push(d)
    d = nextWorkday(addDays(d, 1))
  }
  return out
}

/** Work days from `from` to `to` (Fridays not counted). */
export const workdaysBetween = (from: string, to: string) => {
  let n = 0
  for (let d = from; d < to; d = addDays(d, 1)) if (isWorkday(addDays(d, 1))) n++
  return n
}

/** The one-tap deadline choices. On a Friday, "today" means Saturday. */
export const quickDueDays = (today: string = todayISO()) => {
  const base = nextWorkday(today)
  return {
    today: base,
    tomorrow: addWorkdays(base, 1),
    in2: addWorkdays(base, 2),
    nextWeek: nextWorkday(addDays(today, 7)),
  }
}

/** Saturday that starts the week containing iso. */
export const weekStartOf = (iso: string) => addDays(iso, -((weekday(iso) - WEEK_START + 7) % 7))
/** Thursday that ends that work week. */
export const weekEndOf = (iso: string) => addDays(weekStartOf(iso), 5)

export const daysBetween = (from: string, to: string) =>
  Math.round((toDate(to).getTime() - toDate(from).getTime()) / 864e5)

export type DueBucket = 'overdue' | 'today' | 'week' | 'later' | 'none'

/**
 * The one rule for "late" in the app: the deadline time has passed, even if it is still the same day.
 * A task with only a date counts from 16:00 Baghdad. Callers leave finished tasks out themselves.
 */
export function isPastDue(x: { due_at?: string | null; due_date?: string | null }, now: number = Date.now()) {
  const due = x.due_at ?? (x.due_date ? toDueAt(x.due_date) : null)
  return !!due && Date.parse(due) <= now
}

/** Asana-style My Tasks groups. "This week" runs to Thursday. */
export function dueBucket(due: string | null, today: string = todayISO(), pastDue = false): DueBucket {
  if (!due) return 'none'
  if (pastDue || due < today) return 'overdue'
  if (due === today) return 'today'
  if (due <= weekEndOf(today)) return 'week'
  return 'later'
}

/** Short label for a due date: "Today", "Tomorrow", "Thu", or "12 Nov". */
export function dueLabel(due: string, locale: 'ar' | 'en', today: string = todayISO()) {
  const diff = daysBetween(today, due)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (diff >= -1 && diff <= 1) return rtf.format(diff, 'day')
  const opts: Intl.DateTimeFormatOptions =
    diff > 1 && diff < 7 ? { weekday: 'short', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' }
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', opts).format(toDate(due))
}

export function formatDateTime(ts: string, locale: 'ar' | 'en') {
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    timeZone: TIME_ZONE, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(new Date(ts))
}

/** Deadline with no time chosen: 16:00 Baghdad. */
export const DEFAULT_DUE_TIME = '16:00'
// Iraq has no daylight saving: Baghdad is always UTC+3.
const BAGHDAD_OFFSET = '+03:00'

/** A Baghdad date (and optional HH:MM) as an ISO instant for due_at. */
export const toDueAt = (date: string, time: string = DEFAULT_DUE_TIME) =>
  new Date(`${date}T${time}:00${BAGHDAD_OFFSET}`).toISOString()

/** "Tue, Dec 1, 4:00 PM" in Baghdad time, in the person's language. */
export const formatDue = (dueAt: string, lang: 'ar' | 'en') =>
  new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
    timeZone: TIME_ZONE, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    hour12: true,
  }).format(new Date(dueAt))
