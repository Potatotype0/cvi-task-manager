/** Parts of the task window: deadline + "Got it", extensions, hand-ins, file types. */
import { Camera, Check, Clock, FileUp, Folder, FolderSearch, Link2, PenLine, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/bits'
import { DropOverlay, uploadable, useFileDrop } from '@/components/ui/drop'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { formatDue, isPastDue } from '@/lib/dates'
import { useNow } from '@/lib/useNow'
import { canManageTask } from '@/lib/permissions'
import { BIG_FILE_TYPES, FILE_TYPES, assigneeIds, type FileType, type Task } from '@/lib/types'
import { acceptFor, fileMatches } from '@/lib/fileTypes'
import { DuePicker } from './DuePicker'
import { FolderPicker } from './FolderField'
import {
  DELIVERABLE_KINDS, useAcknowledge, useAddDeliverable, useAddPcloudPlaces, useDecideExtension, useDeliverables, useEditExtension, useExtensions,
  useRemoveDeliverable, useRequestExtension, useSetExtensionDate, type DeliverableKind,
} from './workApi'

const box = 'rounded-[10px] bg-surface p-4 shadow-[0_0_0_1px_hsl(var(--line))]'

/** Baghdad date + optional time → due_at. Empty date gives null. */
/** Deadline: one-tap choices, work days (no Fridays) and time. */
export function DueInput(props: { value: string | null; onChange: (dueAt: string | null) => void; disabled?: boolean; compact?: boolean; defaultTime?: string; placeholder?: string }) {
  return <DuePicker {...props} />
}

/** The deadline shown large, "Got it" for the assignee, "not opened" for the giver, extensions. */
export function DeadlineBanner({ task, hideGotIt = false }: { task: Task; /** The phone has "Got it" at the bottom of the screen. */ hideGotIt?: boolean }) {
  const { t, locale } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const ack = useAcknowledge()
  const { data: extensions = [] } = useExtensions(task.id)
  const decide = useDecideExtension(task.id)
  const setDate = useSetExtensionDate(task.id)
  // The request the manager is answering with their own date, and that date.
  const [otherFor, setOtherFor] = useState<string | null>(null)
  const [otherDue, setOtherDue] = useState<string | null>(null)
  const ask = useRequestExtension(task.id)
  const [asking, setAsking] = useState(false)
  const edit = useEditExtension(task.id)
  const [editing, setEditing] = useState<string | null>(null)

  const isAssignee = assigneeIds(task).includes(me.id)
  const isGiver = canManageTask(me, task)
  const now = useNow()
  const late = !!task.due_at && task.status !== 'done' && isPastDue(task, now)
  const pending = extensions.filter((e) => e.status === 'pending')

  if (!task.due_at && !task.assignee_id) return null
  // The date itself lives in the side column; this box appears only when there is something to do or it is late.
  const needsGotIt = isAssignee && !task.acknowledged_at && !hideGotIt
  const notOpened = !isAssignee && !!task.assignee_id && !task.acknowledged_at
  const canAsk = isAssignee && !!task.due_at && task.status !== 'done' && !asking && pending.length === 0
  if (!late && !needsGotIt && !notOpened && !canAsk && !asking && pending.length === 0) return null
  return (
    <div className={cn('flex flex-col gap-3 rounded-[10px] border', late ? 'border-accent/25 bg-accent-soft p-4 text-accent-ink' : 'border-border bg-raised px-4 py-2.5')}>
      <div className="flex flex-wrap items-center gap-3">
        <Clock className={cn('shrink-0', late ? 'size-5' : 'size-4 text-muted')} />
        <div className="flex-1">
          {late
            ? <div className="font-num text-base font-semibold">{t('task.deadline')} · {formatDue(task.due_at!, locale)}</div>
            : <div className="text-[13px] text-muted">{t('task.deadline')}</div>}
        </div>
        {needsGotIt && (
          <Button variant="primary" onClick={() => ack.mutate(task.id)} disabled={ack.isPending}><Check /> {t('task.gotIt')}</Button>
        )}
        {!isAssignee && task.assignee_id && !task.acknowledged_at && (
          <span className="rounded-full bg-surface px-3 py-1 text-xs font-medium text-accent-ink">{t('task.notOpened')}</span>
        )}
        {isAssignee && task.due_at && task.status !== 'done' && !asking && pending.length === 0 && (
          <Button variant="ghost" onClick={() => setAsking(true)}>{t('task.askMoreTime')}</Button>
        )}
      </div>
      {asking && (
        <ExtensionForm action={t('task.askMoreTime')} busy={ask.isPending} onCancel={() => setAsking(false)}
          onSend={(v) => ask.mutate(v, { onSuccess: () => setAsking(false) })} />
      )}
      {pending.map((e) => editing === e.id ? (
        <ExtensionForm key={e.id} due={e.new_due_at} why={e.reason} action={t('task.extensionSave')} busy={edit.isPending} onCancel={() => setEditing(null)}
          onSend={(v) => edit.mutate({ id: e.id, ...v }, { onSuccess: () => setEditing(null) })} />
      ) : (
        <div key={e.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-surface p-3 text-sm text-fg">
          <span className="basis-full leading-6 md:flex-1 md:basis-0">
            {t('task.extensionPending', { name: byId.get(e.requested_by ?? '')?.full_name ?? '—', date: formatDue(e.new_due_at, locale) })}
            <span className="bidi block text-xs text-muted">{e.reason}</span>
          </span>
          {e.requested_by === me.id && isAssignee && task.status !== 'done' && (
            <Button variant="ghost" onClick={() => setEditing(e.id)}><PenLine /> {t('common.edit')}</Button>
          )}
          {isGiver && (
            <>
              <Button variant="ink" onClick={() => decide.mutate({ id: e.id, approve: true })}>{t('task.approveExtension')}</Button>
              <Button variant="ghost" onClick={() => { setOtherFor(e.id); setOtherDue(task.due_at) }}>{t('task.otherDate')}</Button>
              <Button variant="ghost" onClick={() => decide.mutate({ id: e.id, approve: false })}>{t('task.declineExtension')}</Button>
            </>
          )}
          {isGiver && otherFor === e.id && (
            <div className="flex w-full flex-wrap items-center gap-2 border-t border-border pt-2">
              <span className="text-xs text-muted">{t('task.otherDateLabel')}</span>
              <div className="min-w-[220px] flex-1"><DuePicker value={otherDue} onChange={setOtherDue} /></div>
              <Button variant="ink" disabled={!otherDue || setDate.isPending}
                onClick={() => otherDue && setDate.mutate({ id: e.id, due: otherDue }, { onSuccess: () => setOtherFor(null) })}>
                {t('task.otherDateSave')}
              </Button>
              <Button variant="ghost" onClick={() => setOtherFor(null)}>{t('common.cancel')}</Button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

/** The new date and the reason: for asking, and for changing a request that still waits. */
function ExtensionForm({ due = null, why = '', action, busy, onSend, onCancel }: {
  due?: string | null; why?: string; action: string; busy: boolean
  onSend: (v: { newDueAt: string; reason: string }) => void; onCancel: () => void
}) {
  const { t } = useT()
  const [newDue, setNewDue] = useState<string | null>(due)
  const [reason, setReason] = useState(why)
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface p-3 text-fg">
      <label className="text-xs text-muted">{t('task.extensionNewDate')}</label>
      <DueInput value={newDue} onChange={setNewDue} />
      <textarea value={reason} onChange={(e) => setReason(e.target.value)} dir="auto" placeholder={t('task.extensionReason')} aria-label={t('task.extensionReason')}
        className="bidi min-h-[60px] rounded-md border border-line bg-surface px-3 py-2 text-sm" />
      <div className="flex gap-2">
        <Button variant="primary" disabled={!newDue || !reason.trim() || busy} onClick={() => onSend({ newDueAt: newDue!, reason: reason.trim() })}>{action}</Button>
        <Button variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
      </div>
    </div>
  )
}

/** Chips to choose what finishing needs (creating or editing a task). "File" opens the file types. */
export function NeedsPicker({ value, onChange, fileTypes = [], onFileTypes, disabled }: {
  value: DeliverableKind[]; onChange: (v: DeliverableKind[]) => void
  fileTypes?: FileType[]; onFileTypes?: (v: FileType[]) => void; disabled?: boolean
}) {
  const { t } = useT()
  const chipCls = (on: boolean) => cn('press h-8 rounded-md px-3 text-[13px] disabled:opacity-60', on ? 'bg-fg text-bg' : 'bg-raised text-fg')
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {DELIVERABLE_KINDS.map((k) => {
          const on = value.includes(k)
          return (
            <button key={k} type="button" disabled={disabled} aria-pressed={on}
              onClick={() => {
                onChange(on ? value.filter((x) => x !== k) : [...value, k])
                if (k === 'file' && on && fileTypes.length) onFileTypes?.([])
              }}
              className={chipCls(on)}>
              {t(`task.need_${k}`)}
            </button>
          )
        })}
      </div>
      {value.includes('file') && onFileTypes && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-raised/60 p-1.5">
          <span className="px-1.5 text-xs text-muted">{t('task.fileTypes')}</span>
          {FILE_TYPES.map((ft) => {
            const on = fileTypes.includes(ft)
            return (
              <button key={ft} type="button" disabled={disabled} aria-pressed={on}
                onClick={() => onFileTypes(on ? fileTypes.filter((x) => x !== ft) : [...fileTypes, ft])}
                className={cn(chipCls(on), !on && 'bg-surface')}>
                {on && <Check className="me-1 inline size-3.5" />}{t(`task.fileType_${ft}`)}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** What the assignee hands in: file (or camera photo), link, written answer. */
export function Deliverables({ task }: { task: Task }) {
  const { t } = useT()
  const me = useMe()
  const { data: items = [] } = useDeliverables(task.id)
  const add = useAddDeliverable(task.id)
  const remove = useRemoveDeliverable(task.id)
  const addPlaces = useAddPcloudPlaces(task.id)
  const [picking, setPicking] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const camRef = useRef<HTMLInputElement>(null)
  const [link, setLink] = useState('')
  const [fileLink, setFileLink] = useState('')
  const [answer, setAnswer] = useState('')
  const needs = task.required_deliverables ?? []
  const types = task.required_file_types ?? []
  const isAssignee = assigneeIds(task).includes(me.id)
  // Nothing special asked for: he can still attach his work, for the reviewer to open.
  const optional = !needs.length && isAssignee && task.approval_required && task.status !== 'done'
  const takesFile = needs.includes('file') || optional
  // The person handing in can drop files from the computer anywhere on this box.
  const { over, dropProps } = useFileDrop((files) => files.forEach((f) => add.mutate({ kind: 'file', file: f })),
    isAssignee && task.status !== 'done' && takesFile)
  if (!needs.length && !items.length && !optional) return null
  const has = (k: DeliverableKind) => items.some((d) => d.kind === k)
  // A pCloud link or folder handed in as the file counts for any type; a pCloud file counts for its own type.
  const hasType = (ft: FileType) => items.some((d) => d.kind === 'file' && (
    d.attachments ? fileMatches(d.attachments.name, ft)
    : d.pcloud_id != null ? (d.pcloud_is_folder || fileMatches(d.name ?? d.path ?? '', ft))
    : !!d.link))
  const bigFiles = types.some((ft) => BIG_FILE_TYPES.includes(ft))
  const onFiles = (files?: FileList | null) => { for (const f of uploadable(Array.from(files ?? []))) add.mutate({ kind: 'file', file: f }) }

  return (
    <section className={cn(box, 'relative')} {...dropProps}>
      <DropOverlay show={over} label={t('drop.handIn')} />
      <h3 className="mb-1 text-sm font-semibold">{t('task.handIn')}</h3>
      {optional && <p className="mb-3 text-xs leading-5 text-muted">{t('handin.whereHint')}</p>}
      {needs.length > 0 && <p className="mb-3 flex flex-wrap gap-1.5 text-xs text-muted">
        {t('task.needs')}:
        {needs.map((k) => (
          <span key={k} className={cn('rounded-md px-2 py-0.5', has(k) ? 'bg-fg text-bg' : 'bg-raised text-fg')}>
            {has(k) && <Check className="me-1 inline size-3" />}{t(`task.need_${k}`)}
          </span>
        ))}
        {types.map((ft) => (
          <span key={ft} className={cn('rounded-md px-2 py-0.5', hasType(ft) ? 'bg-fg text-bg' : 'bg-surface text-fg shadow-[0_0_0_1px_hsl(var(--line))]')}>
            {hasType(ft) && <Check className="me-1 inline size-3" />}{t(`task.fileType_${ft}`)}
          </span>
        ))}
      </p>}
      <ul className="mb-3 flex flex-col gap-1.5">
        {items.map((d) => (
          <li key={d.id} className="flex items-center gap-2 rounded-md bg-raised px-3 py-2 text-sm">
            {d.pcloud_is_folder ? <Folder className="size-4" /> : d.kind === 'link' ? <Link2 className="size-4" /> : d.kind === 'file' ? <FileUp className="size-4" /> : <PenLine className="size-4" />}
            <span className="bidi min-w-0 flex-1 truncate">
              {d.pcloud_id != null ? <span dir="ltr" className="font-mono text-[12px]" title={d.path ?? ''}>{d.path}</span>
                : d.kind === 'link' ? <a href={d.link ?? '#'} target="_blank" rel="noreferrer" className="underline">{d.link}</a>
                : d.kind === 'file' ? (d.attachments?.name ?? <a href={d.link ?? '#'} target="_blank" rel="noreferrer" className="underline">{d.link}</a>) : d.answer}
            </span>
            {d.created_by === me.id && task.status !== 'done' && (
              <button aria-label={t('common.remove')} onClick={() => remove.mutate(d.id)} className="text-muted hover:text-fg"><Trash2 className="size-4" /></button>
            )}
          </li>
        ))}
      </ul>
      {isAssignee && task.status !== 'done' && (
        <div className="flex flex-col gap-2">
          {takesFile && (
            <div className="flex flex-wrap gap-2">
              <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onFiles(e.target.files)} />
              <input ref={fileRef} type="file" multiple accept={acceptFor(types)} hidden onChange={(e) => { onFiles(e.target.files); e.target.value = '' }} />
              {(!types.length || types.includes('image')) && <Button onClick={() => camRef.current?.click()} disabled={add.isPending}><Camera /> {t('task.takePhoto')}</Button>}
              <Button onClick={() => fileRef.current?.click()} disabled={add.isPending}><FileUp /> {t('task.uploadFile')}</Button>
              <Button onClick={() => setPicking(true)} disabled={addPlaces.isPending}><FolderSearch /> {t('handin.choose')}</Button>
            </div>
          )}
          {needs.includes('file') && (
            <form className="flex flex-col gap-1.5" onSubmit={(e) => { e.preventDefault(); fileLink.trim() && add.mutate({ kind: 'file', link: fileLink.trim() }, { onSuccess: () => setFileLink('') }) }}>
              <span className="flex items-center gap-1 text-xs text-muted">{t('task.addLink')} · pCloud <InfoTip text={bigFiles ? t('task.bigFileHint') : t('task.fileLinkHint')} /></span>
              <div className="flex gap-2">
                <input value={fileLink} onChange={(e) => setFileLink(e.target.value)} type="url" dir="ltr" placeholder="https://u.pcloud.link/…"
                  className="h-9 min-w-0 flex-1 rounded-md border border-line bg-surface px-3 text-sm" />
                <Button type="submit" disabled={!fileLink.trim() || add.isPending}>{t('task.addLink')}</Button>
              </div>
            </form>
          )}
          {needs.includes('link') && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); link.trim() && add.mutate({ kind: 'link', link: link.trim() }, { onSuccess: () => setLink('') }) }}>
              <input value={link} onChange={(e) => setLink(e.target.value)} type="url" dir="ltr" placeholder="https://"
                className="h-9 min-w-0 flex-1 rounded-md border border-line bg-surface px-3 text-sm" />
              <Button type="submit" disabled={!link.trim() || add.isPending}>{t('task.addLink')}</Button>
            </form>
          )}
          {needs.includes('answer') && (
            <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); answer.trim() && add.mutate({ kind: 'answer', answer: answer.trim() }, { onSuccess: () => setAnswer('') }) }}>
              <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} dir="auto" placeholder={t('task.addAnswer')}
                className="bidi min-h-[64px] rounded-md border border-line bg-surface px-3 py-2 text-sm" />
              <Button type="submit" className="self-start" disabled={!answer.trim() || add.isPending}>{t('task.addAnswer')}</Button>
            </form>
          )}
        </div>
      )}
      <FolderPicker open={picking} onOpenChange={setPicking} allowFiles
        onPick={({ folder, files }) => addPlaces.mutate([
          ...(folder ? [{ id: folder.id ?? 0, folder: true, path: folder.path, name: folder.path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || folder.path }] : []),
          ...files.map((f) => ({ id: f.file_id, folder: false, path: f.path, name: f.name, ext: f.ext, size: f.size })),
        ])} />
    </section>
  )
}
