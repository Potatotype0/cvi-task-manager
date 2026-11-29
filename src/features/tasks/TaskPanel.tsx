import * as Tabs from '@radix-ui/react-tabs'
import { Check, CheckCircle2, CornerUpLeft, Link2, Loader2, MessageCircle, MoreHorizontal, Plus, Send, Trash2, Undo2, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Avatar, Code, projectTint, StatusIcon } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Sheet, SheetClose } from '@/components/ui/dialog'
import { Menu, MenuItem } from '@/components/ui/menu'
import { useMe } from '@/features/auth/AuthProvider'
import { CommentThread } from '@/features/comments/CommentThread'
import { usePeople } from '@/features/people/api'
import { usePhases, useProject, useProjects } from '@/features/projects/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { formatDateTime, formatDue } from '@/lib/dates'
import { taskMessage, whatsappLink } from './whatsapp'
import { canAssignTo, canManageTask, canReview } from '@/lib/permissions'
import { assigneeIds, ownerIds, taskKey, type Activity, type Task } from '@/lib/types'
import { useActivity, useChecklist, useCreateTask, useReview, useReviews, useSetTeam, useSubtasks, useTask, useUpdateTask } from './api'
import { Checklist } from './Checklist'
import { DeadlineBanner, Deliverables, DueInput, LabelsField, NeedsPicker, TagPeople } from './TaskWork'
import { undoable } from '@/components/UndoToast'
import { useRounds } from '@/features/projects/lifecycleApi'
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

/** One label/value line in the properties column. */
function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[48px] items-center justify-between gap-3 border-b border-border/80">
      <span className="shrink-0 text-xs text-muted">{label}</span>
      <div className="flex min-w-0 justify-end">{children}</div>
    </div>
  )
}

function TaskPanel({ id }: { id: string }) {
  const { t, locale } = useT()
  const me = useMe()
  const { data: task, isLoading } = useTask(id)
  const { data: project } = useProject(task?.project_id ?? undefined)
  const { data: phases = [] } = usePhases(task?.project_id)
  const { data: rounds = [] } = useRounds(task?.project_id ?? undefined)
  const { byId } = usePeople()
  const update = useUpdateTask()
  const setTeam = useSetTeam()
  const { active } = usePeople()
  const { open, close } = useTaskPanel()
  const [title, setTitle] = useState('')
  // Untagged while the panel is open: the next fetch comes back empty.
  const [hadTask, setHadTask] = useState(false)
  useEffect(() => {
    if (task) setHadTask(true)
    else if (hadTask && !isLoading) { toast(t('errors.lostAccess')); close() }
  }, [task, isLoading]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (task) setTitle(task.title) }, [task?.title]) // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <div className="flex flex-1 items-center justify-center"><Loader2 className="size-6 animate-spin text-muted" /></div>
  if (!task) return <div className="p-6 text-muted">{t('errors.notAllowed')}</div>

  // A task in a closed round is history: read-only for everyone.
  const closedRound = !!rounds.find((r) => r.id === task.round_id)?.closed_at
  const manage = canManageTask(me, task) && !closedRound
  const review = canReview(me, task)
  const assignees = assigneeIds(task)
  const isAssignee = assignees.includes(me.id)
  const owners = ownerIds(task)
  const canWork = !closedRound && (manage || isAssignee || owners.includes(me.id))
  const patch = (p: Partial<Task>) => update.mutate({ id: task.id, patch: p })
  const phase = phases.find((p) => p.id === task.phase_id)

  const changeTeam = (doers: string[], newOwners: string[]) => setTeam.mutate({ taskId: task.id, doers, owners: newOwners })
  const hasManagers = active.some((p) => p.role === 'manager')
  const copyLink = () => {
    navigator.clipboard.writeText(`${location.origin}${location.pathname}#/?task=${task.id}`)
    toast.success(t('task.linkCopied'))
  }
  const iconBtn = 'press flex size-9 items-center justify-center rounded-md border border-line bg-surface hover:bg-raised [&_svg]:size-[17px]'

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <header className="flex h-16 shrink-0 items-center gap-2.5 border-b border-border px-5">
        <Code solid className="text-xs">{taskKey(task)}</Code>
        {project ? (
          <Link to={`/projects/${project.id}`} className="flex min-w-0 items-center gap-2 text-[13px] text-muted hover:text-fg">
            <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: projectTint(project.id) }} />
            <span className="bidi truncate">{project.name}</span>
            {phase && <><span className="text-line">/</span><span className="truncate">{locale === 'ar' ? phase.name_ar : phase.name_en}</span></>}
          </Link>
        ) : <span className="text-[13px] text-muted">{t('task.noProject')}</span>}
        <span className="flex-1" />
        {update.isPending
          ? <span className="flex items-center gap-1.5 text-xs text-muted"><Loader2 className="size-3 animate-spin" />{t('task.saving')}</span>
          : <span className="hidden items-center gap-1.5 text-xs text-muted sm:flex"><span className="size-1.5 rounded-full bg-fg" />{t('common.saved')}</span>}
        <button onClick={copyLink} title={t('task.copyLink')} className={iconBtn}><Link2 /></button>
        <a href={whatsappLink(byId.get(task.assignee_id ?? '')?.phone ?? null, taskMessage(task.title, task.due_at ? formatDue(task.due_at, locale) : null, task.id, `${location.origin}${location.pathname}`))}
          target="_blank" rel="noreferrer" title={t('whatsapp.send')} className={iconBtn}><MessageCircle /></a>
        {manage && (
          <Menu trigger={<button className={iconBtn} aria-label={t('common.more')}><MoreHorizontal /></button>}>
            <MenuItem danger onSelect={() => void undoable(t('task.trashedUndo'),
              () => update.mutateAsync({ id: task.id, patch: { deleted_at: new Date().toISOString() } }).then(() => {}),
              () => update.mutateAsync({ id: task.id, patch: { deleted_at: null } }).then(() => {}))}>
              <Trash2 /> {t('common.moveToTrash')}
            </MenuItem>
          </Menu>
        )}
        <SheetClose asChild><button aria-label={t('common.close')} className="press flex size-9 items-center justify-center rounded-md bg-raised hover:bg-sand"><X className="size-[17px]" /></button></SheetClose>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
        {/* Main column */}
        <div className="scrollbar-thin min-w-0 md:min-h-0 md:flex-1 md:overflow-y-auto">
          <div className="flex flex-col gap-6 px-6 pb-8 pt-6">
            {task.parent_id && <ParentLink id={task.parent_id} onOpen={open} />}
            {manage ? (
              <textarea value={title} rows={1} dir="auto"
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => title.trim() && title !== task.title && patch({ title: title.trim() })}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
                className="bidi w-full resize-none bg-transparent text-[26px] font-semibold leading-snug outline-none [field-sizing:content]" />
            ) : <h2 className="bidi text-[26px] font-semibold leading-snug" dir="auto">{task.title}</h2>}

            <DeadlineBanner task={task} />

            <ReviewBar task={task} canReview={review} isWorker={isAssignee || manage} reviewerName={owners.map((id) => byId.get(id)?.full_name).filter(Boolean).join(' / ') || undefined} />

            <section>
              <h3 className="mb-1.5 text-sm font-semibold">{t('task.description')}</h3>
              <RichText value={task.description} editable={manage} placeholder={t('task.descriptionPlaceholder')}
                onSave={(json) => patch({ description: json })} />
            </section>

            {!task.parent_id && <Subtasks task={task} canAdd={manage} onOpen={open} />}
            <Checklist taskId={task.id} canEdit={manage} canWork={!closedRound} canAdd={!closedRound} />
            <Deliverables task={task} />
            <Files taskId={task.id} canManage={manage} />
            <TagPeople task={task} />

            <Tabs.Root defaultValue="comments">
              <Tabs.List className="mb-4 flex gap-1.5">
                {(['comments', 'activity'] as const).map((k) => (
                  <Tabs.Trigger key={k} value={k}
                    className="press h-9 rounded-full bg-raised px-4 text-[13px] text-fg data-[state=active]:bg-fg data-[state=active]:text-bg">
                    {t(`task.${k}`)}
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
              <Tabs.Content value="comments"><CommentThread taskId={task.id} /></Tabs.Content>
              <Tabs.Content value="activity"><ActivityList taskId={task.id} /></Tabs.Content>
            </Tabs.Root>
          </div>
        </div>

        {/* Properties column */}
        <aside className="shrink-0 border-t border-border bg-raised/60 px-5 py-3 md:w-[300px] md:overflow-y-auto md:border-t-0 md:border-s md:py-5">
          <Prop label={t('task.status')}><StatusPicker value={task.status} disabled={!canWork} onChange={(s) => {
            const before = task.status
            if (s !== 'done') return patch({ status: s })
            void undoable(t('task.doneUndo'), () => update.mutateAsync({ id: task.id, patch: { status: s } }).then(() => {}),
              () => update.mutateAsync({ id: task.id, patch: { status: before } }).then(() => {}))
          }} /></Prop>
          <Prop label={t('task.priority')}><PriorityPicker value={task.priority} onChange={(p) => patch({ priority: p })} disabled={!manage} /></Prop>
          {hasManagers && (
            <Prop label={t('task.owners')}>
              <PeoplePicker value={owners.filter((id) => byId.get(id)?.role === 'manager')} disabled={!manage}
                onChange={(ids) => changeTeam(assignees, ids)} filter={(p) => p.role === 'manager'} />
            </Prop>
          )}
          <Prop label={t('task.assignees')}>
            <PeoplePicker value={assignees} onChange={(ids) => changeTeam(ids, owners.filter((id) => byId.get(id)?.role === 'manager'))} disabled={!manage}
              filter={(p) => p.role !== 'admin' && canAssignTo(me, p)} />
          </Prop>
          <Prop label={t('task.approval')}>
            <button role="switch" aria-checked={task.approval_required} disabled={!manage} title={t('task.approvalHint')}
              onClick={() => patch({ approval_required: !task.approval_required })}
              className={cn('relative h-6 w-11 rounded-full transition-colors disabled:opacity-60', task.approval_required ? 'bg-fg' : 'bg-line')}>
              <span className={cn('absolute top-[3px] size-[18px] rounded-full bg-surface transition-all', task.approval_required ? 'end-[3px]' : 'start-[3px]')} />
            </button>
          </Prop>
          <Prop label={t('task.start')}><DateInput value={task.start_date} onChange={(v) => patch({ start_date: v })} disabled={!manage} /></Prop>
          <Prop label={t('task.deadline')}><DueInput compact value={task.due_at} onChange={(v) => patch({ due_at: v })} disabled={!manage} /></Prop>
          <Prop label={t('task.needs')}><NeedsPicker value={task.required_deliverables ?? []} disabled={!manage}
            onChange={(v) => patch(v.includes('file') ? { required_deliverables: v } : { required_deliverables: v, required_file_types: [] })}
            fileTypes={task.required_file_types ?? []} onFileTypes={(v) => patch({ required_file_types: v })} /></Prop>
          <Prop label={t('task.labels')}><LabelsField taskId={task.id} disabled={!manage} /></Prop>
          <Prop label={t('task.project')}><ProjectField task={task} disabled={!manage} onChange={patch} /></Prop>
          {task.project_id && task.phase_id && <Prop label={t('task.phase')}><PhaseField task={task} disabled={!manage} onChange={patch} /></Prop>}
          <Prop label={t('task.estimate')}>
            <input type="number" min={0} step={0.5} defaultValue={task.estimate_hours ?? ''} disabled={!manage} key={task.estimate_hours ?? 'e'}
              onBlur={(e) => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== task.estimate_hours) patch({ estimate_hours: v }) }}
              className="h-8 w-20 rounded-sm border border-transparent bg-transparent px-1.5 text-end font-num text-sm hover:border-line focus:border-fg" />
          </Prop>
          <div className="flex flex-col gap-2 py-3">
            <span className="text-xs text-muted">{t('task.tags')}</span>
            <input defaultValue={task.tags.join(', ')} disabled={!manage} placeholder={t('task.tagsHint')} key={task.tags.join()}
              onBlur={(e) => {
                const tags = e.target.value.split(/[,،]/).map((s) => s.trim().replace(/^#/, '')).filter(Boolean)
                if (tags.join() !== task.tags.join()) patch({ tags })
              }}
              className="bidi h-9 w-full rounded-md border border-line bg-surface px-3 text-sm disabled:opacity-70" />
          </div>
          <p className="hidden pt-3 text-xs leading-6 text-muted md:block">
            {t('task.createdBy', { name: byId.get(task.created_by ?? '')?.full_name ?? '—' })} · {formatDateTime(task.created_at, locale)}
          </p>
        </aside>
      </div>
    </div>
  )
}

function ParentLink({ id, onOpen }: { id: string; onOpen: (id: string) => void }) {
  const { t } = useT()
  const { data: parent } = useTask(id)
  if (!parent) return null
  return (
    <button onClick={() => onOpen(parent.id)} className="flex items-center gap-1.5 self-start rounded-full bg-raised px-3 py-1 text-xs text-muted hover:text-fg">
      <CornerUpLeft className="size-3.5 rtl:-scale-x-100" /> {t('task.parent')}: <span className="bidi font-medium">{parent.title}</span>
    </button>
  )
}

/** Where the task stands and the one next step: send for review, approve, or ask for changes. */
function ReviewBar({ task, canReview, isWorker, reviewerName }: { task: Task; canReview: boolean; isWorker: boolean; reviewerName?: string }) {
  const { t } = useT()
  const review = useReview()
  const update = useUpdateTask()
  const { data: reviews = [] } = useReviews(task.id)
  const { data: items = [] } = useChecklist(task.id)
  const [asking, setAsking] = useState(false)
  const [comment, setComment] = useState('')
  const last = reviews[reviews.length - 1]
  const missing = items.filter((c) => c.required && (!c.done || (c.needs_proof && !c.proof_path))).length

  const returned = last?.decision === 'changes_requested' && last.comment && task.status !== 'in_review' && task.status !== 'done' && (
    <div className="flex gap-3 rounded-xl bg-accent-soft px-4 py-3 text-[13px] leading-6 text-accent-ink">
      <Undo2 className="mt-1 size-4 shrink-0 rtl:-scale-x-100" />
      <span><b className="font-semibold">{t('task.changesFrom', { name: reviewerName ?? '—' })}</b> <span className="bidi">{last.comment}</span></span>
    </div>
  )

  if (task.status === 'in_review' && canReview) {
    return (
      <div className="flex flex-col gap-3 rounded-xl bg-sand p-4">
        <div className="flex items-center gap-3">
          <StatusIcon status="in_review" size={26} />
          <b className="flex-1 text-sm font-semibold">{t('task.readyForReview')}</b>
          {!asking && (
            <>
              <Button variant="ink" disabled={review.isPending} onClick={() => void undoable(t('task.approvedUndo'),
                () => review.mutateAsync({ taskId: task.id, decision: 'approved' }).then(() => {}),
                () => update.mutateAsync({ id: task.id, patch: { status: 'in_review' } }).then(() => {}))}>
                <CheckCircle2 /> {t('task.approve')}
              </Button>
              <Button onClick={() => setAsking(true)}><Undo2 className="rtl:-scale-x-100" /> {t('task.requestChanges')}</Button>
            </>
          )}
        </div>
        {asking && (
          <div className="flex flex-col gap-2">
            <textarea autoFocus value={comment} onChange={(e) => setComment(e.target.value)} dir="auto" placeholder={t('task.changesComment')}
              className="bidi min-h-[72px] w-full rounded-md border border-line bg-surface px-3 py-2 text-sm" />
            <div className="flex gap-2">
              <Button variant="primary" disabled={!comment.trim() || review.isPending}
                onClick={() => void undoable(t('task.sentBackUndo'),
                  () => review.mutateAsync({ taskId: task.id, decision: 'changes_requested', comment }).then(() => { setAsking(false); setComment('') }),
                  () => update.mutateAsync({ id: task.id, patch: { status: 'in_review' } }).then(() => {}))}>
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
    return (
      <div className="flex items-center gap-3 rounded-xl bg-sand px-4 py-3 text-sm">
        <StatusIcon status="in_review" size={24} /> {t('task.waitingReview', { name: reviewerName ?? '—' })}
      </div>
    )
  }
  if (task.status === 'done') {
    return (
      <div className="flex items-center gap-3 rounded-xl bg-raised px-4 py-3 text-sm">
        <StatusIcon status="done" size={24} /> <span className="flex-1">{t('task.isDone')}</span>
        {isWorker && <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: task.id, patch: { status: 'in_progress' } })}>{t('task.reopen')}</Button>}
      </div>
    )
  }
  if (!isWorker) return returned || null

  const blocked = missing > 0
  return (
    <div className="flex flex-col gap-2.5">
      {returned}
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-sand p-4">
        <StatusIcon status={task.status} size={26} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <b className="text-sm font-semibold">{t(`status.${task.status}`)}{blocked && ` · ${t('task.itemsLeft', { count: missing })}`}</b>
          <span className="text-xs leading-5 text-muted">
            {blocked ? t('task.finishItemsFirst') : task.approval_required ? t('task.reviewNext', { name: reviewerName ?? '—' }) : t('task.noApprovalNeeded')}
          </span>
        </span>
        <Button variant="primary" disabled={blocked || update.isPending}
          onClick={() => update.mutate({ id: task.id, patch: { status: task.approval_required ? 'in_review' : 'done' } })}>
          {task.approval_required ? <><Send className="rtl:-scale-x-100" /> {t('task.sendToReview')}</> : <><Check /> {t('task.markDone')}</>}
        </Button>
      </div>
    </div>
  )
}

const selectCls = 'h-8 max-w-[170px] truncate rounded-sm border border-transparent bg-transparent px-1 text-end text-sm hover:border-line disabled:opacity-80'

function ProjectField({ task, disabled, onChange }: { task: Task; disabled: boolean; onChange: (p: Partial<Task>) => void }) {
  const { t } = useT()
  const { data: projects = [] } = useProjects()
  return (
    <select value={task.project_id ?? ''} disabled={disabled} className={selectCls}
      onChange={(e) => onChange({ project_id: e.target.value || null, phase_id: null, column_id: null })}>
      <option value="">{t('task.noProject')}</option>
      {projects.filter((p) => !p.archived_at || p.id === task.project_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  )
}

function PhaseField({ task, disabled, onChange }: { task: Task; disabled: boolean; onChange: (p: Partial<Task>) => void }) {
  const { t, pick } = useT()
  const { data: phases = [] } = usePhases(task.project_id)
  return (
    <select value={task.phase_id ?? ''} disabled={disabled} className={selectCls} onChange={(e) => onChange({ phase_id: e.target.value || null })}>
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
  const done = subs.filter((s) => s.status === 'done').length

  const add = () => {
    if (!title.trim()) return
    create.mutate({ title: title.trim(), parent_id: task.id, project_id: task.project_id, phase_id: task.phase_id, approval_required: false })
    setTitle('')
  }

  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-3 text-sm font-semibold">
        {t('task.subtasks')}
        {subs.length > 0 && (
          <>
            <span dir="ltr" className="font-num text-xs text-muted">{done}/{subs.length}</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-chip"><span className="block h-full rounded-full bg-fg transition-all" style={{ width: `${(done / subs.length) * 100}%` }} /></span>
          </>
        )}
      </h3>
      <ul className="flex flex-col gap-1">
        {subs.map((s) => (
          <li key={s.id} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 hover:bg-raised">
            <button className="press" onClick={() => update.mutate({ id: s.id, patch: { status: s.status === 'done' ? 'todo' : 'done' } })}>
              <StatusIcon status={s.status} size={20} />
            </button>
            <button onClick={() => onOpen(s.id)} className={cn('bidi flex-1 text-start text-sm', s.status === 'done' && 'text-subtle line-through')}>{s.title}</button>
            {assigneeIds(s).slice(0, 1).map((u: string) => <Avatar key={u} person={byId.get(u)} size={22} />)}
          </li>
        ))}
      </ul>
      {canAdd && (
        <div className="flex items-center gap-2.5 rounded-lg border border-dashed border-line px-3">
          <Plus className="size-4 text-muted" />
          <input value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()}
            placeholder={t('task.addSubtask')} className="bidi h-10 flex-1 bg-transparent text-sm outline-none" />
        </div>
      )}
    </section>
  )
}

function ActivityList({ taskId }: { taskId: string }) {
  const { t, locale, pick } = useT()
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
      case 'due_date': case 'start_date': case 'estimate_hours': case 'title': return v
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
    <ol className="relative flex flex-col gap-4 before:absolute before:inset-y-2 before:start-[11px] before:w-px before:bg-border">
      {items.map((a) => (
        <li key={a.id} className="relative flex items-start gap-3 text-sm">
          <Avatar person={byId.get(a.actor_id ?? '')} size={22} />
          <span className="flex-1 leading-6"><span className="font-medium">{byId.get(a.actor_id ?? '')?.full_name ?? '—'}</span> <span className="bidi text-muted">{line(a)}</span></span>
          <span className="shrink-0 pt-0.5 text-xs text-subtle">{formatDateTime(a.created_at, locale)}</span>
        </li>
      ))}
    </ol>
  )
}
