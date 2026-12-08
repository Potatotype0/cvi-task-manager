import { Activity as ActivityIcon, X } from 'lucide-react'
import { PeoplePicker, ProjectSearchPicker } from '@/features/tasks/pickers'
import { useState } from 'react'
import { Avatar, EmptyState, Skeleton } from '@/components/ui/bits'
import { Select } from '@/components/ui/input'
import { usePeople } from '@/features/people/api'
import { useProjects } from '@/features/projects/api'
import { useOfficeActivity } from '@/features/summary/api'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { useT } from '@/i18n'
import { formatDateTime, todayISO, addDays } from '@/lib/dates'

/** Who gave what to whom, live: every change the viewer is allowed to see. */
export function ActivityPage() {
  const { t, locale } = useT()
  const { byId } = usePeople()
  const { data: projects = [] } = useProjects()
  const [userId, setUserId] = useState('')
  const [projectId, setProjectId] = useState('')
  const [days, setDays] = useState('7')
  const from = days ? `${addDays(todayISO(), -Number(days))}T00:00:00+03:00` : undefined
  const { data: rows = [], isLoading } = useOfficeActivity({ userId: userId || undefined, projectId: projectId || undefined, from })
  const panel = useTaskPanel()
  const name = (id: string | null | undefined) => byId.get(id ?? '')?.full_name ?? '—'

  const describe = (a: (typeof rows)[number]) => {
    const who = { name: name(a.actor_id), to: name(a.new_value), from: name(a.old_value) }
    const key = `activity.${a.action}`
    return t(key, { ...who, field: a.field ? t(`activity.field_${a.field}`, { defaultValue: a.field }) : '', value: a.new_value ?? '', defaultValue: a.action })
  }

  return (
    <div className="mx-auto max-w-4xl px-3 py-6 sm:px-6">
      <h1 className="mb-4 flex items-center gap-2 text-xl font-semibold"><ActivityIcon className="size-5" /> {t('activity.title')}</h1>
      <div className="mb-4 flex flex-wrap gap-2">
        {/* Search-as-you-type pickers: the office and its 66 projects are too long for plain lists. */}
        <span className="flex h-9 items-center rounded-md border border-line bg-surface px-1.5">
          <PeoplePicker multiple={false} value={userId ? [userId] : []} onChange={(ids) => setUserId(ids[0] ?? '')} placeholder={t('activity.anyone')} />
          {userId && <button onClick={() => setUserId('')} aria-label={t('common.remove')} className="px-1 text-muted hover:text-fg"><X className="size-3.5" /></button>}
        </span>
        <ProjectSearchPicker value={projectId} onChange={setProjectId} projects={projects} placeholder={t('activity.anyProject')} />
        <Select value={days} onChange={(e) => setDays(e.target.value)} className="h-9 w-auto">
          {['1', '7', '30', ''].map((d) => <option key={d} value={d}>{t(`activity.last_${d || 'all'}`)}</option>)}
        </Select>
      </div>
      {isLoading ? <Skeleton className="h-48" /> : rows.length === 0 ? <EmptyState title={t('activity.empty')} /> : (
        <ul className="divide-y divide-border rounded-xl bg-surface shadow-[0_0_0_1px_rgb(var(--line))]">
          {rows.map((a) => (
            <li key={a.id} className="flex items-start gap-3 px-4 py-2.5">
              <Avatar person={byId.get(a.actor_id ?? '')} size={26} />
              <div className="min-w-0 flex-1 text-sm">
                <span>{describe(a)}</span>
                {a.task_id && a.tasks && (
                  <button onClick={() => panel.open(a.task_id!)} className="bidi block truncate text-start text-[13px] text-muted hover:text-fg hover:underline">{a.tasks.title}</button>
                )}
              </div>
              <span className="shrink-0 font-num text-xs text-muted">{formatDateTime(a.created_at, locale)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
