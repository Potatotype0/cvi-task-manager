import * as Tabs from '@radix-ui/react-tabs'
import { ArrowLeft, ArrowRight, CalendarClock, Check, CheckCircle2, ChevronDown, CircleDot, ClipboardCheck, Clock, CornerUpLeft, Link2, Loader2, MessageCircle, MoreHorizontal, Pencil, Plus, Send, Share2, Tag, Trash2, Undo2, UserRound, UserRoundPen, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Avatar, Code, StatusIcon } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Sheet, SheetClose } from '@/components/ui/dialog'
import { AutoTextarea } from '@/components/ui/input'
import { Menu, MenuItem } from '@/components/ui/menu'
import { useMe } from '@/features/auth/AuthProvider'
import { useQueryClient } from '@tanstack/react-query'
import { TaskChat } from '@/features/comments/TaskChat'
import { markChatRead } from '@/features/comments/unread'
import { usePeople } from '@/features/people/api'
import { usePhases, useProject, useProjects } from '@/features/projects/api'
import { useCompanies } from '@/features/companies/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { PHONE, useMedia } from '@/lib/viewport'
import { formatDateTime, formatDue, isPastDue, TIME_ZONE } from '@/lib/dates'
import { describeActivity, dayHeading, type Icon, type Tone } from './activityText'
import { taskMessage, whatsappLink } from './whatsapp'
import { canAssignTo, canBeDoer, canBeReviewer, canManageTask, canReview, isManagerRole } from '@/lib/permissions'
import { assigneeIds, ownerIds, taskKey, type Profile, type Task } from '@/lib/types'
import { useActivity, useChecklist, useOthersLeft, useReview, useReviews, useSetTeam, useTask, useUpdateTask, useUploadAttachments } from './api'
import { ReturnedPictures, ReviewPictures } from '@/features/markup/pieces'
import { HandInSummary } from './HandIn'
import { ExportDialog, ExportStatus } from './Export'
import { canExport, useExportTask } from './exportsApi'
import { useDeliverables, useHandIn, usePullBack } from './workApi'
import { DeadlineBanner, Deliverables, DueInput, NeedsPicker } from './TaskWork'
import { TaskParts } from './TaskParts'
import { Checklist } from './Checklist'
import { Overtime } from './Overtime'
import { TaskWhere } from './TaskWhere'
import { undoable } from '@/components/UndoToast'
import { useRounds } from '@/features/projects/lifecycleApi'
import { Files } from './Files'
import { PeoplePicker, PriorityPicker, ProjectSearchPicker, StatusPicker } from './pickers'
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
  // Keep showing the last task while the page eases out.
  const [last, setLast] = useState<string | null>(null)
  const qc = useQueryClient()
  useEffect(() => { if (openId) setLast(openId) }, [openId])
  // Opening a task reads its chat: the red number on it goes away.
  useEffect(() => { if (openId) void markChatRead(qc, openId) }, [openId]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = openId ?? last
  return (
    <Sheet open={!!openId} onOpenChange={(o) => !o && close()} title={t('task.title')}>
      {shown && <TaskPanel id={shown} />}
    </Sheet>
  )
}

/** One label/value line in the properties column. */
function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-3 border-b border-border/70">
      <span className="shrink-0 text-[13px] text-muted">{label}</span>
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
  const [more, setMore] = useState(false)
  // Phone: who, when and status sit folded under the title, not below the chat at the far end.
  const phone = useMedia(PHONE)
  const [details, setDetails] = useState(false)
  useEffect(() => setDetails(false), [id])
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
  const hasManagers = active.some(canBeReviewer)
  // Owners who can still review (a demoted person drops out of the picker).
  const reviewers = owners.filter((id) => { const p = byId.get(id); return !!p && canBeReviewer(p) })
  const copyLink = () => {
    navigator.clipboard.writeText(`${location.origin}${location.pathname}#/?task=${task.id}`)
    toast.success(t('task.linkCopied'))
  }
  const iconBtn = 'flex size-10 shrink-0 items-center md:size-8 justify-center rounded-md text-muted hover:bg-raised hover:text-fg [&_svg]:size-4'

  const properties = (
    <>
          <Prop label={t('task.madeBy')}>
            <span className="inline-flex items-center gap-2 px-1.5 text-sm">
              <span className="bidi truncate">{byId.get(task.created_by ?? '')?.full_name ?? '—'}</span>
              <Avatar person={byId.get(task.created_by ?? '')} size={24} />
            </span>
          </Prop>
          <Prop label={t('task.subject')}>
            <input key={task.subject ?? ''} defaultValue={task.subject ?? ''} disabled={!manage} dir="auto" maxLength={60} placeholder={t('task.subjectPlaceholder')}
              onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== (task.subject ?? null)) patch({ subject: v }) }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              className="bidi h-8 w-[170px] rounded-sm border border-transparent bg-transparent px-1 text-end text-sm hover:border-line focus:border-line focus:outline-none disabled:opacity-80" />
          </Prop>
          <Prop label={t('task.status')}><StatusPicker value={task.status} disabled={!canWork} onChange={(s) => {
            const before = task.status
            if (s !== 'done') return patch({ status: s })
            void undoable(t('task.doneUndo'), () => update.mutateAsync({ id: task.id, patch: { status: s } }).then(() => {}),
              () => update.mutateAsync({ id: task.id, patch: { status: before } }).then(() => {}))
          }} /></Prop>
          {hasManagers && (
            <Prop label={t('task.owners')}>
              <PeoplePicker value={reviewers} disabled={!manage}
                onChange={(ids) => changeTeam(assignees, ids)} filter={canBeReviewer} />
            </Prop>
          )}
          <Prop label={t('task.assignees')}>
            <PeoplePicker value={assignees} onChange={(ids) => changeTeam(ids, reviewers)} disabled={!manage}
              filter={(p) => canBeDoer(p) && canAssignTo(me, p)} />
          </Prop>
          <Prop label={t('task.start')}><DueInput compact value={task.start_at ?? null} onChange={(v) => patch({ start_at: v })} disabled={!manage} defaultTime="08:00" placeholder={t('task.startPick')} /></Prop>
          <Prop label={t('task.deadline')}><DueInput compact value={task.due_at} onChange={(v) => patch({ due_at: v })} disabled={!manage} /></Prop>
          <Prop label={t('task.project')}><ProjectField task={task} disabled={!manage} onChange={patch} /></Prop>
          <CompanyProp task={task} disabled={!manage} onChange={patch} />

          {/* Rarely changed: one tap away */}
          <button type="button" onClick={() => setMore(!more)} aria-expanded={more}
            className="flex w-full items-center gap-1.5 py-3 text-[13px] text-muted hover:text-fg">
            <ChevronDown className={cn('size-4 transition-transform', more && 'rotate-180')} />{t('task.moreOptions')}
          </button>
          {more && (
            <>
              <Prop label={t('task.priority')}><PriorityPicker value={task.priority} onChange={(p) => patch({ priority: p })} disabled={!manage} /></Prop>
              <Prop label={t('task.approval')}>
                <button role="switch" aria-checked={task.approval_required} disabled={!manage} title={t('task.approvalHint')}
                  onClick={() => patch({ approval_required: !task.approval_required })}
                  className={cn('relative h-6 w-11 rounded-full transition-colors disabled:opacity-60', task.approval_required ? 'bg-fg' : 'bg-line')}>
                  <span className={cn('absolute top-[3px] size-[18px] rounded-full bg-surface transition-all', task.approval_required ? 'end-[3px]' : 'start-[3px]')} />
                </button>
              </Prop>
              <div className="flex flex-col gap-2 py-3">
                <span className="text-xs text-muted">{t('task.needs')}</span>
                <NeedsPicker value={task.required_deliverables ?? []} disabled={!manage}
                  onChange={(v) => patch(v.includes('file') ? { required_deliverables: v } : { required_deliverables: v, required_file_types: [] })}
                  fileTypes={task.required_file_types ?? []} onFileTypes={(v) => patch({ required_file_types: v })} />
              </div>
            </>
          )}
          <p className="hidden pt-3 text-xs leading-6 text-muted md:block">
            {t('task.createdBy', { name: byId.get(task.created_by ?? '')?.full_name ?? '—' })} · {formatDateTime(task.created_at, locale)}
          </p>
    </>
  )

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border px-3 sm:gap-2 sm:px-6">
        <SheetClose asChild>
          <button className="press -ms-1 me-1 inline-flex h-11 shrink-0 items-center gap-2 rounded-lg bg-[#DC2626] px-3.5 sm:me-2 sm:px-4 text-base font-semibold text-white shadow-sm hover:bg-[#B91C1C] [&_svg]:size-5 [&_svg]:stroke-[2.5]">
            {locale === 'ar' ? <ArrowRight /> : <ArrowLeft />}{t('common.back')}
          </button>
        </SheetClose>
        <span className="hidden h-5 w-px bg-border sm:block" />
        {project ? (
          <Link to={`/projects/${project.id}`} className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted hover:text-fg">
            {project.code && <span dir="ltr" className="hidden shrink-0 whitespace-nowrap font-num text-xs sm:inline">{project.code}</span>}
            <span className="bidi truncate">{project.name}</span>
            {phase && <><span className="text-subtle">/</span><span className="truncate">{locale === 'ar' ? phase.name_ar : phase.name_en}</span></>}
          </Link>
        ) : <span className="truncate text-[13px] text-muted">{t('task.noProject')}</span>}
        <span className="hidden text-subtle sm:inline">›</span>
        <span className="shrink-0 whitespace-nowrap [@media(max-width:339px)]:hidden"><Code solid>{taskKey(task)}</Code></span>
        <span className="flex-1" />
        {update.isPending
          ? <span className="flex items-center gap-1.5 text-xs text-muted"><Loader2 className="size-3 animate-spin" />{t('task.saving')}</span>
          : <span className="hidden items-center gap-1.5 text-xs text-subtle sm:flex"><Check className="size-3.5" />{t('common.saved')}</span>}
        <button onClick={copyLink} title={t('task.copyLink')} className={iconBtn}><Link2 /></button>
        <a href={whatsappLink(byId.get(task.assignee_id ?? '')?.phone ?? null, taskMessage(task.title, task.due_at ? formatDue(task.due_at, locale) : null, task.id, `${location.origin}${location.pathname}`))}
          target="_blank" rel="noreferrer" title={t('whatsapp.send')} className={iconBtn}><MessageCircle /></a>
        {manage && (
          <Menu trigger={<button className={iconBtn} aria-label={t('common.more')}><MoreHorizontal /></button>}>
            <MenuItem danger onSelect={() => void undoable(t('task.trashedUndo'),
              // Deleted: close the panel and go back to the tasks window.
              () => update.mutateAsync({ id: task.id, patch: { deleted_at: new Date().toISOString() } }).then(() => { close() }),
              () => update.mutateAsync({ id: task.id, patch: { deleted_at: null } }).then(() => {}))}>
              <Trash2 /> {t('common.moveToTrash')}
            </MenuItem>
          </Menu>
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
        {/* Main column */}
        <div className="scrollbar-thin min-w-0 md:min-h-0 md:flex-1 md:overflow-y-auto">
          <div className="mx-auto flex w-full max-w-[880px] flex-col gap-6 px-4 pb-12 pt-5 sm:px-8 md:pt-8">
            {task.parent_id && <ParentLink id={task.parent_id} onOpen={open} />}
            {manage ? (
              <AutoTextarea value={title} dir="auto"
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => title.trim() && title !== task.title && patch({ title: title.trim() })}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
                className="bidi -mx-2 w-[calc(100%+16px)] rounded-md bg-transparent px-2 py-1 !text-[21px] font-semibold leading-snug outline-none hover:bg-raised focus:bg-raised md:!text-[26px]" />
            ) : <h2 className="bidi text-[21px] font-semibold leading-snug md:text-[26px]" dir="auto">{task.title}</h2>}

            {phone && (
              <section className="-mt-2 rounded-[10px] bg-side px-3.5 shadow-[0_0_0_1px_hsl(var(--line))]">
                <button type="button" onClick={() => setDetails(!details)} aria-expanded={details} className="flex min-h-12 w-full items-center gap-2 py-2 text-start text-[13px]">
                  <StatusIcon status={task.status} size={18} />
                  <span className="flex min-w-0 flex-1 flex-wrap gap-x-1.5 leading-5">
                    <b className="font-semibold">{t(`status.${task.status}`)}</b>
                    {task.due_at && <span className={cn(isPastDue(task) && task.status !== 'done' ? 'font-medium text-accent-ink' : 'text-muted')}>· {formatDue(task.due_at, locale)}</span>}
                    <span className="bidi text-muted">· {assignees.map((id) => byId.get(id)?.full_name.split(/\s+/)[0]).filter(Boolean).join('، ') || t('common.unassigned')}</span>
                  </span>
                  <span className="shrink-0 text-xs text-info">{t('task.details')}</span>
                  <ChevronDown className={cn('size-4 shrink-0 text-muted transition-transform', details && 'rotate-180')} />
                </button>
                {details && <div className="border-t border-border pb-2">{properties}</div>}
              </section>
            )}

            <TaskWhere task={task} project={project} phase={phase} manage={manage} onSave={(v, id) => patch({ folder_path: v, folder_id: id })}
              projectField={<ProjectField task={task} disabled={!manage} onChange={patch} />} />

            <DeadlineBanner task={task} />

            {/* The doer hands in right above the send button, not at the bottom of the page. */}
            {isAssignee && task.status !== 'done' && <Deliverables task={task} />}

            {/* The next step follows who is looking: the doer sees theirs, a manager sees the manager's. */}
            {manage && !isAssignee && task.status !== 'in_review' && task.status !== 'done'
              ? <ManagerBar task={task} onReassign={(ids) => changeTeam(ids, reviewers)} />
              : <ReviewBar task={task} canReview={review} isWorker={isAssignee || manage} isDoer={isAssignee} reviewerName={owners.map((id) => byId.get(id)?.full_name).filter(Boolean).join(' / ') || undefined} />}

            <TaskParts task={task} manage={manage} />

            <Checklist key={task.id} task={task} manage={manage} canWork={canWork} />

            <section>
              <h3 className="mb-1.5 text-[13px] font-semibold text-muted">{t('task.description')}</h3>
              <RichText value={task.description} editable={manage} placeholder={t('task.descriptionPlaceholder')}
                onSave={(json) => patch({ description: json })} />
            </section>

            {/* While it waits, and after, everything handed in is shown in the bar at the top. */}
            {!isAssignee && task.status !== 'in_review' && task.status !== 'done' && <Deliverables task={task} />}
            <Overtime task={task} />
            <Files taskId={task.id} canManage={manage} />

            <Tabs.Root defaultValue="comments">
              <Tabs.List className="mb-4 flex gap-5 border-b border-border">
                {(['comments', 'activity'] as const).map((k) => (
                  <Tabs.Trigger key={k} value={k}
                    className="h-10 px-0.5 text-sm text-muted data-[state=active]:font-semibold data-[state=active]:text-fg data-[state=active]:shadow-[inset_0_-2px_0_hsl(var(--fg))]">
                    {t(k === 'comments' ? 'chat.title' : `task.${k}`)}
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
              <Tabs.Content value="comments"><TaskChat task={task} /></Tabs.Content>
              <Tabs.Content value="activity"><ActivityList taskId={task.id} /></Tabs.Content>
            </Tabs.Root>
          </div>
        </div>

        {/* Properties column */}
        {!phone && (
          <aside className="w-[340px] shrink-0 overflow-y-auto border-s border-border bg-side px-5 py-4">{properties}</aside>
        )}
      </div>
    </div>
  )
}

function ParentLink({ id, onOpen }: { id: string; onOpen: (id: string) => void }) {
  const { t } = useT()
  const { data: parent } = useTask(id)
  if (!parent) return null
  return (
    <button onClick={() => onOpen(parent.id)} className="flex items-center gap-1.5 self-start rounded-md bg-chip px-2.5 py-1 text-xs text-muted hover:text-fg">
      <CornerUpLeft className="size-3.5 rtl:-scale-x-100" /> {t('task.parent')}: <span className="bidi font-medium">{parent.title}</span>
    </button>
  )
}

/** Where the task stands and the one next step: send for review, approve, or ask for changes. */
function ReviewBar({ task, canReview, isWorker, isDoer, reviewerName }: { task: Task; canReview: boolean; isWorker: boolean; isDoer: boolean; reviewerName?: string }) {
  const { t } = useT()
  const review = useReview()
  const update = useUpdateTask()
  const { data: reviews = [] } = useReviews(task.id)
  const { data: items = [] } = useChecklist(task.id)
  const me = useMe()
  const { data: othersLeft = 0 } = useOthersLeft(task.id, isWorker && !canManageTask(me, task) && assigneeIds(task).length > 1)
  const [asking, setAsking] = useState(false)
  const [comment, setComment] = useState('')
  // Marked-up pictures that go back with the note (uploaded when it is sent).
  const [pictures, setPictures] = useState<File[]>([])
  const handIn = useHandIn(task.id)
  // One tap on "send" was easy to do by mistake: it asks once first.
  const [confirming, setConfirming] = useState(false)
  const { data: handed = [], isSuccess: handedKnown } = useDeliverables(task.id)
  const upload = useUploadAttachments(task.id)
  // Exporting for the client: any manager level, once the task is finished (or together with the approval).
  const exporter = useExportTask(task.id)
  const [exporting, setExporting] = useState(false)
  const mayExport = isManagerRole(me) && handed.some(canExport)
  const approveAndExport = async (ids: string[]) => {
    // Approved first; if pCloud then fails, the approval stands and the export can be tried again.
    await review.mutateAsync({ taskId: task.id, decision: 'approved' })
    exporter.mutate(ids)
  }
  const sendBack = async () => {
    const images = pictures.length ? await upload.mutateAsync(pictures) : []
    await review.mutateAsync({ taskId: task.id, decision: 'changes_requested', comment, images })
    setAsking(false); setComment(''); setPictures([])
  }
  const last = reviews[reviews.length - 1]
  const missing = items.filter((c) => c.required && (!c.done || (c.needs_proof && !c.proof_path))).length

  const returned = last?.decision === 'changes_requested' && last.comment && task.status !== 'in_review' && task.status !== 'done' && (
    <div className="flex gap-3 rounded-[10px] border border-accent/25 bg-accent-soft px-4 py-3 text-[13px] leading-6 text-accent-ink">
      <Undo2 className="mt-1 size-4 shrink-0 rtl:-scale-x-100" />
      <div className="flex min-w-0 flex-col gap-2">
        <span><b className="font-semibold">{t('task.changesFrom', { name: reviewerName ?? '—' })}</b> <span className="bidi">{last.comment}</span></span>
        <ReturnedPictures taskId={task.id} reviewId={last.id} />
      </div>
    </div>
  )

  if (task.status === 'in_review' && canReview) {
    return (
      <div className="flex flex-col gap-3 rounded-[10px] border border-info/25 bg-info-soft p-4">
        <div className="flex flex-wrap items-center gap-3">
          <StatusIcon status="in_review" size={22} />
          <b className="flex-1 text-sm font-semibold">{t('task.readyForReview')}</b>
          {!asking && (
            <>
              <Button variant="ink" disabled={review.isPending} onClick={() => void undoable(t('task.approvedUndo'),
                () => review.mutateAsync({ taskId: task.id, decision: 'approved' }).then(() => {}),
                () => update.mutateAsync({ id: task.id, patch: { status: 'in_review' } }).then(() => {}))}>
                <CheckCircle2 /> {t('task.approve')}
              </Button>
              {mayExport && <Button disabled={review.isPending} onClick={() => setExporting(true)}><Share2 /> {t('export.approveAnd')}</Button>}
              <Button onClick={() => setAsking(true)}><Undo2 className="rtl:-scale-x-100" /> {t('task.requestChanges')}</Button>
            </>
          )}
        </div>
        <ExportDialog task={task} open={exporting} onOpenChange={setExporting} approve onConfirm={(ids) => void approveAndExport(ids).catch(() => {})} />
        {isDoer && <PullBack taskId={task.id} />}
        {!isDoer && <HandInSummary task={task} />}
        {!isDoer && handedKnown && !handed.length && <p className="text-xs text-muted">{t('handin.nothing')}</p>}
        {asking && (
          <div className="flex flex-col gap-2">
            <textarea autoFocus value={comment} onChange={(e) => setComment(e.target.value)} dir="auto" placeholder={t('task.changesComment')}
              className="bidi min-h-[72px] w-full rounded-md border border-line bg-surface px-3 py-2 text-sm" />
            <ReviewPictures taskId={task.id} files={pictures} onChange={setPictures} />
            <div className="flex gap-2">
              <Button variant="primary" disabled={!comment.trim() || review.isPending || upload.isPending}
                onClick={() => void undoable(t('task.sentBackUndo'), sendBack,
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
      <div className="flex flex-col gap-3 rounded-[10px] border border-info/25 bg-info-soft px-4 py-3">
        <span className="flex items-center gap-3 text-sm text-info"><StatusIcon status="in_review" size={20} /> {t('task.waitingReview', { name: reviewerName ?? '—' })}</span>
        {isDoer && <PullBack taskId={task.id} />}
        {!isDoer && <HandInSummary task={task} />}
      </div>
    )
  }
  if (task.status === 'done') {
    return (
      <div className="flex flex-col gap-3 rounded-[10px] border border-border bg-raised px-4 py-3 text-sm">
        <span className="flex items-center gap-3">
          <StatusIcon status="done" size={20} /> <span className="flex-1">{t('task.isDone')}</span>
          {isWorker && <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: task.id, patch: { status: 'in_progress' } })}>{t('task.reopen')}</Button>}
        </span>
        {isManagerRole(me) && <ExportStatus task={task} run={exporter} onAgain={() => setExporting(true)} />}
        <HandInSummary task={task} action={mayExport && (
          <Button size="sm" variant="primary" disabled={exporter.isPending} onClick={() => setExporting(true)}><Share2 /> {t('export.button')}</Button>
        )} />
        {mayExport && <ExportDialog task={task} open={exporting} onOpenChange={setExporting} onConfirm={(ids) => exporter.mutate(ids)} />}
      </div>
    )
  }
  if (!isWorker) return returned || null

  // What the التسليم box asks for and does not have yet counts as missing too.
  const needsLeft = (task.required_deliverables ?? []).filter((k) => !handed.some((d) => d.kind === k))
  const blocked = missing + needsLeft.length > 0
  // Said by name ("a file, the checklist (2)"), so nobody has to guess why the button is off.
  const left = [...needsLeft.map((k) => t(`task.need_${k}`)), ...(missing ? [`${t('task.checklist')} (${missing})`] : [])].join(t('task.listComma'))
  // My side is finished, but a colleague's private list is not.
  const waiting = !blocked && othersLeft > 0
  return (
    <div className="flex flex-col gap-2.5">
      {returned}
      <div className="flex flex-wrap items-center gap-3 rounded-[10px] border border-border p-4">
        <StatusIcon status={task.status} size={22} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <b className="text-sm font-semibold">{t(`status.${task.status}`)}</b>
          <span className={cn('text-xs leading-5', blocked ? 'font-medium text-accent-ink' : 'text-muted')}>
            {blocked ? t('task.stillMissing', { list: left }) : waiting ? t('task.waitingColleagues') : task.approval_required ? t('task.reviewNext', { name: reviewerName ?? '—' }) : t('task.noApprovalNeeded')}
          </span>
        </span>
        {confirming && !blocked && !waiting ? (
          // "Cancel" sits where the send button was, so a double tap never sends.
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-[13px] font-semibold">{t(task.approval_required ? 'handin.confirmSend' : 'handin.confirmDone')}</b>
            <Button variant="primary" disabled={handIn.isPending} onClick={() => handIn.mutate({ note: '', items: [] }, { onSettled: () => setConfirming(false) })}>
              {t(task.approval_required ? 'handin.confirmSendYes' : 'handin.confirmDoneYes')}
            </Button>
            <Button disabled={handIn.isPending} onClick={() => setConfirming(false)}>{t('common.cancel')}</Button>
          </div>
        ) : (
          <Button variant="primary" disabled={blocked || waiting || handIn.isPending} onClick={() => setConfirming(true)}>
            {task.approval_required ? <><Send className="rtl:-scale-x-100" /> {t('task.sendToReview')}</> : <><Check /> {t('task.markDone')}</>}
          </Button>
        )}
      </div>
    </div>
  )
}

/** For the doer while it waits for review: take it back. */
function PullBack({ taskId }: { taskId: string }) {
  const { t } = useT()
  const pull = usePullBack(taskId)
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-info/20 pt-3">
      <span className="min-w-0 flex-1 text-xs leading-5 text-muted">{t('handin.pullHint')}</span>
      <Button disabled={pull.isPending} onClick={() => pull.mutate()}><Undo2 className="rtl:-scale-x-100" /> {t('handin.pullBack')}</Button>
    </div>
  )
}

/** What a manager can do with someone else's task: remind, give it to someone else, or close it. */
function ManagerBar({ task, onReassign }: { task: Task; onReassign: (ids: string[]) => void }) {
  const { t, locale } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const update = useUpdateTask()
  const doers = assigneeIds(task)
  const people = doers.map((id) => byId.get(id)).filter(Boolean) as Profile[]
  const first = people[0]
  return (
    <div className="flex flex-col gap-3 rounded-[10px] border border-border p-4">
      {/* Who is on it: a card per person (face, full name, role), then where the task stands. */}
      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-muted">{t('task.workingOnLabel')}</span>
        {people.length ? (
          <div className="flex flex-wrap gap-2">
            {people.map((p) => (
              <span key={p.id} className="inline-flex min-w-0 items-center gap-2.5 rounded-full bg-raised py-1 pe-4 ps-1">
                <Avatar person={p} size={34} />
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="bidi truncate text-sm font-semibold">{p.full_name}{p.id === me.id && <span className="ms-1.5 text-xs font-normal text-muted">{t('common.you')}</span>}</span>
                  <span className="truncate text-[11.5px] text-muted">{t(`role.${p.role}`)}</span>
                </span>
              </span>
            ))}
          </div>
        ) : <span className="text-sm text-muted">{t('common.unassigned')}</span>}
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <StatusIcon status={task.status} size={15} />
          <span className="text-fg">{t(`status.${task.status}`)}</span>
          {task.due_at && <span>· {formatDue(task.due_at, locale)}</span>}
          {people.length > 0 && task.status !== 'done' && (
            task.acknowledged_at
              ? <span className="inline-flex items-center gap-1">· <Check className="size-3.5" />{t('task.gotItDone')}</span>
              : <span className="text-accent-ink">· {t('task.notOpened')}</span>
          )}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
      {first && (
        <a href={whatsappLink(first.phone ?? null, taskMessage(task.title, task.due_at ? formatDue(task.due_at, locale) : null, task.id, `${location.origin}${location.pathname}`))}
          target="_blank" rel="noreferrer"
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm hover:bg-raised"><MessageCircle className="size-4" />{t('task.remind')}</a>
      )}
      <PeoplePicker value={doers} onChange={(ids) => ids.length && onReassign(ids)} filter={(p) => canBeDoer(p) && canAssignTo(me, p)}>
        <span className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm hover:bg-raised"><UserRoundPen className="size-4" />{t('task.reassign')}</span>
      </PeoplePicker>
      <Button variant="primary" disabled={update.isPending} onClick={() => {
        const before = task.status
        void undoable(t('task.doneUndo'), () => update.mutateAsync({ id: task.id, patch: { status: 'done' } }).then(() => {}),
          () => update.mutateAsync({ id: task.id, patch: { status: before } }).then(() => {}))
      }}><Check /> {t('task.closeDone')}</Button>
      </div>
    </div>
  )
}

const selectCls ='h-8 max-w-[170px] truncate rounded-sm border border-transparent bg-transparent px-1 text-end text-sm hover:border-line disabled:opacity-80'

/** The company a task is for: its own, or else its project's (shown as "from the project"). */
function CompanyProp({ task, disabled, onChange }: { task: Task; disabled: boolean; onChange: (p: Partial<Task>) => void }) {
  const { t } = useT()
  const { data: companies = [] } = useCompanies()
  const { data: project } = useProject(task.project_id ?? undefined)
  if (!companies.length && !task.company_id) return null
  const fromProject = companies.find((c) => c.id === project?.company_id)
  return (
    <Prop label={t('companies.field')}>
      <select value={task.company_id ?? ''} disabled={disabled} className={selectCls} onChange={(e) => onChange({ company_id: e.target.value || null })}>
        <option value="">{fromProject ? t('companies.fromProject', { name: fromProject.name }) : t('companies.none')}</option>
        {companies.filter((c) => !c.archived_at || c.id === task.company_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </Prop>
  )
}

function ProjectField({ task, disabled, onChange }: { task: Task; disabled: boolean; onChange: (p: Partial<Task>) => void }) {
  const { t } = useT()
  const { data: projects = [] } = useProjects()
  return (
    <ProjectSearchPicker value={task.project_id ?? ''} disabled={disabled} placeholder={t('task.noProject')} label={t('task.project')}
      projects={projects.filter((p) => !p.archived_at || p.id === task.project_id)}
      onChange={(id) => { if (id !== (task.project_id ?? '')) onChange({ project_id: id || null, phase_id: null, column_id: null }) }} />
  )
}

const ACTIVITY_ICON: Record<Icon, LucideIcon> = {
  create: Plus, person: UserRound, status: CircleDot, date: CalendarClock, review: ClipboardCheck,
  time: Clock, tag: Tag, edit: Pencil, trash: Trash2, chat: MessageCircle,
}
const ACTIVITY_TONE: Record<Tone, string> = {
  neutral: 'bg-chip text-muted',
  good: 'bg-accent-soft text-accent-ink',
  info: 'bg-info-soft text-info',
  warn: 'bg-gold text-gold-fg',
  bad: 'bg-danger/10 text-danger',
}

function ActivityList({ taskId }: { taskId: string }) {
  const { t, locale, pick } = useT()
  const { data: items = [] } = useActivity(taskId)
  const { data: reviews = [] } = useReviews(taskId)
  const { byId, deptById } = usePeople()

  const views = describeActivity(items, {
    t: (k, v) => t(k, v), lang: locale, reviews,
    person: (id) => (id ? byId.get(id)?.full_name : null) ?? '—',
    department: (id) => pick(deptById.get(id)) ?? '—',
  })
  if (!views.length) return <p className="py-6 text-center text-sm text-muted">{t('activity.empty_task')}</p>

  let lastDay = ''
  return (
    <div className="flex flex-col gap-1">
      {views.map((a) => {
        const day = dayHeading(a.at, { t, lang: locale })
        const head = day !== lastDay
        lastDay = day
        const Icon = ACTIVITY_ICON[a.icon]
        const who = byId.get(a.actorId ?? '')
        return (
          <div key={a.id}>
            {head && <h4 className="mb-2 mt-4 text-xs font-semibold text-subtle first:mt-0">{day}</h4>}
            <div className="flex items-start gap-3 rounded-md px-1 py-2">
              <span className={cn('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full', ACTIVITY_TONE[a.tone])}><Icon className="size-3.5" /></span>
              <div className="min-w-0 flex-1 text-sm leading-6">
                <p><span className="font-semibold">{who?.full_name ?? '—'}</span> <span className="bidi">{a.text}</span></p>
                {(a.from || a.to) && (
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                    {a.from && <span className="rounded-sm bg-chip px-2 py-0.5 text-muted line-through decoration-subtle">{a.from}</span>}
                    {a.from && a.to && <ArrowRight className="size-3 text-subtle rtl:rotate-180" />}
                    {a.to && <span className="rounded-sm bg-chip px-2 py-0.5 font-semibold">{a.to}</span>}
                  </p>
                )}
                {a.note && <p className="bidi mt-1.5 rounded-md border-s-2 border-danger bg-raised px-3 py-2 text-sm">{a.note}</p>}
              </div>
              <span className="shrink-0 pt-1 text-xs text-subtle" dir="ltr">{timeOnly(a.at, locale)}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

const timeOnly = (ts: string, locale: 'ar' | 'en') =>
  new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' }).format(new Date(ts))
