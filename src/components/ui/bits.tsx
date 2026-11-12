import { AlertTriangle, ArrowDown, ArrowUp, Check, ChevronsUp, Circle, CircleDashed, CircleDot, Eye } from 'lucide-react'
import type { ReactNode } from 'react'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import type { Priority, Profile, TaskStatus } from '@/lib/types'

const AVATAR_TONES = ['bg-amber-600', 'bg-emerald-700', 'bg-sky-700', 'bg-rose-700', 'bg-violet-700', 'bg-teal-700', 'bg-orange-700', 'bg-indigo-700']

export function Avatar({ person, size = 24, className }: { person?: Pick<Profile, 'full_name' | 'username'> | null; size?: number; className?: string }) {
  const name = person?.full_name ?? '?'
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('')
  const tone = AVATAR_TONES[[...(person?.username ?? name)].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length]
  return (
    <span
      title={name}
      style={{ width: size, height: size, fontSize: size * 0.4 }}
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-semibold uppercase text-white ring-2 ring-surface', tone, className)}
    >
      {initials}
    </span>
  )
}

export function AvatarStack({ people, max = 3, size = 22 }: { people: (Profile | undefined)[]; max?: number; size?: number }) {
  const list = people.filter(Boolean) as Profile[]
  return (
    <span className="flex items-center -space-x-1.5 rtl:space-x-reverse">
      {list.slice(0, max).map((p) => <Avatar key={p.id} person={p} size={size} />)}
      {list.length > max && <span className="ms-1 text-xs text-muted">+{list.length - max}</span>}
    </span>
  )
}

export const STATUS_ICON: Record<TaskStatus, ReactNode> = {
  todo: <Circle className="size-4 text-muted" />,
  in_progress: <CircleDot className="size-4 text-gold" />,
  in_review: <Eye className="size-4 text-sky-500" />,
  done: <Check className="size-4 rounded-full bg-emerald-600 p-0.5 text-white" />,
}

export function StatusPill({ status }: { status: TaskStatus }) {
  const { t } = useT()
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      {STATUS_ICON[status]}
      {t(`status.${status}`)}
    </span>
  )
}

const PRIORITY_ICON: Record<Priority, ReactNode> = {
  urgent: <AlertTriangle className="size-3.5 text-urgent" />,
  high: <ChevronsUp className="size-3.5 text-high" />,
  medium: <ArrowUp className="size-3.5 text-medium" />,
  low: <ArrowDown className="size-3.5 text-low" />,
}

export function PriorityIcon({ priority }: { priority: Priority }) {
  const { t } = useT()
  return <span title={t(`priority.${priority}`)} className="inline-flex">{PRIORITY_ICON[priority]}</span>
}

export function PriorityPill({ priority }: { priority: Priority }) {
  const { t } = useT()
  return (
    <span className="inline-flex items-center gap-1 text-xs">
      {PRIORITY_ICON[priority]}
      {t(`priority.${priority}`)}
    </span>
  )
}

export function Tag({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center rounded border border-border bg-raised px-1.5 py-px text-[11px] text-muted', className)}>{children}</span>
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-raised', className)} />
}

export function EmptyState({ icon, title, hint, action }: { icon?: ReactNode; title: ReactNode; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-4 py-16 text-center">
      <div className="mb-3 rounded-full bg-raised p-3 text-gold [&_svg]:size-6">{icon ?? <CircleDashed />}</div>
      <h3 className="font-semibold">{title}</h3>
      {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
