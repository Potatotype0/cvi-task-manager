/** Phone, "المهام": mine, the ones I follow, and everything finished, with one search over them. */
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { EmptyState, Skeleton } from '@/components/ui/bits'
import { Select } from '@/components/ui/input'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useProjects } from '@/features/projects/api'
import { useDoneTasks, useTasks } from '@/features/tasks/api'
import { buildViews } from '@/features/tasks/myTasksViews'
import { ProjectSearchPicker } from '@/features/tasks/pickers'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { useT } from '@/i18n'
import { dueBucket, isPastDue, TIME_ZONE, todayISO, type DueBucket } from '@/lib/dates'
import { assigneeIds, taskKey, type Task } from '@/lib/types'
import { useNow } from '@/lib/useNow'
import { Head, Line, PAGE, SearchField, Segments, Top, useWhen } from './parts'

type Seg = 'mine' | 'follow' | 'done'
const ORDER: DueBucket[] = ['overdue', 'today', 'week', 'later', 'none']
const HEAD: Record<DueBucket, string> = { overdue: 'home.late', today: 'home.today', week: 'home.restOfWeek', later: 'home.later', none: 'phone.noDate' }

export function PhoneTasks() {
  const { t, locale } = useT()
  const me = useMe()
  const panel = useTaskPanel()
  const [params, setParams] = useSearchParams()
  const seg = (['mine', 'follow', 'done'] as const).find((s) => s === params.get('view')) ?? 'mine'
  const [q, setQ] = useState('')
  const [person, setPerson] = useState('')
  const [project, setProject] = useState('')
  const { data: tasks = [], isLoading } = useTasks()
  const { data: projects = [] } = useProjects()
  const { byId, active } = usePeople()
  const when = useWhen()
  const now = useNow()
  const today = todayISO()
  const names = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  const { views, counts } = useMemo(() => buildViews(tasks, me.id), [tasks, me.id])

  const s = q.trim().toLowerCase()
  const hit = (x: Task) => !s || x.title.toLowerCase().includes(s) || taskKey(x).toLowerCase().includes(s) || !!names.get(x.project_id ?? '')?.toLowerCase().includes(s)
  const proj = (x: Task) => (x.project_id ? names.get(x.project_id) : null) ?? t('task.noProject')
  const doers = (x: Task) => assigneeIds(x).map((id) => byId.get(id)?.full_name).filter(Boolean).join(t('phone.comma')) || t('common.unassigned')

  const open = seg === 'done' ? [] : views[seg].filter((x) => x.status !== 'done' && hit(x))
  const waiting = open.filter((x) => x.status === 'in_review')
  const groups = ORDER.map((b) => ({ b, list: open.filter((x) => x.status !== 'in_review' && dueBucket(x.due_date, today, isPastDue(x, now)) === b)
    .sort((a, c) => (a.due_at ?? a.due_date ?? '9').localeCompare(c.due_at ?? c.due_date ?? '9')) })).filter((g) => g.list.length)
  const row = (x: Task) => { const w = when(x); return <Line key={x.id} title={x.title} sub={seg === 'mine' ? proj(x) : doers(x)} end={w.text} tone={w.tone} unread={x.id} onOpen={() => panel.open(x.id)} /> }

  return (
    <>
      <Top title={t('phone.tasks')}>
        <div className="mt-1.5 flex flex-col gap-2.5">
          <SearchField value={q} onChange={setQ} label={t('phone.searchTasks')} autoFocus={params.get('search') === '1'} />
          <Segments<Seg> value={seg} onChange={(k) => setParams((p) => { p.set('view', k); p.delete('search'); return p }, { replace: true })}
            items={[{ key: 'mine', label: <>{t('myTasks.view.mine')} {counts.mine || ''}</> }, { key: 'follow', label: <>{t('myTasks.view.follow')} {counts.follow || ''}</> }, { key: 'done', label: t('nav.done') }]} />
          {seg === 'done' && (
            <div className="grid grid-cols-2 gap-2">
              <Select value={person} onChange={(e) => setPerson(e.target.value)} aria-label={t('done.everyone')} className="h-12">
                <option value="">{t('done.everyone')}</option>
                {active.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </Select>
              <div className="min-w-0 [&>button]:h-12"><ProjectSearchPicker value={project} onChange={setProject} projects={projects.filter((p) => !p.deleted_at)} placeholder={t('done.allProjects')} extra={[{ id: 'none', name: t('task.noProject') }]} /></div>
            </div>
          )}
        </div>
      </Top>
      <div className={PAGE}>
        {seg === 'done' ? <DoneList hit={hit} person={person} project={project} sub={doers} locale={locale} onOpen={panel.open} />
          : isLoading ? <Skeleton className="mt-4 h-48" />
          : open.length === 0 ? <EmptyState title={t(s ? 'myTasks.noMatch' : 'myTasks.emptyTitle')} />
          : <>
            {groups.map((g) => <section key={g.b}><Head tone={g.b === 'overdue' ? 'late' : undefined}>{t(HEAD[g.b])}</Head><ul>{g.list.map(row)}</ul></section>)}
            {waiting.length > 0 && <section><Head tone="wait">{t('daily.toApprove')}</Head><ul>{waiting.map((x) => <Line key={x.id} title={x.title} sub={seg === 'mine' ? proj(x) : doers(x)} unread={x.id} onOpen={() => panel.open(x.id)} />)}</ul></section>}
          </>}
      </div>
    </>
  )
}

/** Loaded only when asked for: up to a thousand finished tasks, by month. */
function DoneList({ hit, person, project, sub, locale, onOpen }: { hit: (x: Task) => boolean; person: string; project: string; sub: (x: Task) => string; locale: 'ar' | 'en'; onOpen: (id: string) => void }) {
  const { t } = useT()
  const { data = [], isLoading } = useDoneTasks()
  const [shown, setShown] = useState(60)
  const lang = locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
  const list = data.filter((x) => hit(x) && (!person || assigneeIds(x).includes(person)) && (!project || (project === 'none' ? !x.project_id : x.project_id === project)))
  const month = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: TIME_ZONE })
  const day = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', timeZone: TIME_ZONE })
  const groups: [string, Task[]][] = []
  for (const x of list.slice(0, shown)) {
    const k = x.completed_at ? month.format(new Date(x.completed_at)) : '—'
    if (groups[groups.length - 1]?.[0] !== k) groups.push([k, []])
    groups[groups.length - 1][1].push(x)
  }
  if (isLoading) return <Skeleton className="mt-4 h-48" />
  if (!list.length) return <EmptyState title={t('done.empty')} />
  return (
    <>
      {groups.map(([k, items], i) => <section key={`${k}${i}`}><Head>{k}</Head><ul>{items.map((x) => <Line key={x.id} title={x.title} sub={sub(x)} end={x.completed_at ? day.format(new Date(x.completed_at)) : ''} onOpen={() => onOpen(x.id)} />)}</ul></section>)}
      {list.length > shown && <button type="button" onClick={() => setShown((n) => n + 100)} className="press mt-4 h-12 w-full rounded-xl bg-chip text-[15px] font-semibold">{t('phone.showMore')}</button>}
    </>
  )
}
