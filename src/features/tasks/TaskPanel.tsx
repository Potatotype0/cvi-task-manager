import * as Tabs from '@radix-ui/react-tabs'
import { Check, CheckCircle2, Link2, Loader2, MoreHorizontal, Plus, Send, Trash2, Undo2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Avatar, STATUS_ICON } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Sheet, SheetClose } from '@/components/ui/dialog'
import { Menu, MenuItem } from '@/components/ui/menu'
import { useMe } from '@/features/auth/AuthProvider'
import { CommentThread } from '@/features/comments/CommentThread'
import { usePeople } from '@/features/people/api'
import { usePhases, useProject, useProjects } from '@/features/projects/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/dates'
import { canAssignOthers, canManageTask, canReview } from '@/lib/permissions'
import { assigneeIds, taskKey, type Activity, type Task } from '@/lib/types'
import { useActivity, useCreateTask, useReview, useReviews, useSetAssignees, useSubtasks, useTask, useUpdateTask } from './api'
import { Checklist } from './Checklist'
import { Files } from './Files'
import { DateInput, PeoplePicker, PriorityPicker, StatusPicker } from './pickers'
import { RichText } from './RichText'

/** Open a task in the side panel from anywhere (?task=<id>). */
export function useTaskPanel() {
  const [params, setParams] = useSearchParams()
  return {
    openId: params.get('task'),
    open: (id: string) => setParams((p) => { p.set('task', id); return p }),
    close: () => setParams((p) => { p.delete('task'); return p }),
  }
}

export function TaskPanelHost() {
  const { openId, close } = useTaskPanel()
  const { t } = useT()
  return (
    <Sheet open={!!openId} onOpenChange={(o) => !o && close()} title={t('task.title')}>
      {openId && <TaskPanel id={openId} />}
    </Sheet>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <div className="py-1.5 text-xs text-muted">{label}</div>
      <div className="min-w-0">{children}</div>
    </>
  )
}

function TaskPanel({ id }: { id: string }) {
  const { t, locale, pick } = useT()
  const me = useMe()
  const { data: task, isLoading } = useTask(id)
  const { data: project } = useProject(task?.project_id ?? undefined)
  const { byId } = usePeople()
  const update = useUpdateTask()
  const setAssignees = useSetAssignees()
  const { open } = useTaskPanel()
  const [title, setTitle] = useState('')
  useEffect(() => { if (task) setTitle(task.title) }, [task?.title]) // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <div className="flex flex-1 items-center justify-center"><Loader2 className="size-6 animate-spin text-muted" /></div>
  if (!task) return <div className="p-6 text-muted">{t('errors.notAllowed')}</div>

  const manage = canManageTask(me, task, project)
  const review = canReview(me, task, project)
  const assignees = assigneeIds(task)
  const isAssignee = assignees.includes(me.id)
  const canWork = manage || isAssignee || task.reviewer_id === me.id
  const patch = (p: Partial<Task>) => update.mutate({ id: task.id, patch: p })

  const changeAssignees = (ids: string[]) => setAssignees.mutate({
    taskId: task.id, add: ids.filter((x) => !assignees.includes(x)), remove: assignees.filter((x) => !ids.includes(x)),
  })
  const copyLink = () => {
    navigator.clipboard.writeText(`${location.origin}${location.pathname}#/?task=${task.id}`)
    toast.success(t('task.linkCopied'))
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
        <span className="font-mono text-xs text-muted" dir="ltr">{taskKey(task)}</span>
        {project && <Link to={`/projects/${project.id}`} className="truncate text-xs text-muted hover:text-gold">· {project.name}</Link>}
        <div className="flex-1" />
        <Button variant="ghost" size="icon" onClick={copyLink} title={t('task.copyLink')}><Link2 /></Button>
        {manage && (
          <Menu trigger={<Button variant="ghost" size="icon"><MoreHorizontal /></Button>}>
            <MenuItem danger onSelect={() => { patch({ deleted_at: new Date().toISOString() }); toast(t('task.trashed')) }}>
              <Trash2 /> {t('common.moveToTrash')}
            </MenuItem>
          </Menu>
        )}
        <SheetClose asChild><Button variant="ghost" size="icon"><X /></Button></SheetClose>
      </div>

      <div className="scrollbar-thin flex-1 space-y-6 overflow-y-auto px-5 py-4">
        {task.parent_id && <ParentLink id={task.parent_id} onOpen={open} />}
        {manage ? (
          <textarea value={title} rows={1} dir="auto"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title.trim() && title !== task.title && patch({ title: title.trim() })}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
            className="bidi w-full resize-none bg-transparent text-xl font-semibold outline-none [field-sizing:content]" />
        ) : <h2 className="bidi text-xl font-semibold" dir="auto">{task.title}</h2>}

        <ReviewBar task={task} canReview={review} isAssignee={isAssignee || manage} reviewerName={byId.get(task.reviewer_id ?? '')?.full_name} />

        {/* Properties */}
        <div className="grid grid-cols-[110px_1fr] items-center gap-x-3">
          <Row label={t('task.status')}><StatusPicker value={task.status} onChange={(s) => patch({ status: s })} disabled={!canWork} /></Row>
          <Row label={t('task.priority')}><PriorityPicker value={task.priority} onChange={(p) => patch({ priority: p })} disabled={!manage} /></Row>
          <Row label={t('task.assignees')}>
            <PeoplePicker value={assignees} onChange={changeAssignees} disabled={!manage}
              filter={canAssignOthers(me) ? undefined : (p) => p.id === me.id} />
          </Row>
          <Row label={t('task.reviewer')}>
            <PeoplePicker multiple={false} value={task.reviewer_id ? [task.reviewer_id] : []} disabled={!manage}
              onChange={(ids) => patch({ reviewer_id: ids[0] ?? null })} filter={(p) => p.role !== 'guest'} />
          </Row>
          <Row label={t('task.approval')}>
            <label className="flex items-center gap-2 px-1.5 py-1 text-sm" title={t('task.approvalHint')}>
              <input type="checkbox" checked={task.approval_required} disabled={!manage}
                onChange={(e) => patch({ approval_required: e.target.checked })} className="accent-[hsl(var(--gold))]" />
              <span className="text-xs text-muted">{t('task.approvalHint')}</span>
            </label>
          </Row>
          <Row label={t('task.start')}><DateInput value={task.start_date} onChange={(v) => patch({ start_date: v })} disabled={!manage} /></Row>
          <Row label={t('task.due')}><DateInput value={task.due_date} onChange={(v) => patch({ due_date: v })} disabled={!manage} /></Row>
          <Row label={t('task.project')}><ProjectField task={task} disabled={!manage} onChange={patch} /></Row>
          {task.project_id && <Row label={t('task.phase')}><PhaseField task={task} disabled={!manage} onChange={patch} /></Row>}
          <Row label={t('task.estimate')}>
            <input type="number" min={0} step={0.5} defaultValue={task.estimate_hours ?? ''} disabled={!manage} key={task.estimate_hours ?? 'e'}
              onBlur={(e) => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== task.estimate_hours) patch({ estimate_hours: v }) }}
              className="h-8 w-24 rounded border border-transparent bg-transparent px-1.5 text-sm hover:border-border focus:border-gold/70" />
          </Row>
          <Row label={t('task.tags')}>
            <input defaultValue={task.tags.join(', ')} disabled={!manage} placeholder={t('task.tagsHint')} key={task.tags.join()}
              onBlur={(e) => {
                const tags = e.target.value.split(/[,،]/).map((s) => s.trim().replace(/^#/, '')).filter(Boolean)
                if (tags.join() !== task.tags.join()) patch({ tags })
              }}
              className="bidi h-8 w-full rounded border border-transparent bg-transparent px-1.5 text-sm placeholder:text-muted/60 hover:border-border focus:border-gold/70" />
          </Row>
        </div>

        <section>
          <h3 className="mb-1 text-sm font-semibold">{t('task.description')}</h3>
          <RichText value={task.description} editable={manage} placeholder={t('task.descriptionPlaceholder')}
            onSave={(json) => patch({ description: json })} />
        </section>

        {!task.parent_id && <Subtasks task={task} canAdd={manage} onOpen={open} />}
        <Checklist taskId={task.id} canEdit={manage} canWork={canWork} />
        <Files taskId={task.id} canManage={manage} />

        <Tabs.Root defaultValue="comments">
          <Tabs.List className="mb-3 flex gap-4 border-b border-border text-sm">
            {(['comments', 'activity'] as const).map((k) => (
              <Tabs.Trigger key={k} value={k}
                className="-mb-px border-b-2 border-transparent pb-2 text-muted data-[state=active]:border-gold data-[state=active]:text-fg">
                {t(`task.${k}`)}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          <Tabs.Content value="comments"><CommentThread taskId={task.id} /></Tabs.Content>
          <Tabs.Content value="activity"><ActivityList taskId={task.id} locale={locale} pick={pick} /></Tabs.Content>
        </Tabs.Root>
        <p className="text-xs text-muted">
          {t('task.createdBy', { name: byId.get(task.created_by ?? '')?.full_name ?? '—' })} · {formatDateTime(task.created_at, locale)}
        </p>
      </div>
    </div>
  )
}

function ParentLink({ id, onOpen }: { id: string; onOpen: (id: string) => void }) {
  const { t } = useT()
  const { data: parent } = useTask(id)
  if (!parent) return null
  return (
    <button onClick={() => onOpen(parent.id)} className="text-xs text-muted hover:text-gold">
      {t('task.parent')}: <span className="bidi">{parent.title}</span>
    </button>
  )
}

/** Approve / request changes for the reviewer; send for review for the people doing it. */
function ReviewBar({ task, canReview, isAssignee, reviewerName }: { task: Task; canReview: boolean; isAssignee: boolean; reviewerName?: string }) {
  const { t } = useT()
  const review = useReview()
  const update = useUpdateTask()
  const { data: reviews = [] } = useReviews(task.id)
  const [asking, setAsking] = useState(false)
  const [comment, setComment] = useState('')
  const last = reviews[reviews.length - 1]

  if (task.status === 'in_review' && canReview) {
    return (
      <div className="rounded-lg border border-sky-500/40 bg-sky-500/5 p-3">
        {!asking ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => review.mutate({ taskId: task.id, decision: 'approved' })} disabled={review.isPending}>
              <CheckCircle2 /> {t('task.approve')}
            </Button>
            <Button onClick={() => setAsking(true)}><Undo2 className="rtl:-scale-x-100" /> {t('task.requestChanges')}</Button>
          </div>
        ) : (
          <div className="space-y-2">
            <textarea autoFocus value={comment} onChange={(e) => setComment(e.target.value)} dir="auto" placeholder={t('task.changesComment')}
              className="bidi min-h-[64px] w-full rounded-md border border-border bg-surface px-3 py-2 text-sm" />
            <div className="flex gap-2">
              <Button variant="primary" disabled={!comment.trim() || review.isPending}
                onClick={() => review.mutate({ taskId: task.id, decision: 'changes_requested', comment }, { onSuccess: () => { setAsking(false); setComment('') } })}>
                {t('task.requestChanges')}
              </Button>
              <Button variant="ghost" onClick={() => setAsking(false)}>{t('common.cancel')}</Button>
            </div>
          </div>
        )}
      </div>
    )
  }
  if (task.status === 'in_review') {
    return <div className="flex items-center gap-2 rounded-lg bg-sky-500/10 px-3 py-2 text-sm text-sky-600 dark:text-sky-400">
      {STATUS_ICON.in_review} {t('task.waitingReview', { name: reviewerName ?? '—' })}
    </div>
  }
  if (isAssignee && task.status !== 'done') {
    return (
      <div className="space-y-2">
        {last?.decision === 'changes_requested' && last.comment && (
          <div className="rounded-lg border border-high/40 bg-high/5 px-3 py-2 text-sm">
            <span className="font-medium text-high">{t('activity.reviewed_changes_requested')}: </span>
            <span className="bidi">{last.comment}</span>
          </div>
        )}
        <Button variant="primary" disabled={update.isPending}
          onClick={() => update.mutate({ id: task.id, patch: { status: task.approval_required ? 'in_review' : 'done' } })}>
          {task.approval_required ? <><Send className="rtl:-scale-x-100" /> {t('task.sendToReview')}</> : <><Check /> {t('task.markDone')}</>}
        </Button>
      </div>
    )
  }
  return null
}

function ProjectField({ task, disabled, onChange }: { task: Task; disabled: boolean; onChange: (p: Partial<Task>) => void }) {
  const { t } = useT()
  const { data: projects = [] } = useProjects()
  return (
    <select value={task.project_id ?? ''} disabled={disabled}
      onChange={(e) => onChange({ project_id: e.target.value || null, phase_id: null, column_id: null })}
      className="h-8 max-w-full rounded border border-transparent bg-transparent px-1 text-sm hover:border-border disabled:opacity-80">
      <option value="">{t('task.noProject')}</option>
      {projects.filter((p) => !p.archived_at || p.id === task.project_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  )
}

function PhaseField({ task, disabled, onChange }: { task: Task; disabled: boolean; onChange: (p: Partial<Task>) => void }) {
  const { t, pick } = useT()
  const { data: phases = [] } = usePhases(task.project_id)
  return (
    <select value={task.phase_id ?? ''} disabled={disabled} onChange={(e) => onChange({ phase_id: e.target.value || null })}
      className="h-8 max-w-full rounded border border-transparent bg-transparent px-1 text-sm hover:border-border disabled:opacity-80">
      <option value="">{t('projects.noPhase')}</option>
      {phases.map((p) => <option key={p.id} value={p.id}>{pick(p)}</option>)}
    </select>
  )
}

function Subtasks({ task, canAdd, onOpen }: { task: Task; canAdd: boolean; onOpen: (id: string) => void }) {
  const { t } = useT()
  const { data: subs = [] } = useSubtasks(task.id)
  const create = useCreateTask()
  const update = useUpdateTask()
  const { byId } = usePeople()
  const [title, setTitle] = useState('')
  if (!canAdd && subs.length === 0) return null

  const add = () => {
    if (!title.trim()) return
    create.mutate({ title: title.trim(), parent_id: task.id, project_id: task.project_id, phase_id: task.phase_id, approval_required: false })
    setTitle('')
  }

  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">{t('task.subtasks')} {subs.length > 0 && <span className="text-xs font-normal text-muted">{subs.filter((s) => s.status === 'done').length}/{subs.length}</span>}</h3>
      <ul className="space-y-0.5">
        {subs.map((s) => (
          <li key={s.id} className="flex items-center gap-2 rounded px-1 py-1 hover:bg-raised/60">
            <button onClick={() => update.mutate({ id: s.id, patch: { status: s.status === 'done' ? 'todo' : 'done' } })}>{STATUS_ICON[s.status]}</button>
            <button onClick={() => onOpen(s.id)} className={cn('bidi flex-1 text-start text-sm', s.status === 'done' && 'text-muted line-through')}>{s.title}</button>
            {assigneeIds(s).slice(0, 1).map((u) => <Avatar key={u} person={byId.get(u)} size={20} />)}
          </li>
        ))}
      </ul>
      {canAdd && (
        <div className="mt-1 flex items-center gap-2 px-1">
          <Plus className="size-4 text-muted" />
          <input value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()}
            placeholder={t('task.addSubtask')} className="bidi h-8 flex-1 bg-transparent text-sm outline-none placeholder:text-muted/70" />
        </div>
      )}
    </section>
  )
}

function ActivityList({ taskId, locale, pick }: { taskId: string; locale: 'ar' | 'en'; pick: (o: { name_ar: string; name_en: string } | null | undefined) => string }) {
  const { t } = useT()
  const { data: items = [] } = useActivity(taskId)
  const { byId, deptById } = usePeople()

  const value = (a: Activity) => {
    const v = a.new_value
    if (v == null) return null
    switch (a.field) {
      case 'status': return t(`status.${v}`)
      case 'priority': return t(`priority.${v}`)
      case 'reviewer_id': return byId.get(v)?.full_name ?? null
      case 'department_id': return pick(deptById.get(v))
      case 'due_date': case 'start_date': case 'estimate_hours': return v
      case 'title': return v
      default: return null
    }
  }
  const line = (a: Activity) => {
    if (a.action === 'assigned' || a.action === 'unassigned') {
      return t(`activity.${a.action}`, { name: byId.get(a.new_value ?? a.old_value ?? '')?.full_name ?? '—' })
    }
    if (a.action === 'reviewed') return t(`activity.reviewed_${a.new_value}`)
    if (a.action === 'changed') {
      const field = t(`activity.fields.${a.field}`)
      const v = value(a)
      return v ? t('activity.changedTo', { field, value: v }) : t('activity.changed', { field })
    }
    return t(`activity.${a.action}`)
  }

  return (
    <ul className="space-y-2.5">
      {items.map((a) => (
        <li key={a.id} className="flex items-start gap-2 text-sm">
          <Avatar person={byId.get(a.actor_id ?? '')} size={20} />
          <span className="flex-1"><span className="font-medium">{byId.get(a.actor_id ?? '')?.full_name ?? '—'}</span> <span className="bidi text-muted">{line(a)}</span></span>
          <span className="shrink-0 text-xs text-muted">{formatDateTime(a.created_at, locale)}</span>
        </li>
      ))}
    </ul>
  )
}
