/**
 * Quick-add: "render lobby @karrar #imam بكرة !عاجل" → a task.
 * @ = person, # = project, ! = priority, plus date words in Arabic or English.
 */
import { addDays, nextWorkday, todayISO, weekday } from '@/lib/dates'
import type { Priority } from '@/lib/types'

export interface QuickPerson { id: string; username: string; full_name: string }
export interface QuickProject { id: string; code: string | null; name: string }

export interface QuickTask {
  title: string
  assignees: QuickPerson[]
  project: QuickProject | null
  priority: Priority | null
  due: string | null
}

const PRIORITY: Record<string, Priority> = {
  'عاجل': 'urgent', 'عاجلة': 'urgent', urgent: 'urgent', '1': 'urgent',
  'عالي': 'high', 'عالية': 'high', 'مهم': 'high', 'مهمة': 'high', high: 'high', '2': 'high',
  'متوسط': 'medium', 'متوسطة': 'medium', medium: 'medium', '3': 'medium',
  'منخفض': 'low', 'منخفضة': 'low', low: 'low', '4': 'low',
}

const DAYS: Record<string, number> = {
  'الأحد': 0, 'الاحد': 0, 'احد': 0, sun: 0, sunday: 0,
  'الاثنين': 1, 'الإثنين': 1, 'اثنين': 1, mon: 1, monday: 1,
  'الثلاثاء': 2, 'ثلاثاء': 2, tue: 2, tuesday: 2,
  'الأربعاء': 3, 'الاربعاء': 3, 'اربعاء': 3, wed: 3, wednesday: 3,
  'الخميس': 4, 'خميس': 4, thu: 4, thursday: 4,
  'السبت': 6, 'سبت': 6, sat: 6, saturday: 6,
}

const norm = (s: string) => s.toLowerCase().replace(/[ًٌٍَُِّْ]/g, '').replace(/[إأآ]/g, 'ا').replace(/ة\b/g, 'ه').replace(/_/g, ' ')

function matchPerson(word: string, people: QuickPerson[]) {
  const w = norm(word)
  return people.find((p) => p.username === word.toLowerCase())
    ?? people.find((p) => norm(p.full_name).split(/\s+/)[0] === w)
    ?? people.find((p) => p.username.startsWith(word.toLowerCase()) || norm(p.full_name).startsWith(w))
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

export function parseQuickAdd(text: string, people: QuickPerson[], projects: QuickProject[], today = todayISO()): QuickTask {
  let rest = ` ${text} `
  const assignees: QuickPerson[] = []
  let project: QuickProject | null = null
  let priority: Priority | null = null
  let due: string | null = null
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => boolean) => {
    rest = rest.replace(re, (...args) => (fn(args as unknown as RegExpMatchArray) ? ' ' : args[0]))
  }

  take(/(?<=\s)@([\p{L}\p{N}._-]+)/gu, (m) => {
    const p = matchPerson(m[1], people)
    if (p && !assignees.some((a) => a.id === p.id)) assignees.push(p)
    return !!p
  })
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
  // Dates, longest phrases first.
  take(/(?<=\s)(بعد بكر[ةه]|بعد الغد)(?=\s)/gu, () => { due = nextWorkday(addDays(today, 2)); return true })
  take(/(?<=\s)(بعد|in)\s+(\d+)\s+(أيام|ايام|يوم|days?)(?=\s)/giu, (m) => { due = nextWorkday(addDays(today, Number(m[2]))); return true })
  take(/(?<=\s)(بكر[ةه]|غدا|غداً|tomorrow)(?=\s)/giu, () => { due = nextWorkday(addDays(today, 1)); return true })
  take(/(?<=\s)(اليوم|today)(?=\s)/giu, () => { due = today; return true })
  take(/(?<=\s)(?:يوم\s+)?([\p{L}]+)(?:\s+(?:الجاي|القادم|الجاية|next))?(?=\s)/gu, (m) => {
    const d = DAYS[m[1].toLowerCase()]
    if (d === undefined) return false
    due = nextWeekday(today, d)
    return true
  })

  return { title: rest.replace(/\s+/g, ' ').trim(), assignees, project, priority, due }
}
