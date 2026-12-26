/**
 * Phone, inside a task: the time left as one line, three tabs (work, files, chat) and the next step always at
 * the bottom. The sections themselves are the same ones the computer shows.
 */
import { AlertCircle, ArrowRight, Check, Copy, Info, MessageCircle, MoreHorizontal, Share2, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { openImages } from '@/components/ImageViewer'
import { undoable } from '@/components/UndoToast'
import { Menu, MenuItem } from '@/components/ui/menu'
import { useMe } from '@/features/auth/AuthProvider'
import { useComments } from '@/features/comments/api'
import { TaskChat } from '@/features/comments/TaskChat'
import { ReturnedPictures, ReviewPictures } from '@/features/markup/pieces'
import { usePeople } from '@/features/people/api'
import { useAttachments, useReview, useReviews, useSignedUrls, useUpdateTask, useUploadAttachments } from '@/features/tasks/api'
import { Checklist } from '@/features/tasks/Checklist'
import { ExportDialog, ExportStatus } from '@/features/tasks/Export'
import { canExport, useExportTask } from '@/features/tasks/exportsApi'
import { Files } from '@/features/tasks/Files'
import { HandInSummary } from '@/features/tasks/HandIn'
import { Overtime } from '@/features/tasks/Overtime'
import { useTaskPcloudFiles } from '@/features/tasks/pcloudFilesApi'
import { RichText } from '@/features/tasks/RichText'
import { TaskParts } from '@/features/tasks/TaskParts'
import { DeadlineBanner, Deliverables } from '@/features/tasks/TaskWork'
import { taskMessage, whatsappLink } from '@/features/tasks/whatsapp'
import { useAcknowledge, useDeliverables, usePullBack } from '@/features/tasks/workApi'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { daysBetween, formatDue, isPastDue, todayISO } from '@/lib/dates'
import { isManagerRole } from '@/lib/permissions'
import { assigneeIds, ownerIds, type Project, type Task } from '@/lib/types'
import { useNow } from '@/lib/useNow'
import { SendButton } from './handIn'
import { Act, BottomSheet } from './parts'

type Tab = 'work' | 'files' | 'chat'
export interface PhoneTaskProps {
  task: Task; project?: Project | null; manage: boolean; review: boolean; isAssignee: boolean; canWork: boolean
  /** Built by the task window: the title (editable for a manager), who/when/status, where the files are, the history. */
  titleField: ReactNode; properties: ReactNode; where: ReactNode; activity: ReactNode; parent?: ReactNode
  onDescription: (json: Task['description']) => void; onTrash: () => void; onCopyLink: () => void; onBack: () => void
  /** Beside the list (open Fold): no back button. */
  pane?: boolean
}

export function PhoneTask(p: PhoneTaskProps) {
  const { task, project } = p
  const { t, locale } = useT()
  const { byId } = usePeople()
  const me = useMe()
  const review = useReview()
  const [tab, setTab] = useState<Tab>('work')
  const [details, setDetails] = useState(false)
  const [history, setHistory] = useState(false)
  const { data: chat = [] } = useComments(task.id)
  const { data: cloud = [] } = useTaskPcloudFiles(task.id)
  const { data: uploads = [] } = useAttachments(task.id)
  const { data: reviews = [] } = useReviews(task.id)
  const exporter = useExportTask(task.id)
  const [exporting, setExporting] = useState<false | 'export' | 'approve'>(false)
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => { setTab('work'); setDetails(false); setHistory(false) }, [task.id])
  // The chat opens on its newest message.
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    if (tab !== 'chat') { el.scrollTop = 0; return }
    const f = requestAnimationFrame(() => { el.scrollTop = el.scrollHeight })
    return () => cancelAnimationFrame(f)
  }, [tab, chat.length, task.id])

  const approveThen = async (ids: string[]) => {
    // Approved first; if pCloud then fails, the approval stands and the export can be tried again.
    try { await review.mutateAsync({ taskId: task.id, decision: 'approved' }) } catch { return }
    exporter.mutate(ids)
  }
  const first = (id: string | null | undefined) => byId.get(id ?? '')?.full_name
  const who = assigneeIds(task).map(first).filter(Boolean).join(t('phone.comma')) || t('common.unassigned')
  const last = reviews[reviews.length - 1]
  const open = task.status !== 'in_review' && task.status !== 'done'
  const files = cloud.length + uploads.length
  const person = byId.get(assigneeIds(task)[0] ?? '')
  const wa = whatsappLink(person?.phone ?? null, taskMessage(task.title, task.due_at ? formatDue(task.due_at, locale) : null, task.id, `${window.location.origin}${window.location.pathname}`))
  const icon = 'press grid size-12 shrink-0 place-items-center rounded-xl [&_svg]:size-6'
  const tabs: { key: Tab; label: string; n: number }[] = [{ key: 'work', label: t('phone.work'), n: 0 }, { key: 'files', label: t('phone.files'), n: files }, { key: 'chat', label: t('chat.title'), n: chat.length }]

  const description = (
      <section>
        <h3 className="mb-1 text-[17px] font-bold">{t('task.description')}</h3>
        <RichText value={task.description} editable={p.manage} placeholder={t('task.descriptionPlaceholder')} onSave={p.onDescription} />
      </section>
  )

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <header className={cn('flex shrink-0 items-center gap-1 pt-[calc(8px+var(--sat))]', p.pane ? 'px-5' : 'px-2')}>
        {!p.pane && <button type="button" onClick={p.onBack} aria-label={t('common.back')} className={icon}><ArrowRight className="ltr:rotate-180" /></button>}
        <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-muted"><bdi>{project?.name ?? t('task.noProject')}</bdi></span>
        <Menu trigger={<button type="button" aria-label={t('common.more')} className={icon}><MoreHorizontal /></button>}>
          <MenuItem onSelect={() => setDetails(true)}><Info /> {t('task.details')}</MenuItem>
          <MenuItem onSelect={p.onCopyLink}><Copy /> {t('task.copyLink')}</MenuItem>
          <MenuItem onSelect={() => window.open(wa, '_blank', 'noopener')}><MessageCircle /> {t('whatsapp.send')}</MenuItem>
          {p.manage && <MenuItem danger onSelect={p.onTrash}><Trash2 /> {t('common.moveToTrash')}</MenuItem>}
        </Menu>
      </header>

      <div ref={scroller} className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="px-5 pt-1">
          {p.parent}
          <div className="rtl:[&>*]:!text-right">{p.titleField}</div>
          <button type="button" onClick={() => setDetails(true)} className="block w-full py-1 text-start text-sm leading-6 text-muted">
            {task.given_by && first(task.given_by) ? t('phone.fromTo', { from: first(task.given_by), to: who }) : who}
          </button>
          <TimeLine task={task} />
        </div>
        <div role="tablist" className="sticky top-0 z-20 mt-2 flex gap-6 border-b border-border bg-surface px-5">
          {tabs.map((x) => (
            <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} onClick={() => setTab(x.key)}
              className={cn('h-[52px] border-b-[3px] text-base tabular-nums', tab === x.key ? 'border-fg font-bold' : 'border-transparent font-medium text-muted')}>
              {x.label}{x.n > 0 && ` ${x.n}`}
            </button>
          ))}
        </div>

        {tab === 'work' && (
          <div className="flex flex-col gap-5 px-5 pb-8 pt-4">
            {open && last?.decision === 'changes_requested' && last.comment && (
              <div className="flex gap-3 rounded-xl bg-accent-soft px-4 py-3 text-[15px] leading-7 text-accent-ink">
                <Undo2 className="mt-1.5 size-4 shrink-0 rtl:-scale-x-100" />
                <div className="flex min-w-0 flex-col gap-2">
                  <span><b className="font-semibold">{t('task.changesFrom', { name: first(last.reviewer_id) ?? '—' })}</b> <span className="bidi">{last.comment}</span></span>
                  <ReturnedPictures taskId={task.id} reviewId={last.id} />
                </div>
              </div>
            )}
            <DeadlineBanner task={task} hideGotIt />
            {task.status === 'done' && isManagerRole(me) && <ExportStatus task={task} run={exporter} onAgain={() => setExporting('export')} />}
            {!open && <><HandInPicture task={task} /><HandInSummary task={task} /></>}
            {!!task.description && description}
            <Checklist key={task.id} task={task} manage={p.manage} canWork={p.canWork} />
            <TaskParts task={task} manage={p.manage} />
            {open && <Deliverables task={task} />}
            {/* Nothing written yet: only a manager can write it, and the work comes first. */}
            {p.manage && !task.description && description}
            <Overtime task={task} />
          </div>
        )}
        {tab === 'files' && <div className="flex flex-col gap-5 px-5 pb-8 pt-4">{p.where}<Files taskId={task.id} canManage={p.manage} /></div>}
        {tab === 'chat' && (
          <div className="flex min-h-[calc(100%-190px)] flex-col justify-end px-4 pt-3">
            {history ? p.activity : <TaskChat task={task} />}
            <button type="button" onClick={() => setHistory(!history)} className="mx-auto min-h-11 px-3 text-[13px] text-muted underline underline-offset-4">{t(history ? 'chat.title' : 'task.activity')}</button>
          </div>
        )}
      </div>

      {tab !== 'chat' && <NextStep {...p} exporter={exporter} onExport={setExporting} whatsapp={wa} />}
      <ExportDialog task={task} open={!!exporting} onOpenChange={(o) => !o && setExporting(false)} approve={exporting === 'approve'} onConfirm={exporting === 'approve' ? (ids) => void approveThen(ids) : (ids) => exporter.mutate(ids)} />
      <BottomSheet open={details} onOpenChange={setDetails} title={t('task.details')} sub={task.title}>{p.properties}</BottomSheet>
    </div>
  )
}

/** From the day it was given to its deadline, like a dimension line on a drawing, with now marked on it. */
function TimeLine({ task }: { task: Task }) {
  const { t, locale } = useT()
  const now = useNow()
  if (!task.due_at || task.status === 'done') return null
  const from = Date.parse(task.start_at ?? task.created_at), to = Date.parse(task.due_at)
  const late = isPastDue(task, now)
  const at = late ? 100 : to > from ? Math.min(92, Math.max(4, ((now - from) / (to - from)) * 100)) : 50
  const hours = Math.floor((to - now) / 36e5)
  const text = late ? t('home.lateDays', { count: Math.max(0, daysBetween(task.due_date ?? todayISO(), todayISO())) })
    : hours < 1 ? t('phone.leftMinutes') : hours < 24 ? t('phone.leftHours', { count: hours }) : t('phone.leftDays', { count: Math.round(hours / 24) })
  const day = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Asia/Baghdad' })
  const tick = (cls: string) => <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" className={cn('absolute top-[26px]', cls)}><path d="M2 14L14 2" stroke="currentColor" strokeWidth="2.8" /></svg>
  return (
    <div role="img" aria-label={`${text}. ${formatDue(task.due_at, locale)}`} className={cn('relative mt-1 h-[74px] tabular-nums', late && 'text-accent-ink')}>
      <span className="absolute inset-x-1.5 top-[33px] h-0.5 bg-subtle" />
      <span className="absolute end-1.5 top-8 h-1 bg-current" style={{ insetInlineStart: late ? 6 : `${at}%` }} />
      {tick('-start-0.5 text-subtle')}{tick('-end-0.5')}
      {!late && <svg aria-hidden width="20" height="14" viewBox="0 0 20 14" className="absolute top-[17px] ltr:-translate-x-1/2 rtl:translate-x-1/2" style={{ insetInlineStart: `${at}%` }}><path d="M0 0h20L10 14z" fill="currentColor" /></svg>}
      {/* The words sit over the longer side, clear of the marker. */}
      <b className="absolute top-0 whitespace-nowrap text-[17px] font-bold leading-6" style={late || at <= 58 ? { insetInlineEnd: 6 } : { insetInlineEnd: `calc(${100 - at}% + 16px)` }}>{text}</b>
      <span className="absolute start-0 top-12 text-[13px] text-muted">{t(task.start_at ? 'phone.starts' : 'phone.given', { day: day.format(new Date(from)) })}</span>
      <span className="absolute end-0 top-12 text-[13px] font-semibold">{formatDue(task.due_at, locale)}</span>
    </div>
  )
}

/** The first handed-in picture, large: usually the drawing itself is what has to be judged. */
function HandInPicture({ task }: { task: Task }) {
  const { data: handed = [] } = useDeliverables(task.id)
  const pics = handed.flatMap((d) => (d.attachments && /\.(jpe?g|png|webp|gif|bmp)$/i.test(d.attachments.name) ? [d.attachments] : []))
  const { data: urls = {} } = useSignedUrls(pics.map((x) => x.path))
  const shown = pics.filter((x) => urls[x.path])
  if (!shown.length) return null
  return (
    <button type="button" onClick={() => openImages(shown.map((x) => ({ url: urls[x.path], name: x.name })), 0)} className="block w-full overflow-hidden rounded-2xl bg-chip">
      <img src={urls[shown[0].path]} alt={shown[0].name} className="max-h-[46vh] w-full object-contain" />
    </button>
  )
}

/** The one next step for whoever is looking, always in the same place. */
function NextStep({ task, manage, review: mayReview, isAssignee, exporter, onExport, whatsapp }: PhoneTaskProps & { exporter: ReturnType<typeof useExportTask>; onExport: (m: 'export' | 'approve') => void; whatsapp: string }) {
  const { t } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const review = useReview()
  const update = useUpdateTask()
  const ack = useAcknowledge()
  const pull = usePullBack(task.id)
  const upload = useUploadAttachments(task.id)
  const { data: handed = [] } = useDeliverables(task.id)
  const [asking, setAsking] = useState(false)
  const [comment, setComment] = useState('')
  const [pictures, setPictures] = useState<File[]>([])
  useEffect(() => { setAsking(false); setComment(''); setPictures([]) }, [task.id])
  const mayExport = isManagerRole(me) && handed.some(canExport)
  const to = (status: Task['status']) => update.mutateAsync({ id: task.id, patch: { status } }).then(() => {})
  const owners = ownerIds(task).map((id) => byId.get(id)?.full_name).filter(Boolean).join(t('phone.comma')) || '—'
  const sendBack = async () => {
    const images = pictures.length ? await upload.mutateAsync(pictures) : []
    await review.mutateAsync({ taskId: task.id, decision: 'changes_requested', comment, images })
    setAsking(false); setComment(''); setPictures([])
  }

  let body: ReactNode = null
  if (task.status === 'in_review' && mayReview) {
    body = (
      <>
        <Act big className="w-full" disabled={review.isPending} onClick={() => void undoable(t('task.approvedUndo'), () => review.mutateAsync({ taskId: task.id, decision: 'approved' }).then(() => {}), () => to('in_review'))}><Check /> {t('task.approve')}</Act>
        <div className={cn('grid gap-2', mayExport ? 'grid-cols-[1.4fr_1fr]' : 'grid-cols-1')}>
          {mayExport && <Act kind="line" disabled={review.isPending} onClick={() => onExport('approve')} className="px-2"><Share2 /> {t('export.approveAnd')}</Act>}
          <Act kind="line" onClick={() => setAsking(true)} className="px-2"><Undo2 className="rtl:-scale-x-100" /> {t('phone.sendBack')}</Act>
        </div>
      </>
    )
  } else if (task.status === 'in_review') {
    body = (
      <div className="flex min-h-[54px] items-center justify-between gap-3">
        <b className="text-[15px] font-semibold text-info">{t('task.waitingReview', { name: owners })}</b>
        {isAssignee && <Act kind="line" disabled={pull.isPending} onClick={() => pull.mutate()}>{t('handin.pullBack')}</Act>}
      </div>
    )
  } else if (task.status === 'done') {
    body = (isAssignee || manage) && (
      <div className={cn('grid gap-2', mayExport ? 'grid-cols-[1.6fr_1fr]' : 'grid-cols-1')}>
        {mayExport && <Act big disabled={exporter.isPending} onClick={() => onExport('export')}><Share2 /> {t('export.button')}</Act>}
        <Act big kind="line" className="text-[15px]" disabled={update.isPending} onClick={() => void to('in_progress').catch(() => {})}>{t('task.reopen')}</Act>
      </div>
    )
  } else if (isAssignee) {
    body = !task.acknowledged_at
      ? <Act big className="w-full" disabled={ack.isPending} onClick={() => ack.mutate(task.id)}><Check /> {t('phone.gotIt')}</Act>
      : <SendButton key={task.id} task={task} />
  } else if (manage) {
    body = (
      <div className="grid grid-cols-2 gap-2">
        <a href={whatsapp} target="_blank" rel="noreferrer" className="press inline-flex min-h-[54px] items-center justify-center gap-2 rounded-[10px] border border-subtle text-[15px] font-semibold"><MessageCircle className="size-[19px]" /> {t('phone.remind')}</a>
        <Act big className="text-[15px]" disabled={update.isPending} onClick={() => { const before = task.status; void undoable(t('task.doneUndo'), () => to('done'), () => to(before)).catch(() => {}) }}><Check /> {t('task.closeDone')}</Act>
      </div>
    )
  }
  if (!body) return null
  return (
    <div className="flex shrink-0 flex-col gap-2 border-t border-border bg-surface px-5 pb-3.5 pt-3 [@media(max-height:479px)]:flex-row [@media(max-height:479px)]:py-2 [@media(max-height:479px)]:[&>*]:flex-1">
      {body}
      <BottomSheet open={asking} onOpenChange={setAsking} title={t('phone.whatToChange')} sub={task.title}
        footer={<Act big disabled={!comment.trim() || review.isPending || upload.isPending} onClick={() => void undoable(t('task.sentBackUndo'), sendBack, () => to('in_review')).catch(() => {})}>{t('task.requestChanges')}</Act>}>
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} dir={comment ? 'auto' : undefined} placeholder={t('task.changesComment')} aria-label={t('task.changesComment')}
          className="bidi mb-3 min-h-[110px] w-full rounded-xl border border-subtle bg-surface px-3.5 py-3 text-base leading-7" />
        <ReviewPictures taskId={task.id} files={pictures} onChange={setPictures} />
        {!comment.trim() && pictures.length > 0 && <p className="mt-2 flex items-center gap-1.5 text-[13px] text-accent-ink"><AlertCircle className="size-4" />{t('errors.commentRequired')}</p>}
      </BottomSheet>
    </div>
  )
}
