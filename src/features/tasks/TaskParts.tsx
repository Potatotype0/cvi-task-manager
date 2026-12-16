/**
 * The work window's "who does what": when a task has several doers, each one's own part.
 * The giver / a manager edits them here (saved when leaving the box, the person is told);
 * everyone else reads them, and your own part is marked.
 */
import { useEffect, useState } from 'react'
import { Avatar } from '@/components/ui/bits'
import { Input } from '@/components/ui/input'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { assigneeIds, type Task } from '@/lib/types'
import { useSetParts, useTaskParts } from './partsApi'

export function TaskParts({ task, manage }: { task: Task; manage: boolean }) {
  const { t } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const doers = assigneeIds(task)
  const { data: saved = {} } = useTaskParts(task.id)
  const setParts = useSetParts()
  const [draft, setDraft] = useState<Record<string, string>>({})
  useEffect(() => { setDraft(saved) }, [JSON.stringify(saved)]) // eslint-disable-line react-hooks/exhaustive-deps

  const any = Object.keys(saved).length > 0
  if (doers.length < 2 && !any) return null
  if (!manage && !any) return null // nothing to read, and nothing the reader may fill in

  const commit = (id: string) => {
    const v = (draft[id] ?? '').trim()
    if (v !== (saved[id] ?? '')) setParts.mutate({ taskId: task.id, parts: { [id]: v } })
  }

  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h3 className="mb-0.5 text-sm font-semibold">{t('task.parts')}</h3>
      {manage && <p className="mb-3 text-xs text-muted">{t('task.partsHint')}</p>}
      <ul className={cn('space-y-2', !manage && 'mt-2')}>
        {doers.map((id) => {
          const person = byId.get(id)
          const mine = id === me.id
          return (
            <li key={id} className={cn('flex flex-col gap-1 rounded-lg px-2.5 py-2 sm:flex-row sm:items-center sm:gap-3', mine && 'bg-raised')}>
              <span className="flex shrink-0 items-center gap-2 text-[13px] font-medium sm:w-44">
                <Avatar person={person} size={24} />
                <span className="truncate">{person?.full_name ?? '—'}</span>
                {mine && <span className="rounded-full bg-fg px-1.5 py-px text-[10px] font-semibold text-bg">{t('task.yourPart')}</span>}
              </span>
              {manage ? (
                <Input dir="auto" className="bidi h-9 flex-1" maxLength={500} value={draft[id] ?? ''} placeholder={t('task.partPlaceholder')}
                  onChange={(e) => setDraft((d) => ({ ...d, [id]: e.target.value }))} onBlur={() => commit(id)}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
              ) : (
                <p dir="auto" className={cn('bidi min-w-0 flex-1 text-sm leading-6', !saved[id] && 'text-muted')}>{saved[id] || t('task.partNone')}</p>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
