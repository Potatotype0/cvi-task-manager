import { AtSign, CalendarDays, Flag, Hash, Loader2, Plus } from 'lucide-react'
import { forwardRef, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useProjects } from '@/features/projects/api'
import { useT } from '@/i18n'
import { dueLabel } from '@/lib/dates'
import { canAssignOthers } from '@/lib/permissions'
import { useCreateTask } from './api'
import { parseQuickAdd } from './parseQuickAdd'
import { useTaskPanel } from './TaskPanel'
import { NewTaskDialog } from './NewTaskDialog'

/** Type a task in one line: "render lobby @karrar #imam بكرة !عاجل" and press Enter. */
export const QuickAdd = forwardRef<HTMLInputElement>(function QuickAdd(_, ref) {
  const { t, locale } = useT()
  const me = useMe()
  const { active } = usePeople()
  const { data: projects = [] } = useProjects()
  const create = useCreateTask()
  const panel = useTaskPanel()
  const [text, setText] = useState('')
  const [full, setFull] = useState(false)
  // The @ # ! hints show only while the box is in use.
  const [focused, setFocused] = useState(false)
  const assignOthers = canAssignOthers(me)
  const usable = projects.filter((p) => !p.archived_at)

  const parsed = useMemo(
    () => parseQuickAdd(text, assignOthers ? active : active.filter((p) => p.id === me.id), usable),
    [text, active, usable, assignOthers, me.id],
  )

  const submit = () => {
    if (!parsed.title) return
    const assignees = parsed.assignees.length ? parsed.assignees.map((p) => p.id) : [me.id]
    const forMeOnly = assignees.length === 1 && assignees[0] === me.id
    create.mutate({
      title: parsed.title, project_id: parsed.project?.id ?? null, priority: parsed.priority ?? 'medium',
      due_date: parsed.due, assignees,
      // A to-do for myself needs no approval; work for someone else does.
      approval_required: !forMeOnly, reviewer_id: forMeOnly ? null : me.id,
    }, {
      onSuccess: (task) => {
        setText('')
        toast.success(t('task.created'), { action: { label: t('common.open'), onClick: () => panel.open(task.id) } })
      },
    })
  }

  const chip = 'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs'
  const hasTokens = parsed.assignees.length || parsed.project || parsed.priority || parsed.due

  return (
    <section className="flex flex-col gap-2.5">
      <div className="card flex min-h-[52px] items-center gap-3 rounded-xl py-1.5 pe-1.5 ps-3.5">
        <button type="button" onClick={() => setFull(true)} title={t('task.new')} aria-label={t('task.new')}
          className="press flex size-9 shrink-0 items-center justify-center rounded-md bg-sand hover:bg-line"><Plus className="size-[18px]" /></button>
        <label className="min-w-0 flex-1">
          <span className="sr-only">{t('quick.label')}</span>
          <input ref={ref} value={text} dir="auto" onChange={(e) => setText(e.target.value)}
            onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
            onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') (e.target as HTMLInputElement).blur() }}
            placeholder={t('quick.placeholder')}
            className="bidi w-full bg-transparent text-[15px] outline-none" />
        </label>
        <span className="kbd hidden sm:inline" dir="ltr">N</span>
        <button onClick={submit} disabled={!parsed.title || create.isPending}
          className="press flex h-10 shrink-0 items-center gap-2 rounded-md bg-fg px-4 text-sm font-medium text-bg hover:bg-fg/85 disabled:opacity-40">
          {create.isPending && <Loader2 className="size-4 animate-spin" />}
          {t('common.add')}
        </button>
      </div>

      {(hasTokens || focused) && <div className="flex flex-wrap items-center gap-2 px-1.5">
        {hasTokens ? (
          <>
            <span className="text-xs text-muted">{t('quick.understood')}</span>
            {parsed.assignees.map((p) => <span key={p.id} className={`${chip} bg-fg text-bg`}><AtSign className="size-3.5" />{p.full_name}</span>)}
            {parsed.project && <span className={`${chip} bg-sand`}><Hash className="size-3.5" /><span className="bidi">{parsed.project.name}</span></span>}
            {parsed.due && <span className={`${chip} bg-sand`}><CalendarDays className="size-3.5" />{dueLabel(parsed.due, locale)}</span>}
            {parsed.priority && <span className={`${chip} ${parsed.priority === 'urgent' ? 'bg-accent-soft text-accent-ink' : 'bg-sand'}`}><Flag className="size-3.5" />{t(`priority.${parsed.priority}`)}</span>}
          </>
        ) : (
          <>
            <span className="text-xs text-muted">{t('quick.hint')}</span>
            {(['person', 'project', 'priority', 'date'] as const).map((k) => (
              <span key={k} className={`${chip} bg-chip text-muted`}>
                <b className="font-num font-bold text-fg" dir="ltr">{{ person: '@', project: '#', priority: '!', date: '' }[k]}</b>
                {t(`quick.${k}`)}
              </span>
            ))}
          </>
        )}
      </div>}
      <NewTaskDialog open={full} onOpenChange={setFull} />
    </section>
  )
})
