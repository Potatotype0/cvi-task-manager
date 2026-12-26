import { ArrowDown01, ArrowDown10, Check, ChevronDown, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Avatar, PriorityPill, StatusPill } from '@/components/ui/bits'
import { Popover } from '@/components/ui/menu'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { usePeopleGroups, type Group } from '@/features/people/teams'
import { findProjects, sortProjects, useProjectDir } from '@/features/projects/projectOrder'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { PRIORITIES, STATUSES, type Priority, type Profile, type TaskStatus } from '@/lib/types'

const option = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-raised'
const trigger = 'inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-sm [@media(pointer:coarse)]:min-h-10 hover:bg-raised disabled:pointer-events-none'

function Choice<T extends string>({ value, options, render, onChange, disabled, label }: {
  value: T; options: T[]; render: (v: T) => ReactNode; onChange: (v: T) => void; disabled?: boolean; label?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen} className="w-48 p-1"
      trigger={<button aria-label={label} disabled={disabled} className={trigger}>{render(value)}</button>}>
      {options.map((o) => (
        <button key={o} className={option} onClick={() => { onChange(o); setOpen(false) }}>
          <span className="flex-1">{render(o)}</span>
          {o === value && <Check className="size-4 text-gold" />}
        </button>
      ))}
    </Popover>
  )
}

export function StatusPicker(p: { value: TaskStatus; onChange: (v: TaskStatus) => void; disabled?: boolean }) {
  return <Choice {...p} options={STATUSES} render={(s) => <StatusPill status={s} />} />
}

export function PriorityPicker(p: { value: Priority; onChange: (v: Priority) => void; disabled?: boolean }) {
  return <Choice {...p} options={PRIORITIES} render={(s) => <PriorityPill priority={s} />} />
}

/** A small title over a section of people ("فريقي", "المدراء"). Hidden when the list is not split. */
export function GroupHead({ group, className }: { group: Group<unknown>; className?: string }) {
  const { t } = useT()
  if (group.key === 'all') return null
  return <div className={cn('px-2 pb-1 pt-2 text-[11px] font-semibold text-muted', className)}>{t(`team.group_${group.key}`)}</div>
}

/** Pick one or many people, with search. */
export function PeoplePicker({ value, onChange, multiple = true, disabled, filter, placeholder, children }: {
  value: string[]
  onChange: (ids: string[]) => void
  multiple?: boolean
  disabled?: boolean
  filter?: (p: Profile) => boolean
  placeholder?: ReactNode
  children?: ReactNode
}) {
  const { t } = useT()
  const { active, byId } = usePeople()
  const me = useMe()
  const groups = usePeopleGroups()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return active
      .filter((p) => (filter ? filter(p) : true))
      .filter((p) => !s || p.full_name.toLowerCase().includes(s) || p.username.includes(s))
  }, [active, q, filter])

  const toggle = (id: string) => {
    if (!multiple) { onChange(value[0] === id ? [] : [id]); setOpen(false); return }
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])
  }

  return (
    <Popover open={open} onOpenChange={setOpen} className="w-64 p-1"
      trigger={
        <button disabled={disabled} className={trigger}>
          {children ?? (value.length
            ? (multiple ? (
                // Everyone on it, one per line: face and full name (initials alone were hard to read).
                <span className="flex flex-col items-end gap-1 py-0.5">
                  {value.map((id) => byId.get(id)).filter(Boolean).map((p) => (
                    <span key={p!.id} className="inline-flex max-w-full items-center gap-2">
                      {p!.id === me.id && <span className="text-xs text-muted">{t('common.you')}</span>}
                      <span className="bidi truncate">{p!.full_name}</span>
                      <Avatar person={p} size={24} />
                    </span>
                  ))}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5"><Avatar person={byId.get(value[0])} size={20} />{byId.get(value[0])?.full_name}</span>))
            : <span className="text-muted">{placeholder ?? t('common.unassigned')}</span>)}
        </button>
      }>
      <div className="mb-1 flex items-center gap-1.5 border-b border-border px-2 pb-1.5">
        <Search className="size-3.5 text-muted" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('common.search')}
          className="w-full bg-transparent py-1 text-sm outline-none" />
      </div>
      <div className="scrollbar-thin max-h-72 overflow-y-auto">
        {groups(list).map((g) => (
          <div key={g.key}>
            <GroupHead group={g} />
            {g.people.map((p) => (
              <button key={p.id} className={option} onClick={() => toggle(p.id)}>
                <Avatar person={p} size={22} />
                <span className="min-w-0 flex-1 truncate">{p.full_name}</span>
                <Check className={cn('size-4 text-gold', !value.includes(p.id) && 'invisible')} />
              </button>
            ))}
          </div>
        ))}
      </div>
    </Popover>
  )
}

interface PickItem { id: string; name: string; code?: string | null; client_name?: string | null }

/** "069-RES-AVL" with the number standing out. Always left to right, also in Arabic. */
function ProjectCode({ code, className }: { code: string; className?: string }) {
  const n = /^\d+/.exec(code)?.[0] ?? ''
  return <span dir="ltr" className={cn('shrink-0 text-start font-num text-[11.5px] text-muted', className)}><b className="font-semibold text-fg">{n}</b>{code.slice(n.length)}</span>
}

/** Turns the project order round: small numbers first, or large numbers first. */
export function ProjectDirButton({ className }: { className?: string }) {
  const { t } = useT()
  const [dir, flip] = useProjectDir()
  return (
    <button type="button" onClick={flip} title={t('projects.sortNumberHint')} className={className}>
      {dir === 'asc' ? <ArrowDown01 className="size-4" /> : <ArrowDown10 className="size-4" />}{t(dir === 'asc' ? 'projects.numberAsc' : 'projects.numberDesc')}
    </button>
  )
}

/** One project or none: search by number, code, name or client; ordered by number, up or down. */
export function ProjectSearchPicker({ value, onChange, projects, placeholder, className, icon, disabled, label, extra = [], more }: {
  value: string; onChange: (id: string) => void; projects: (PickItem & { code: string | null })[]; placeholder: string
  /** Replaces the field look of the button (e.g. a round pill). */
  className?: string
  icon?: ReactNode
  disabled?: boolean
  label?: string
  /** Other choices above the projects, e.g. "No project" in a filter. */
  extra?: PickItem[]
  /** A second section under the projects, e.g. the companies. */
  more?: { title: string; items: PickItem[] }
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const { t } = useT()
  const [dir] = useProjectDir()
  const list = useRef<HTMLDivElement>(null)

  const found = useMemo(() => findProjects(sortProjects(projects, dir), q), [projects, dir, q])
  const others = useMemo(() => findProjects((more?.items ?? []).map((x) => ({ ...x, code: null })), q), [more, q])
  // One flat list, so the arrow keys walk over everything on screen.
  const top: PickItem[] = q.trim() ? [] : [{ id: '', name: placeholder }, ...extra]
  const rows: PickItem[] = [...top, ...found, ...others]
  const current = [...extra, ...projects, ...(more?.items ?? [])].find((p) => p.id === value)

  const toggle = (o: boolean) => {
    setOpen(o)
    if (o) { setQ(''); setHi(Math.max(0, [{ id: '' }, ...extra, ...sortProjects(projects, dir), ...(more?.items ?? [])].findIndex((r) => r.id === value))) }
  }
  const pick = (id: string) => { onChange(id); setOpen(false) }
  // Keep the marked row in sight: on opening (the chosen project) and with the arrow keys.
  useEffect(() => {
    if (!open) return
    const f = requestAnimationFrame(() => list.current?.querySelector('[data-hi=true]')?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(f)
  }, [open, hi, q, dir])

  const row = (p: PickItem, i: number) => (
    <button key={p.id || '(empty)'} type="button" role="option" aria-selected={p.id === value} data-hi={i === hi} onClick={() => pick(p.id)} onMouseMove={() => i !== hi && setHi(i)}
      className={cn('flex min-h-10 w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-start text-sm', i === hi && 'bg-raised', p.id === value && 'font-semibold')}>
      {p.code && <ProjectCode code={p.code} className="w-[92px]" />}
      <span className={cn('bidi min-w-0 break-words leading-5', i < top.length && 'text-muted')}>{p.name}</span>
      {/* The name stays beside its number; a stretched name would jump to the far side in English. */}
      <span className="flex-1" />
      {p.id === value && <Check className="size-4 shrink-0" />}
    </button>
  )

  return (
    <Popover open={open} onOpenChange={toggle} modal className="w-[max(var(--radix-popover-trigger-width),20rem)] max-w-[calc(100vw-16px)] p-1"
      // On a phone the keyboard would cover the list, so it opens only when the search is tapped.
      onOpenAutoFocus={(e) => { if (window.matchMedia('(pointer: coarse)').matches) e.preventDefault() }}
      trigger={<button type="button" disabled={disabled} aria-label={`${label ?? placeholder}${current ? `: ${current.name}` : ''}`}
        className={className ?? 'flex h-10 w-full items-center gap-2 rounded-md border border-line bg-surface px-3 text-start text-sm transition-colors hover:border-subtle disabled:opacity-50'}>
        {icon}
        {!className && current?.code && <ProjectCode code={current.code} />}
        <span className={cn('bidi truncate', className ? 'max-w-[200px]' : 'min-w-0', !current && 'text-muted')}>{current?.name ?? placeholder}</span>
        {!className && <ChevronDown className="ms-auto size-4 shrink-0 text-muted" />}
      </button>}>
      <div className="mb-1 flex items-center gap-1.5 border-b border-border px-2 pb-1">
        <Search className="size-4 shrink-0 text-muted" />
        <input value={q} dir="auto" onChange={(e) => { setQ(e.target.value); setHi(0) }} placeholder={t('projects.search')} aria-label={t('projects.search')}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.min(rows.length - 1, Math.max(0, h + (e.key === 'ArrowDown' ? 1 : -1)))) }
            else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (rows[hi]) pick(rows[hi].id) }
          }}
          className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none focus-visible:ring-0" />
        <ProjectDirButton className="press flex h-8 shrink-0 items-center gap-1 rounded-md bg-chip px-2 text-xs font-medium hover:bg-raised" />
      </div>
      <div ref={list} role="listbox" className="scrollbar-thin max-h-[min(360px,calc(var(--radix-popover-content-available-height)-60px))] overflow-y-auto overscroll-contain">
        {rows.length === 0 && <p className="px-2 py-4 text-center text-sm text-muted">{t('projects.noneFound')}</p>}
        {[...top, ...found].map(row)}
        {others.length > 0 && <div className="mt-1 border-t border-border px-2 pb-1 pt-2 text-[11px] font-semibold text-muted">{more!.title}</div>}
        {others.map((p, i) => row(p, top.length + found.length + i))}
      </div>
    </Popover>
  )
}

/** Everyone in the list as tap-to-choose chips (several can be chosen). Good on phones. */
export function PeopleChips({ value, onChange, people, disabled, meta }: {
  value: string[]; onChange: (ids: string[]) => void; people: Profile[]; disabled?: boolean
  /** A small second line under each name, e.g. how busy the person is. */
  meta?: (id: string) => ReactNode
}) {
  const groups = usePeopleGroups()
  const sections = groups(people)
  return (
    <div className="flex flex-col gap-1">
      {sections.map((g) => (
        <div key={g.key}>
          {sections.length > 1 && <GroupHead group={g} className="px-0 pt-1" />}
          <div className="flex flex-wrap gap-1.5">
      {g.people.map((p) => {
        const on = value.includes(p.id)
        return (
          <button key={p.id} type="button" disabled={disabled} aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== p.id) : [...value, p.id])}
            className={cn('press flex items-center gap-1.5 rounded-md px-3 text-sm disabled:opacity-60', meta ? 'min-h-11 py-1' : 'h-9',
              on ? 'bg-fg text-bg' : 'bg-raised text-fg')}>
            {meta ? (
              <span className="flex flex-col items-start leading-tight">
                <span className="bidi">{p.full_name}</span>
                <span className={cn('text-[11px]', on ? 'opacity-80 [&_*]:!text-bg' : 'text-muted')}>{meta(p.id)}</span>
              </span>
            ) : <span className="bidi">{p.full_name}</span>}
            {on && <Check className="size-4" />}
          </button>
        )
      })}
          </div>
        </div>
      ))}
    </div>
  )
}

/** A date chip that opens the native date picker. */
export function DateInput({ value, onChange, disabled, className }: { value: string | null; onChange: (v: string | null) => void; disabled?: boolean; className?: string }) {
  return (
    <input
      type="date"
      value={value ?? ''}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value || null)}
      className={cn('h-8 rounded border border-transparent bg-transparent px-1.5 text-sm hover:border-border focus:border-gold/70 disabled:opacity-70', !value && 'text-muted', className)}
    />
  )
}
