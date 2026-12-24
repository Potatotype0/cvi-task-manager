import { TIME_ZONE, daysBetween, formatDue, todayISO } from '@/lib/dates'
import type { Activity, Review } from '@/lib/types'

/**
 * Turns raw activity rows into plain sentences a manager can read at a glance:
 * "sent the task for review", "changed the deadline  12 Dec → 15 Dec", with the
 * reviewer's note under "asked for changes". Pure, so it can be tested.
 */

export type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info'
export type Icon = 'create' | 'person' | 'status' | 'date' | 'review' | 'time' | 'tag' | 'edit' | 'trash' | 'chat'

export interface ActivityView {
  id: number
  actorId: string | null
  at: string
  tone: Tone
  icon: Icon
  text: string
  from?: string
  to?: string
  note?: string
}

type Vars = Record<string, string | number>
export interface DescribeCtx {
  t: (key: string, vars?: Vars) => string
  lang: 'ar' | 'en'
  person: (id: string | null | undefined) => string
  department: (id: string) => string
  reviews: Review[]
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

/** "12 Dec" for a plain date, "Tue, Dec 1, 4:00 PM" for a full instant. */
function when(v: string, lang: 'ar' | 'en') {
  if (DATE_ONLY.test(v)) {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
      .format(new Date(`${v}T00:00:00Z`))
  }
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? v : formatDue(v, lang)
}

function fieldChange(a: Activity, c: DescribeCtx): Pick<ActivityView, 'text' | 'from' | 'to' | 'icon' | 'tone'> | null {
  const { t, lang } = c
  const o = a.old_value, n = a.new_value
  const chips = (from: string | null | undefined, to: string | null | undefined) => ({ from: from || undefined, to: to || undefined })
  switch (a.field) {
    case 'column_id': return null // always moves together with the status: noise
    case 'status': {
      const from = o ?? '', to = n ?? ''
      const key = to === 'in_review' ? 'sentToReview'
        : to === 'done' ? (from === 'in_review' ? 'approvedDone' : 'finished')
        : to === 'in_progress' ? (from === 'in_review' ? 'backToWork' : from === 'done' ? 'reopened' : 'started')
        : 'backToTodo'
      const tone: Tone = to === 'done' ? 'good' : to === 'in_review' ? 'info' : from === 'in_review' || from === 'done' ? 'warn' : 'neutral'
      return { text: t(`activity.s.${key}`), icon: 'status', tone }
    }
    case 'due_date':
      return { text: t('activity.s.due'), icon: 'date', tone: 'warn', ...chips(o ? when(o, lang) : t('activity.none'), n ? when(n, lang) : t('activity.none')) }
    case 'start_date':
      return { text: t('activity.s.start'), icon: 'date', tone: 'neutral', ...chips(o ? when(o, lang) : t('activity.none'), n ? when(n, lang) : t('activity.none')) }
    case 'estimate_hours':
      return { text: t('activity.s.estimate'), icon: 'time', tone: 'neutral', ...chips(o ? t('activity.hours', { n: o }) : t('activity.none'), n ? t('activity.hours', { n }) : t('activity.none')) }
    case 'priority':
      return { text: t('activity.s.priority'), icon: 'edit', tone: 'neutral', ...chips(o ? t(`priority.${o}`) : t('activity.none'), n ? t(`priority.${n}`) : t('activity.none')) }
    case 'title':
      return { text: t('activity.s.title'), icon: 'edit', tone: 'neutral', ...chips(o, n) }
    case 'reviewer_id':
      return { text: t('activity.s.reviewer'), icon: 'person', tone: 'neutral', ...chips(o ? c.person(o) : t('activity.none'), n ? c.person(n) : t('activity.none')) }
    case 'department_id':
      return { text: t('activity.s.department'), icon: 'edit', tone: 'neutral', ...chips(o ? c.department(o) : t('activity.none'), n ? c.department(n) : t('activity.none')) }
    case 'project_id': return { text: t('activity.s.project'), icon: 'edit', tone: 'neutral' }
    case 'phase_id': return { text: t('activity.s.phase'), icon: 'edit', tone: 'neutral' }
    case 'approval_required':
      return { text: t(n === 'true' ? 'activity.s.approvalOn' : 'activity.s.approvalOff'), icon: 'review', tone: 'neutral' }
    case 'tags': return { text: t('activity.s.tags'), icon: 'tag', tone: 'neutral' }
    case 'parent_id': return { text: t('activity.s.parent'), icon: 'edit', tone: 'neutral' }
    case 'deleted_at':
      return n ? { text: t('activity.s.trashed'), icon: 'trash', tone: 'bad' } : { text: t('activity.s.restored'), icon: 'trash', tone: 'good' }
    case 'description': return { text: t('activity.s.description'), icon: 'edit', tone: 'neutral' }
    default: return { text: t('activity.changed', { field: t(`activity.fields.${a.field}`) }), icon: 'edit', tone: 'neutral' }
  }
}

/** The review row that belongs to this "reviewed" log line (same decision, within a couple of minutes). */
function reviewFor(a: Activity, reviews: Review[], used: Set<string>) {
  const at = new Date(a.created_at).getTime()
  let best: Review | undefined
  for (const r of reviews) {
    if (used.has(r.id) || r.decision !== a.new_value) continue
    const d = Math.abs(new Date(r.created_at).getTime() - at)
    if (d < 120_000 && (!best || d < Math.abs(new Date(best.created_at).getTime() - at))) best = r
  }
  if (best) used.add(best.id)
  return best
}

export function describeActivity(rows: Activity[], c: DescribeCtx): ActivityView[] {
  const { t, lang } = c
  const used = new Set<string>()
  const out: ActivityView[] = []
  for (const a of rows) {
    const base = { id: a.id, actorId: a.actor_id, at: a.created_at }
    let v: Omit<ActivityView, 'id' | 'actorId' | 'at'> | null
    switch (a.action) {
      case 'created': v = { text: t('activity.s.created'), icon: 'create', tone: 'good' }; break
      case 'assigned':
        v = a.old_value
          ? { text: t('activity.s.reassigned', { name: c.person(a.new_value), from: c.person(a.old_value) }), icon: 'person', tone: 'neutral' }
          : { text: t('activity.s.assigned', { name: c.person(a.new_value) }), icon: 'person', tone: 'neutral' }
        break
      case 'unassigned': v = { text: t('activity.s.unassigned', { name: c.person(a.old_value) }), icon: 'person', tone: 'neutral' }; break
      case 'tagged': v = { text: t('activity.s.tagged', { name: c.person(a.new_value) }), icon: 'tag', tone: 'neutral' }; break
      case 'untagged': v = { text: t('activity.s.untagged', { name: c.person(a.old_value) }), icon: 'tag', tone: 'neutral' }; break
      case 'commented': v = { text: t('activity.s.commented'), icon: 'chat', tone: 'neutral' }; break
      case 'reviewed': {
        const ok = a.new_value === 'approved'
        const r = reviewFor(a, c.reviews, used)
        v = { text: t(ok ? 'activity.s.approved' : 'activity.s.changesAsked'), icon: 'review', tone: ok ? 'good' : 'bad', note: r?.comment?.trim() || undefined }
        break
      }
      case 'changed': v = fieldChange(a, c); break
      default: {
        const raw = a.action as string
        if (raw === 'extension_asked' || raw === 'extension_changed') {
          v = { text: t(raw === 'extension_asked' ? 'activity.s.extAsked' : 'activity.s.extSet'), icon: 'time', tone: 'warn', to: a.new_value ? when(a.new_value, lang) : undefined }
        } else if (raw === 'extension_edited') {
          v = { text: t('activity.s.extEdited'), icon: 'time', tone: 'warn',
            from: a.old_value ? when(a.old_value, lang) : undefined, to: a.new_value ? when(a.new_value, lang) : undefined }
        } else if (raw === 'extension_approved' || raw === 'extension_declined') {
          v = { text: t(`activity.s.${raw}`), icon: 'time', tone: raw === 'extension_approved' ? 'good' : 'bad' }
        } else {
          v = { text: t(`activity.${raw}`), icon: 'edit', tone: 'neutral' }
        }
      }
    }
    if (v) out.push({ ...base, ...v })
  }
  return out
}

/** "Today" / "Yesterday" / "Sat 12 Dec" for the day a line happened (Baghdad time). */
export function dayHeading(ts: string, c: Pick<DescribeCtx, 't' | 'lang'>, today: string = todayISO()) {
  const day = todayISO(new Date(ts))
  const diff = daysBetween(day, today)
  if (diff === 0) return c.t('activity.today')
  if (diff === 1) return c.t('activity.yesterday')
  return new Intl.DateTimeFormat(c.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: TIME_ZONE,
  }).format(new Date(ts))
}
