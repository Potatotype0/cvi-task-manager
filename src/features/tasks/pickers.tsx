import { Check, Search } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Avatar, AvatarStack, PriorityPill, StatusPill } from '@/components/ui/bits'
import { Popover } from '@/components/ui/menu'
import { usePeople } from '@/features/people/api'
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
            ? (multiple ? <AvatarStack people={value.map((id) => byId.get(id))} /> : (
                <span className="inline-flex items-center gap-1.5"><Avatar person={byId.get(value[0])} size={20} />{byId.get(value[0])?.full_name}</span>))
            : <span className="text-muted">{placeholder ?? t('common.unassigned')}</span>)}
        </button>
      }>
      <div className="mb-1 flex items-center gap-1.5 border-b border-border px-2 pb-1.5">
        <Search className="size-3.5 text-muted" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('common.search')}
          className="w-full bg-transparent py-1 text-sm outline-none" />
      </div>
      <div className="scrollbar-thin max-h-64 overflow-y-auto">
        {list.map((p) => (
          <button key={p.id} className={option} onClick={() => toggle(p.id)}>
            <Avatar person={p} size={22} />
            <span className="min-w-0 flex-1 truncate">{p.full_name}</span>
            <Check className={cn('size-4 text-gold', !value.includes(p.id) && 'invisible')} />
          </button>
        ))}
      </div>
    </Popover>
  )
}

/** Everyone in the list as tap-to-choose chips (several can be chosen). Good on phones. */
export function PeopleChips({ value, onChange, people, disabled }: {
  value: string[]; onChange: (ids: string[]) => void; people: Profile[]; disabled?: boolean
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {people.map((p) => {
        const on = value.includes(p.id)
        return (
          <button key={p.id} type="button" disabled={disabled} aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== p.id) : [...value, p.id])}
            className={cn('press flex h-9 items-center gap-1.5 rounded-full pe-3 ps-1 text-[13px] disabled:opacity-60',
              on ? 'bg-fg text-bg' : 'bg-raised text-fg')}>
            <Avatar person={p} size={26} />
            <span className="bidi">{p.full_name}</span>
            {on && <Check className="size-3.5" />}
          </button>
        )
      })}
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
