import type { ReactNode } from 'react'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { avatarUrl } from '@/features/people/avatar'
import type { Priority, Profile, TaskStatus } from '@/lib/types'

// Grey and ink avatars: colour is kept for meaning (late, waiting).
const AVATAR_TONES = [
  'bg-[#E9E8E4] text-[#0A0A0A]', 'bg-[#DCDAD5] text-[#0A0A0A]', 'bg-[#0A0A0A] text-white',
  'bg-[#E9E8E4] text-[#0A0A0A]', 'bg-[#5E5A53] text-white', 'bg-[#DCDAD5] text-[#0A0A0A]',
]

// Faces are drawn a quarter bigger than the size asked for, so pictures are easy to recognise.
const AVATAR_SCALE = 1.25

export function Avatar({ person, size: asked = 24, className }: { person?: (Pick<Profile, 'full_name' | 'username'> & { avatar_path?: string | null }) | null; size?: number; className?: string }) {
  const size = Math.round(asked * AVATAR_SCALE)
  const name = person?.full_name ?? '?'
  const src = avatarUrl(person?.avatar_path)
  if (src) {
    return (
      <img src={src} alt={name} title={name} loading="lazy" width={size} height={size} style={{ width: size, height: size }}
        className={cn('inline-block shrink-0 rounded-full object-cover ring-2 ring-surface', className)} />
    )
  }
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('')
  const tone = AVATAR_TONES[[...(person?.username ?? name)].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length]
  return (
    <span
      title={name}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-semibold uppercase ring-2 ring-surface', tone, className)}
    >
      {initials}
    </span>
  )
}

export function AvatarStack({ people, max = 3, size = 26 }: { people: (Profile | undefined)[]; max?: number; size?: number }) {
  const list = people.filter(Boolean) as Profile[]
  return (
    <span className="flex items-center -space-x-2 rtl:space-x-reverse">
      {list.slice(0, max).map((p) => <Avatar key={p.id} person={p} size={size} />)}
      {list.length > max && <span className="ms-1.5 font-num text-xs text-muted">+{list.length - max}</span>}
    </span>
  )
}

const firstName = (p: Profile) => p.full_name.split(/\s+/).filter(Boolean)[0] ?? p.full_name

/**
 * Who is on it, readable at a glance: faces plus names ("Ali Ayad", or "Ali، Zaid +1").
 * One person shows the full name; several show first names. Hover shows everyone in full.
 */
export function PeopleNames({ people, size = 22, max = 2, className }: { people: (Profile | undefined)[]; size?: number; max?: number; className?: string }) {
  const list = people.filter(Boolean) as Profile[]
  if (!list.length) return null
  const names = list.length === 1 ? list[0].full_name : list.slice(0, max).map(firstName).join('، ')
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)} title={list.map((p) => p.full_name).join('، ')}>
      <span className="flex shrink-0 items-center -space-x-2 rtl:space-x-reverse">
        {list.slice(0, 3).map((p) => <Avatar key={p.id} person={p} size={size} />)}
      </span>
      <span className="bidi min-w-0 truncate font-medium text-fg">{names}</span>
      {list.length > max && <span className="shrink-0 font-num text-muted">+{list.length - max}</span>}
    </span>
  )
}

/** Status as ink shapes: empty, half, dashed ring, solid tick. Inside a [data-status] box they take its colour (--st). */
export function StatusIcon({ status, size = 20 }: { status: TaskStatus; size?: number }) {
  const { t } = useT()
  const common = { width: size, height: size, viewBox: '0 0 24 24', role: 'img', 'aria-label': t(`status.${status}`) }
  switch (status) {
    case 'todo':
      return <svg {...common}><circle cx="12" cy="12" r="9.5" fill="none" stroke="hsl(var(--st, var(--subtle)))" strokeWidth="1.8" /></svg>
    case 'in_progress':
      return <svg {...common}><circle cx="12" cy="12" r="9.5" fill="none" stroke="hsl(var(--st, var(--fg)))" strokeWidth="1.8" /><path d="M12 2.5a9.5 9.5 0 0 1 0 19z" fill="hsl(var(--st, var(--fg)))" /></svg>
    case 'in_review':
      return <svg {...common}><circle cx="12" cy="12" r="9.5" fill="none" stroke="hsl(var(--st, var(--fg)))" strokeWidth="1.8" strokeDasharray="4 3" /><circle cx="12" cy="12" r="3.2" fill="hsl(var(--st, var(--fg)))" /></svg>
    default:
      return <svg {...common}><circle cx="12" cy="12" r="10" fill="hsl(var(--st, var(--fg)))" /><path d="m7.5 12.3 3 3 6-6.6" fill="none" stroke="hsl(var(--bg))" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
  }
}

export const STATUS_ICON: Record<TaskStatus, ReactNode> = {
  todo: <StatusIcon status="todo" size={18} />,
  in_progress: <StatusIcon status="in_progress" size={18} />,
  in_review: <StatusIcon status="in_review" size={18} />,
  done: <StatusIcon status="done" size={18} />,
}

export function StatusPill({ status }: { status: TaskStatus }) {
  const { t } = useT()
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <StatusIcon status={status} size={18} />
      {t(`status.${status}`)}
    </span>
  )
}

/** One colour per priority (owner's call 2026-12-14): urgent red, high orange, medium blue, low green. */
export const PRIORITY_STYLE: Record<Priority, string> = {
  urgent: 'bg-[#FDE8E7] text-[#B42318] border-[#F4B4AE] dark:bg-[#3B1513] dark:text-[#FF9A8F] dark:border-[#6B2620]',
  high: 'bg-[#FFF0DF] text-[#B54708] border-[#F7C88E] dark:bg-[#3A250F] dark:text-[#FFB866] dark:border-[#6B4318]',
  medium: 'bg-[#E7F0FF] text-[#1D4ED8] border-[#B5CBF6] dark:bg-[#14264A] dark:text-[#93B8FF] dark:border-[#26437A]',
  low: 'bg-[#E6F4EC] text-[#067647] border-[#A7DCBF] dark:bg-[#0F2E20] dark:text-[#7FD8AA] dark:border-[#1C4F37]',
}
/** The same colours as a solid mark (dots, bars, the edge of a chip). */
export const PRIORITY_COLOR: Record<Priority, string> = { urgent: '#D92D20', high: '#F79009', medium: '#2E6BE6', low: '#12B76A' }

export function PriorityPill({ priority, className }: { priority: Priority; className?: string }) {
  const { t } = useT()
  return (
    <span className={cn('inline-flex h-6 items-center gap-1.5 rounded-md border px-2 text-xs font-medium', PRIORITY_STYLE[priority], className)}>
      <span className="size-1.5 rounded-full" style={{ background: PRIORITY_COLOR[priority] }} />
      {t(`priority.${priority}`)}
    </span>
  )
}

/** Small signal bars for tight spaces (board cards), in the priority's colour. */
export function PriorityIcon({ priority }: { priority: Priority }) {
  const { t } = useT()
  if (priority === 'urgent') {
    return (
      <svg role="img" aria-label={t('priority.urgent')} width="16" height="16" viewBox="0 0 20 20">
        <rect x="2" y="2" width="16" height="16" rx="5" fill={PRIORITY_COLOR.urgent} />
        <path d="M10 5.5v5.5" stroke="#fff" strokeWidth="2" strokeLinecap="round" /><circle cx="10" cy="14.2" r="1.2" fill="#fff" />
      </svg>
    )
  }
  const on = { high: 3, medium: 2, low: 1 }[priority]
  const fill = (i: number) => (i < on ? PRIORITY_COLOR[priority] : 'hsl(var(--line))')
  return (
    <svg role="img" aria-label={t(`priority.${priority}`)} width="16" height="16" viewBox="0 0 20 20">
      <rect x="3" y="11" width="3" height="6" rx="1" fill={fill(0)} />
      <rect x="8.5" y="7" width="3" height="10" rx="1" fill={fill(1)} />
      <rect x="14" y="3" width="3" height="14" rx="1" fill={fill(2)} />
    </svg>
  )
}

export function Tag({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex h-6 items-center rounded-md bg-chip px-2 text-[11px] text-muted', className)}>{children}</span>
}

/** Project code in Plex Mono, e.g. 004-RES-ZRC. */
export function Code({ children, solid, className }: { children: ReactNode; solid?: boolean; className?: string }) {
  return (
    <span dir="ltr" className={cn('font-num text-[11px] font-medium', solid ? 'rounded-md bg-chip px-1.5 py-0.5 text-muted' : 'text-muted', className)}>
      {children}
    </span>
  )
}

/**
 * A small ⓘ that holds an explanation line: hover on PC, tap on phone.
 * Keeps screens free of always-on hint text.
 */
export function InfoTip({ text, className }: { text: ReactNode; className?: string }) {
  const { t } = useT()
  return (
    <span className={cn('group relative inline-flex align-middle', className)}>
      <button type="button" data-tip="" aria-label={t('common.info')}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); (e.currentTarget as HTMLButtonElement).focus() }}
        className="relative grid size-5 place-items-center rounded-full text-subtle after:absolute after:-inset-3 md:after:hidden outline-none hover:text-fg focus-visible:text-fg">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.8" />
          <path d="M12 10.5v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><circle cx="12" cy="7.3" r="1.2" fill="currentColor" />
        </svg>
      </button>
      <span role="tooltip"
        className="pointer-events-none invisible fixed inset-x-4 bottom-24 z-50 mx-auto w-fit rounded-md md:absolute md:inset-x-auto md:bottom-auto md:start-1/2 md:top-full md:mx-0 md:mt-1.5 md:w-max md:max-w-[260px] md:-translate-x-1/2 bg-fg px-3 py-2 text-xs font-normal leading-5 text-bg opacity-0 shadow-pop transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 md:rtl:translate-x-1/2">
        {text}
      </span>
    </span>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-chip', className)} />
}

export function EmptyState({ icon, title, hint, action }: { icon?: ReactNode; title: ReactNode; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-4 py-14 text-center">
      {icon ?? <DoneArt />}
      <h3 className="mt-3 font-semibold">{title}</h3>
      {hint && <p className="mt-1 text-sm leading-6 text-muted">{hint}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

/** Small friendly illustration for empty places. */
export function DoneArt({ size = 84 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 84 84" fill="none">
      <rect x="14" y="14" width="56" height="56" rx="12" fill="hsl(var(--sand))" />
      <circle cx="42" cy="42" r="17" fill="hsl(var(--surface))" stroke="hsl(var(--fg))" strokeWidth="2.5" />
      <path d="m34 42.5 5.5 5.5 11-12" stroke="hsl(var(--fg))" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="66" cy="18" r="4" fill="hsl(var(--info))" />
      <circle cx="16" cy="64" r="3" fill="hsl(var(--line))" />
    </svg>
  )
}

/** Project colour: three calm tints, picked by project id. */
const PROJECT_TINTS = ['#0A0A0A', '#5E5A53', '#9A968F', '#C9C6C0', '#3F3C37', '#DCDAD5']
export const projectTint = (id: string | null | undefined) =>
  id ? PROJECT_TINTS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % PROJECT_TINTS.length] : 'transparent'
