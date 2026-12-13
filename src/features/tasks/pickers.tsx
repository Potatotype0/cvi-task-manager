import { Check, Search } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Avatar, PriorityPill, StatusPill } from '@/components/ui/bits'
import { Popover } from '@/components/ui/menu'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { usePeopleGroups, type Group } from '@/features/people/teams'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { PRIORITIES, STATUSES, type Priority, type Profile, type TaskStatus } from '@/lib/types'

const option = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-raised'
const trigger = 'inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-sm hover:bg-raised disabled:pointer-events-none'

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

/** One project or none, with search by name or code (for long project lists). */
export function ProjectSearchPicker({ value, onChange, projects, placeholder, className, icon }: {
  value: string; onChange: (id: string) => void; projects: { id: string; name: string; code: string | null }[]; placeholder: string
  /** Replaces the field look of the button (e.g. a round pill). */
  className?: string
  icon?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const { t } = useT()
  const s = q.trim().toLowerCase()
  const list = projects.filter((p) => !s || p.name.toLowerCase().includes(s) || (p.code ?? '').toLowerCase().includes(s))
  const current = projects.find((p) => p.id === value)
  return (
    <Popover open={open} onOpenChange={setOpen} className="w-72 p-1"
      trigger={<button type="button" className={className ?? 'flex h-9 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-sm hover:bg-raised'}>
        {icon}<span className={cn('bidi max-w-[200px] truncate', !current && 'text-muted')}>{current?.name ?? placeholder}</span>
      </button>}>
      <div className="mb-1 flex items-center gap-1.5 border-b border-border px-2 pb-1.5">
        <Search className="size-3.5 text-muted" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('common.search')} className="w-full bg-transparent py-1 text-sm outline-none" />
      </div>
      <div className="scrollbar-thin max-h-64 overflow-y-auto">
        <button className={option} onClick={() => { onChange(''); setOpen(false) }}><span className="flex-1 text-muted">{placeholder}</span>{!value && <Check className="size-4" />}</button>
        {list.map((p) => (
          <button key={p.id} className={option} onClick={() => { onChange(p.id); setOpen(false) }}>
            <span dir="ltr" className="w-14 shrink-0 font-num text-[11px] text-muted">{p.code ?? ''}</span>
            <span className="bidi min-w-0 flex-1 truncate">{p.name}</span>
            {p.id === value && <Check className="size-4" />}
          </button>
        ))}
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
