/**
 * The phone's own pieces (design "القائمة", 2026-12-26): a page title, day headings, a line per task with
 * one button at most, tabs, a search box and a sheet that rises from the bottom above the keyboard.
 * Only looks live here; what may be done, and by whom, is decided by the same hooks the computer uses.
 */
import * as D from '@radix-ui/react-dialog'
import { ChevronLeft, Search, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { TaskUnread } from '@/features/comments/unread'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { daysBetween, dueLabel, isPastDue, TIME_ZONE, todayISO } from '@/lib/dates'
import type { Task } from '@/lib/types'
import { useNow } from '@/lib/useNow'
import { useFold } from '@/lib/viewport'

export type Tone = 'late' | 'wait' | 'strong'
const toneText = (tone?: Tone) => (tone === 'late' ? 'text-accent-ink' : tone === 'wait' ? 'text-info' : tone === 'strong' ? 'text-fg' : 'text-muted')

/** Page padding: every phone screen uses the same edges. */
export const PAGE = 'px-5 pb-8'

export function Top({ title, right, children }: { title: ReactNode; right?: ReactNode; children?: ReactNode }) {
  return (
    <div className="px-5 pb-2 pt-[calc(20px+var(--sat))]">
      <div className="flex min-h-12 items-center justify-between gap-3">
        <h1 className="min-w-0 text-[28px] font-bold leading-[1.4]"><bdi>{title}</bdi></h1>
        {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
      </div>
      {children}
    </div>
  )
}

export const squareBtn = 'press grid size-12 shrink-0 place-items-center rounded-xl bg-chip text-fg [&_svg]:size-[22px]'

export function SearchLink() {
  const { t } = useT()
  return <Link to="/tasks?search=1" aria-label={t('common.search')} className={squareBtn}><Search /></Link>
}

export function Head({ children, tone, id }: { children: ReactNode; tone?: Tone; id?: string }) {
  return <h2 id={id} className={cn('scroll-mt-4 pb-0.5 pt-6 text-[19px] font-bold leading-[1.6]', tone ? toneText(tone) : 'text-fg')}>{children}</h2>
}

/** One line of a list. `unread`: the task's id, for its red number. `end` is a short word (when it is due) or a button. */
export function Line({ title, sub, end, tone, onOpen, to, unread, action }: {
  title: ReactNode; sub?: ReactNode; end?: ReactNode; tone?: Tone; onOpen?: () => void; to?: string; unread?: string; action?: ReactNode
}) {
  // Open Fold: the task shown beside the list is marked in it.
  const [params] = useSearchParams()
  const shown = useFold() && !!unread && params.get('task') === unread
  const inner = (
    <>
      <span className="flex min-w-0 items-center gap-2">
        {unread && <TaskUnread taskId={unread} />}
        <span className="line-clamp-2 min-w-0 text-base font-semibold leading-[1.55]"><bdi>{title}</bdi></span>
      </span>
      {sub && <span className="block truncate text-[13px] leading-5 text-muted"><bdi>{sub}</bdi></span>}
    </>
  )
  const cls = 'min-w-0 flex-1 py-2.5 text-start'
  return (
    <li aria-current={shown || undefined} className={cn('flex min-h-[66px] items-center gap-3 border-b border-border', shown && '-mx-3 rounded-xl border-transparent bg-chip px-3')}>
      {to ? <Link to={to} className={cls}>{inner}</Link> : <button type="button" onClick={onOpen} className={cls}>{inner}</button>}
      {action ?? (end && <span className={cn('shrink-0 text-sm font-semibold tabular-nums', toneText(tone))}>{end}</span>)}
    </li>
  )
}

/** When a task is due, in a word or two; late work says by how much. */
export function useWhen() {
  const { t, locale } = useT()
  const now = useNow()
  return (x: Pick<Task, 'due_at' | 'due_date' | 'status'>): { text: string; tone?: Tone } => {
    if (!x.due_date) return { text: '' }
    const today = todayISO()
    if (x.status !== 'done' && isPastDue(x, now)) return { text: t('phone.lateBy', { count: Math.max(0, daysBetween(x.due_date, today)) }), tone: 'late' }
    if (x.due_date === today && x.due_at) {
      return { text: new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE }).format(new Date(x.due_at)), tone: 'strong' }
    }
    return { text: dueLabel(x.due_date, locale, today) }
  }
}

export function Segments<K extends string>({ items, value, onChange }: { items: { key: K; label: ReactNode }[]; value: K; onChange: (k: K) => void }) {
  return (
    <div role="tablist" className="scrollbar-thin flex gap-1 overflow-x-auto rounded-[13px] bg-chip p-1">
      {items.map((x) => (
        <button key={x.key} type="button" role="tab" aria-selected={x.key === value} onClick={() => onChange(x.key)}
          className={cn('min-h-12 flex-1 whitespace-nowrap rounded-[10px] px-3 text-[15px] tabular-nums', x.key === value ? 'bg-fg font-semibold text-bg' : 'font-medium text-fg')}>
          {x.label}
        </button>
      ))}
    </div>
  )
}

export function SearchField({ value, onChange, label, autoFocus }: { value: string; onChange: (v: string) => void; label: string; autoFocus?: boolean }) {
  const { t } = useT()
  return (
    <label className="flex h-[52px] items-center gap-2.5 rounded-xl border border-subtle bg-surface px-3.5 text-muted focus-within:border-fg">
      <Search className="size-[22px] shrink-0" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} autoFocus={autoFocus} enterKeyHint="search"
        className="min-w-0 flex-1 bg-transparent text-base text-fg outline-none" />
      {value && <button type="button" onClick={() => onChange('')} aria-label={t('phone.clear')} className="-me-2 grid size-11 place-items-center"><X className="size-5" /></button>}
    </label>
  )
}

const kinds = {
  ink: 'bg-fg text-bg border-fg', line: 'bg-surface text-fg border-subtle', blue: 'bg-info text-white border-info dark:text-bg',
  /** On the dark card. */
  light: 'bg-bg text-fg border-bg',
}
/** The phone's button: 46 px in a list, 54 px (big) at the bottom of a screen. */
export function Act({ kind = 'ink', big, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: keyof typeof kinds; big?: boolean }) {
  return (
    <button type="button" {...p} className={cn('press inline-flex shrink-0 items-center justify-center gap-2 rounded-[10px] border font-semibold disabled:opacity-45 [&_svg]:size-[19px] [&_svg]:shrink-0',
      big ? 'min-h-[54px] px-4 text-[17px]' : 'min-h-[46px] px-4 text-[15px]', kinds[kind], className)} />
  )
}

/** A line that leads somewhere, or shows a setting. */
export function MenuLine({ icon, label, value, danger, to, onClick }: { icon?: ReactNode; label: ReactNode; value?: ReactNode; danger?: boolean; to?: string; onClick?: () => void }) {
  const cls = cn('flex min-h-14 w-full items-center gap-3 border-b border-border text-start text-base font-medium [&>svg]:size-[21px] [&>svg]:shrink-0', danger && 'text-accent-ink')
  const inner = <>{icon}<span className="min-w-0 flex-1">{label}</span>{value !== undefined && <span className="max-w-[55%] truncate text-sm font-normal tabular-nums text-muted">{value}</span>}
    {!danger && <ChevronLeft className="!size-[18px] text-subtle ltr:rotate-180" />}</>
  return to ? <Link to={to} className={cls}>{inner}</Link> : <button type="button" onClick={onClick} className={cls}>{inner}</button>
}

/** Rises from the bottom, and stays above the keyboard (lib/viewport.ts). */
export function BottomSheet({ open, onOpenChange, title, sub, children, footer }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; sub?: ReactNode; children: ReactNode; footer?: ReactNode
}) {
  const { t } = useT()
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/45 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        {/* The keyboard should come when a box is tapped, not cover the sheet as it opens. */}
        <D.Content onOpenAutoFocus={(e) => e.preventDefault()}
          className="safe-x fixed inset-x-0 bottom-[var(--kb,0px)] z-50 mx-auto flex max-h-[calc(var(--vvh,100dvh)-28px)] max-w-[560px] flex-col rounded-t-[20px] bg-surface outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom-10 data-[state=open]:fade-in-0 motion-reduce:!animate-none">
          <div className="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-5">
            <div className="min-w-0">
              <D.Title className="text-xl font-bold leading-[1.5]">{title}</D.Title>
              <D.Description className={cn('text-sm leading-[1.6] text-muted', !sub && 'sr-only')}><bdi>{sub ?? title}</bdi></D.Description>
            </div>
            <D.Close aria-label={t('common.close')} className="grid size-11 shrink-0 place-items-center rounded-xl bg-chip"><X className="size-[22px]" /></D.Close>
          </div>
          <div className={cn('scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5', footer ? 'pb-4' : 'pb-[calc(16px+var(--sab))]')}>{children}</div>
          {footer && <div className="flex shrink-0 flex-col gap-2 border-t border-border px-5 pb-[calc(16px+var(--sab))] pt-3">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
