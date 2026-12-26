/**
 * Quick-add: "render lobby @karrar #imam بكرة الساعة 4 !عاجل" → a task.
 * @ = person, # = project, ! = priority, plus date and time words in Arabic or English.
 * Spoken mode (the mic) also finds names, projects and urgency without the symbols:
 * "خلي كرار يسوي إظهار اللوبي بكرة الساعة اربعة عاجل".
 */
import { addDays, nextWorkday, todayISO, weekEndOf, weekday } from '@/lib/dates'
import type { Priority } from '@/lib/types'

export interface QuickPerson { id: string; username: string; full_name: string }
export interface QuickProject { id: string; code: string | null; name: string }

export interface QuickTask {
  title: string
  assignees: QuickPerson[]
  project: QuickProject | null
  priority: Priority | null
  due: string | null
  /** "HH:MM" in Baghdad time, when a time was said. */
  time: string | null
}

const PRIORITY: Record<string, Priority> = {
  'عاجل': 'urgent', 'عاجله': 'urgent', 'مستعجل': 'urgent', 'مستعجله': 'urgent', urgent: 'urgent', '1': 'urgent',
  'عالي': 'high', 'عاليه': 'high', 'مهم': 'high', 'مهمه': 'high', high: 'high', '2': 'high',
  'متوسط': 'medium', 'متوسطه': 'medium', 'عادي': 'medium', 'عاديه': 'medium', medium: 'medium', '3': 'medium',
  'منخفض': 'low', 'منخفضه': 'low', low: 'low', '4': 'low',
}
/** Said without "!" (spoken mode). "مهمة" is left out: it also means "task". */
const SPOKEN_URGENT = new Set(['عاجل', 'عاجله', 'مستعجل', 'مستعجله', 'ضروري', 'ضروريه', 'urgent'])

const DAYS: Record<string, number> = {
  'الأحد': 0, 'الاحد': 0, 'احد': 0, sun: 0, sunday: 0,
  'الاثنين': 1, 'الإثنين': 1, 'اثنين': 1, mon: 1, monday: 1,
  'الثلاثاء': 2, 'ثلاثاء': 2, tue: 2, tuesday: 2,
  'الأربعاء': 3, 'الاربعاء': 3, 'اربعاء': 3, wed: 3, wednesday: 3,
  'الخميس': 4, 'خميس': 4, thu: 4, thursday: 4,
  'السبت': 6, 'سبت': 6, sat: 6, saturday: 6,
}

/** Hours said as words, Iraqi forms included. Keys are normalised (see norm). */
const NUMBER_WORDS: Record<string, number> = {
  'وحده': 1, 'واحد': 1, 'واحده': 1, 'ثنين': 2, 'اثنين': 2, 'ثنتين': 2, 'اثنتين': 2,
  'ثلاثه': 3, 'ثلاث': 3, 'تلاثه': 3, 'اربعه': 4, 'اربع': 4, 'خمسه': 5, 'خمس': 5,
  'سته': 6, 'ست': 6, 'سبعه': 7, 'سبع': 7, 'ثمانيه': 8, 'ثمنيه': 8, 'ثمان': 8, 'تسعه': 9, 'تسع': 9,
  'عشره': 10, 'عشر': 10, 'احدعش': 11, 'حدعش': 11, 'اثنعش': 12, 'ثنعش': 12,
}

/** Words that open a spoken request and mean nothing in the title. */
const FILLERS = new Set(['خلي', 'خل', 'خليه', 'يسوي', 'تسوي', 'يسويلي', 'يعمل', 'تعمل', 'يشتغل', 'على', 'مهمه', 'لازم', 'رجاء', 'رجاءا', 'من', 'فضلك'])

export const norm = (s: string) => s.toLowerCase().replace(/[ًٌٍَُِّْـ]/g, '').replace(/[إأآ]/g, 'ا').replace(/ى\b/g, 'ي').replace(/ة/g, 'ه').replace(/_/g, ' ')
const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))

function matchPerson(word: string, people: QuickPerson[]) {
  const w = norm(word)
  return people.find((p) => p.username === word.toLowerCase())
    ?? people.find((p) => norm(p.full_name).split(/\s+/)[0] === w)
    ?? people.find((p) => p.username.startsWith(word.toLowerCase()) || norm(p.full_name).startsWith(w))
}

/** Spoken names: the whole first name (or username), never a part of a word. */
function exactPerson(word: string, people: QuickPerson[]) {
  const w = norm(word)
  if (w.length < 3) return undefined
  return people.find((p) => norm(p.full_name).split(/\s+/)[0] === w || p.username === word.toLowerCase())
}

function matchProject(word: string, projects: QuickProject[]) {
  const w = norm(word)
  return projects.find((p) => p.code && p.code.toLowerCase() === word.toLowerCase())
    ?? projects.find((p) => p.code && p.code.toLowerCase().endsWith(word.toLowerCase()))
    ?? projects.find((p) => norm(p.name).includes(w))
}

/** Next date with this weekday, never today ("الخميس" on a Thursday means next Thursday). */
function nextWeekday(today: string, day: number) {
  let d = addDays(today, 1)
  while (weekday(d) !== day) d = addDays(d, 1)
  return d
}

const pad = (n: number) => String(n).padStart(2, '0')

/** An hour said at work: 1–7 with no "morning" means the afternoon. */
function clock(h: number, m: number, part: string | undefined) {
  const p = part ? norm(part) : ''
  if (/^(الصبح|الصباح|صباحا|صباح|am)$/.test(p)) h = h === 12 ? 0 : h
  else if (/^(الظهر|ظهرا)$/.test(p)) h = h < 6 ? h + 12 : h
  else if (/^(العصر|عصرا|المغرب|المسا|مساء|مساءا|بالليل|الليل|pm)$/.test(p)) h = h < 12 ? h + 12 : h
  else if (h >= 1 && h <= 7) h += 12
  if (h > 23 || m > 59) return null
  return `${pad(h)}:${pad(m)}`
}

export function parseQuickAdd(
  text: string, people: QuickPerson[], projects: QuickProject[], today = todayISO(),
  opts: { spoken?: boolean } = {},
): QuickTask {
  let rest = ` ${digits(text)} `
  const assignees: QuickPerson[] = []
  let project: QuickProject | null = null
  let priority: Priority | null = null
  let due: string | null = null
  let time: string | null = null
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => boolean) => {
    rest = rest.replace(re, (...args) => (fn(args as unknown as RegExpMatchArray) ? ' ' : args[0]))
  }
  const addPerson = (p: QuickPerson | undefined) => {
    if (p && !assignees.some((a) => a.id === p.id)) assignees.push(p)
    return !!p
  }

  take(/(?<=\s)@([\p{L}\p{N}._-]+)/gu, (m) => addPerson(matchPerson(m[1], people)))
  take(/(?<=\s)#([\p{L}\p{N}._-]+)/gu, (m) => {
    const p = matchProject(m[1], projects)
    if (p && !project) project = p
    return !!p
  })
  take(/(?<=\s)!([\p{L}\p{N}]+)/gu, (m) => {
    const p = PRIORITY[norm(m[1])] ?? PRIORITY[m[1].toLowerCase()]
    if (p) priority = p
    return !!p
  })

  // Time, before the dates so "4" is not read as anything else.
  const num = '(\\d{1,2}|[\\p{L}]+)'
  const toHour = (s: string) => (/^\d+$/.test(s) ? Number(s) : NUMBER_WORDS[norm(s)])
  const half = '(?:\\s*(و\\s?نص|و\\s?نصف|و\\s?ربع|الا\\s?ربع|إلا\\s?ربع))?'
  const part = '(?:\\s+(الصبح|الصباح|صباحا|صباحاً|صباحًا|الظهر|ظهرا|ظهراً|ظهرًا|العصر|عصرا|عصراً|عصرًا|المغرب|المسا|مساء|مساءً|بالليل|الليل|am|pm))?'
  const minutes = (h: number, m: number, extra?: string) => {
    const e = extra ? norm(extra).replace(/\s/g, '') : ''
    if (e === 'ونص' || e === 'ونصف') return [h, 30]
    if (e === 'وربع') return [h, 15]
    if (e === 'الاربع') return [h - 1 || 12, 45]
    return [h, m]
  }
  const setTime = (hs: string, ms: string | undefined, extra: string | undefined, p: string | undefined) => {
    const h0 = toHour(hs)
    if (h0 === undefined || h0 > 24) return false
    const [h, m] = minutes(h0, ms ? Number(ms) : 0, extra)
    const c = clock(h, m, p)
    if (c) time = c
    return !!c
  }
  take(new RegExp(`(?<=\\s)(?:على\\s+)?(?:الساعة|الساعه|ساعة|ساعه|at)\\s+${num}(?:[:.](\\d{2}))?${half}${part}(?=\\s)`, 'giu'),
    (m) => setTime(m[1], m[2], m[3], m[4]))
  take(/(?<=\s)(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?=\s)/giu, (m) => setTime(m[1], m[2], undefined, m[3]))
  take(new RegExp(`(?<=\\s)(\\d{1,2})(?::(\\d{2}))?${half}\\s+(الصبح|الصباح|الظهر|العصر|المغرب|المسا|مساء|بالليل)(?=\\s)`, 'giu'),
    (m) => setTime(m[1], m[2], m[3], m[4]))
  take(/(?<=\s)(\d{1,2}):(\d{2})(?=\s)/gu, (m) => setTime(m[1], m[2], undefined, undefined))

  // Dates, longest phrases first.
  take(/(?<=\s)(بعد بكر[ةه]|بعد الغد|عقب باچر|عقب باكر)(?=\s)/gu, () => { due = nextWorkday(addDays(today, 2)); return true })
  take(/(?<=\s)(بعد|in)\s+(\d+)\s+(أيام|ايام|يوم|days?)(?=\s)/giu, (m) => { due = nextWorkday(addDays(today, Number(m[2]))); return true })
  take(/(?<=\s)(بعد|in)\s+(يومين|two days)(?=\s)/giu, () => { due = nextWorkday(addDays(today, 2)); return true })
  take(/(?<=\s)(?:نهاية|نهايه|آخر|اخر)\s+(?:الأسبوع|الاسبوع|الإسبوع)(?=\s)|(?<=\s)end of (?:the )?week(?=\s)/giu,
    () => { const e = weekEndOf(today); due = e < today ? addDays(e, 7) : e; return true })
  take(/(?<=\s)(?:الأسبوع|الاسبوع)\s+(?:الجاي|القادم)(?=\s)|(?<=\s)next week(?=\s)/giu,
    () => { due = weekEndOf(addDays(weekEndOf(today), 2)); return true })
  take(/(?<=\s)(بكر[ةه]|باچر|باجر|باكر|غدا|غداً|غدًا|tomorrow)(?=\s)/giu, () => { due = nextWorkday(addDays(today, 1)); return true })
  take(/(?<=\s)(اليوم|هسه|today)(?=\s)/giu, () => { due = today; return true })
  take(/(?<=\s)(?:يوم\s+)?([\p{L}]+)(?:\s+(?:الجاي|القادم|الجاية|next))?(?=\s)/gu, (m) => {
    const d = DAYS[m[1].toLowerCase()]
    if (d === undefined) return false
    due = nextWeekday(today, d)
    return true
  })

  if (opts.spoken) {
    // "مشروع الإمام" names a project; "لكرار" / "وسارة" name people; "عاجل" alone is urgent.
    take(/(?<=\s)(?:ب|ل)?مشروع\s+([\p{L}\p{N}._-]+)(?=\s)/gu, (m) => {
      const p = matchProject(m[1], projects)
      if (p && !project) project = p
      return !!p
    })
    take(/(?<=\s)[\p{L}]+(?=\s)/gu, (m) => {
      const w = m[0]
      if (SPOKEN_URGENT.has(norm(w))) { priority = 'urgent'; return true }
      return addPerson(exactPerson(w, people) ?? (/^[لو]/.test(w) ? exactPerson(w.slice(1), people) : undefined))
    })
    // Drop "خلي … يسوي" and friends from the start of what is left.
    const words = rest.trim().split(/\s+/)
    while (words.length > 1 && FILLERS.has(norm(words[0]))) words.shift()
    rest = ` ${words.join(' ')} `
  }

  // A time with no day means today.
  if (time && !due) due = today
  return { title: rest.replace(/\s+/g, ' ').trim(), assignees, project, priority, due, time }
}
