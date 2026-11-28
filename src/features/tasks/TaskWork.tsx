/** v0.1 parts of the task panel: deadline + "Got it", extensions, tagged people, hand-ins, labels. */
import { Camera, Check, Clock, FileUp, Link2, PenLine, Trash2, UserPlus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Avatar } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { formatDue, toDueAt } from '@/lib/dates'
import { canManageTask, canTagPeople } from '@/lib/permissions'
import { taggedIds, type Task } from '@/lib/types'
import { PeoplePicker } from './pickers'
import {
  DELIVERABLE_KINDS, useAcknowledge, useAddDeliverable, useDecideExtension, useDeliverables, useExtensions,
  useLabels, useRemoveDeliverable, useRequestExtension, useSetTaskLabels, useTagPerson, useTaskLabels, type DeliverableKind,
} from './workApi'

const box = 'rounded-xl bg-surface p-4 shadow-[0_0_0_1px_rgb(var(--line))]'

/** Baghdad date + optional time → due_at. Empty date gives null. */
export function DueInput({ value, onChange, disabled }: { value: string | null; onChange: (dueAt: string | null) => void; disabled?: boolean }) {
  const { t } = useT()
  const parts = value ? baghdadParts(value) : null
  const [date, setDate] = useState(parts?.date ?? '')
  const [time, setTime] = useState(parts?.time === '16:00' ? '' : parts?.time ?? '')
  const emit = (d: string, tm: string) => onChange(d ? toDueAt(d, tm || undefined) : null)
  return (
    <div className="flex items-center gap-1.5">
      {/* Past dates are allowed: managers record late work too. */}
      <input type="date" value={date} disabled={disabled}
        onChange={(e) => { setDate(e.target.value); emit(e.target.value, time) }}
        className="h-9 rounded-md border border-line bg-surface px-2 font-num text-sm disabled:opacity-70" />
      <input type="time" value={time} disabled={disabled || !date} title={t('task.deadlineHint')} aria-label={t('task.deadlineTime')}
        onChange={(e) => { setTime(e.target.value); emit(date, e.target.value) }}
        className="h-9 w-[118px] rounded-md border border-line bg-surface px-2 font-num text-sm disabled:opacity-50" />
    </div>
  )
}

function baghdadParts(iso: string) {
  const d = new Date(new Date(iso).getTime() + 3 * 3600_000).toISOString()
  return { date: d.slice(0, 10), time: d.slice(11, 16) }
}

/** The deadline shown large, "Got it" for the assignee, "not opened" for the giver, extensions. */
export function DeadlineBanner({ task }: { task: Task }) {
  const { t, locale } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const ack = useAcknowledge()
  const { data: extensions = [] } = useExtensions(task.id)
  const decide = useDecideExtension(task.id)
  const ask = useRequestExtension(task.id)
  const [asking, setAsking] = useState(false)
  const [newDue, setNewDue] = useState<string | null>(null)
  const [reason, setReason] = useState('')

  const isAssignee = task.assignee_id === me.id
  const isGiver = canManageTask(me, task)
  const late = !!task.due_at && task.status !== 'done' && new Date(task.due_at) < new Date()
  const pending = extensions.filter((e) => e.status === 'pending')

  if (!task.due_at && !task.assignee_id) return null
  return (
    <div className={cn('flex flex-col gap-3 rounded-xl p-4', late ? 'bg-accent-soft text-accent-ink' : 'bg-sand')}>
      <div className="flex flex-wrap items-center gap-3">
        <Clock className="size-5 shrink-0" />
        <div className="flex-1">
          <div className="text-xs opacity-80">{t('task.deadline')}</div>
          <div className="font-num text-lg font-semibold">{task.due_at ? formatDue(task.due_at, locale) : '—'}</div>
        </div>
        {isAssignee && !task.acknowledged_at && (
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
        <div className="flex flex-col gap-2 rounded-lg bg-surface p-3 text-fg">
          <label className="text-xs text-muted">{t('task.extensionNewDate')}</label>
          <DueInput value={newDue} onChange={setNewDue} />
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} dir="auto" placeholder={t('task.extensionReason')}
            className="bidi min-h-[60px] rounded-md border border-line bg-surface px-3 py-2 text-sm" />
          <div className="flex gap-2">
            <Button variant="primary" disabled={!newDue || !reason.trim() || ask.isPending}
              onClick={() => ask.mutate({ newDueAt: newDue!, reason }, { onSuccess: () => { setAsking(false); setReason(''); setNewDue(null) } })}>
              {t('task.askMoreTime')}
            </Button>
            <Button variant="ghost" onClick={() => setAsking(false)}>{t('common.cancel')}</Button>
          </div>
        </div>
      )}
      {pending.map((e) => (
        <div key={e.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-surface p-3 text-sm text-fg">
          <span className="flex-1">
            {t('task.extensionPending', { name: byId.get(e.requested_by ?? '')?.full_name ?? '—', date: formatDue(e.new_due_at, locale) })}
            <span className="bidi block text-xs text-muted">{e.reason}</span>
          </span>
          {isGiver && (
            <>
              <Button variant="ink" onClick={() => decide.mutate({ id: e.id, approve: true })}>{t('task.approveExtension')}</Button>
              <Button variant="ghost" onClick={() => decide.mutate({ id: e.id, approve: false })}>{t('task.declineExtension')}</Button>
            </>
          )}
        </div>
      ))}
    </div>
  )
}

/** People tagged on the task; managers add and remove. */
export function TagPeople({ task }: { task: Task }) {
  const { t } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const tag = useTagPerson()
  const ids = taggedIds(task)
  const can = canTagPeople(me)
  const fixed = new Set([task.assignee_id, task.given_by, task.created_by].filter(Boolean) as string[])
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">{t('task.tagged')}</h3>
      <div className="flex flex-wrap items-center gap-2">
        {ids.map((id) => (
          <span key={id} className="flex items-center gap-1.5 rounded-full bg-raised py-1 pe-2 ps-1 text-[13px]">
            <Avatar person={byId.get(id)} size={22} />{byId.get(id)?.full_name ?? '—'}
            {can && (
              <button aria-label={t('common.remove')} onClick={() => tag.mutate({ taskId: task.id, userId: id, tag: false })}
                className="rounded-full p-0.5 text-muted hover:bg-sand hover:text-fg"><X className="size-3.5" /></button>
            )}
          </span>
        ))}
        {can && (
          <PeoplePicker multiple={false} value={[]} filter={(p) => p.active && !ids.includes(p.id) && !fixed.has(p.id)}
            onChange={(sel) => sel[0] && tag.mutate({ taskId: task.id, userId: sel[0], tag: true })}
            placeholder={<span className="flex items-center gap-1.5 text-[13px] text-muted"><UserPlus className="size-4" /> {t('task.tagPerson')}</span>} />
        )}
        {!ids.length && !can && <span className="text-[13px] text-muted">—</span>}
      </div>
    </section>
  )
}

/** Chips to choose what finishing needs (creating or editing a task). */
export function NeedsPicker({ value, onChange, disabled }: { value: DeliverableKind[]; onChange: (v: DeliverableKind[]) => void; disabled?: boolean }) {
  const { t } = useT()
  return (
    <div className="flex flex-wrap gap-1.5">
      {DELIVERABLE_KINDS.map((k) => {
        const on = value.includes(k)
        return (
          <button key={k} type="button" disabled={disabled} aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])}
            className={cn('press h-8 rounded-full px-3 text-[13px] disabled:opacity-60', on ? 'bg-fg text-bg' : 'bg-raised text-fg')}>
            {t(`task.need_${k}`)}
          </button>
        )
      })}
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
  const fileRef = useRef<HTMLInputElement>(null)
  const camRef = useRef<HTMLInputElement>(null)
  const [link, setLink] = useState('')
  const [answer, setAnswer] = useState('')
  const needs = task.required_deliverables ?? []
  const isAssignee = task.assignee_id === me.id
  if (!needs.length && !items.length) return null
  const has = (k: DeliverableKind) => items.some((d) => d.kind === k)
  const onFile = (f?: File | null) => f && add.mutate({ kind: 'file', file: f })

  return (
    <section className={box}>
      <h3 className="mb-1 text-sm font-semibold">{t('task.handIn')}</h3>
      <p className="mb-3 flex flex-wrap gap-1.5 text-xs text-muted">
        {t('task.needs')}:
        {needs.map((k) => (
          <span key={k} className={cn('rounded-full px-2 py-0.5', has(k) ? 'bg-fg text-bg' : 'bg-raised text-fg')}>
            {has(k) && <Check className="me-1 inline size-3" />}{t(`task.need_${k}`)}
          </span>
        ))}
      </p>
      <ul className="mb-3 flex flex-col gap-1.5">
        {items.map((d) => (
          <li key={d.id} className="flex items-center gap-2 rounded-md bg-raised px-3 py-2 text-sm">
            {d.kind === 'link' ? <Link2 className="size-4" /> : d.kind === 'file' ? <FileUp className="size-4" /> : <PenLine className="size-4" />}
            <span className="bidi min-w-0 flex-1 truncate">
              {d.kind === 'link' ? <a href={d.link ?? '#'} target="_blank" rel="noreferrer" className="underline">{d.link}</a>
                : d.kind === 'file' ? d.attachments?.name : d.answer}
            </span>
            {d.created_by === me.id && task.status !== 'done' && (
              <button aria-label={t('common.remove')} onClick={() => remove.mutate(d.id)} className="text-muted hover:text-fg"><Trash2 className="size-4" /></button>
            )}
          </li>
        ))}
      </ul>
      {isAssignee && task.status !== 'done' && (
        <div className="flex flex-col gap-2">
          {needs.includes('file') && (
            <div className="flex flex-wrap gap-2">
              <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onFile(e.target.files?.[0])} />
              <input ref={fileRef} type="file" hidden onChange={(e) => onFile(e.target.files?.[0])} />
              <Button onClick={() => camRef.current?.click()} disabled={add.isPending}><Camera /> {t('task.takePhoto')}</Button>
              <Button onClick={() => fileRef.current?.click()} disabled={add.isPending}><FileUp /> {t('task.uploadFile')}</Button>
            </div>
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
    </section>
  )
}

/** Team and task labels on a task. */
export function LabelsField({ taskId, disabled }: { taskId: string; disabled?: boolean }) {
  const { pick } = useT()
  const { data: labels = [] } = useLabels()
  const { data: current = [] } = useTaskLabels(taskId)
  const set = useSetTaskLabels()
  return (
    <div className="flex flex-wrap justify-end gap-1">
      {labels.map((l) => {
        const on = current.includes(l.id)
        if (disabled && !on) return null
        return (
          <button key={l.id} disabled={disabled} aria-pressed={on}
            onClick={() => set.mutate({ taskId, current, labelIds: on ? current.filter((x) => x !== l.id) : [...current, l.id] })}
            className={cn('h-7 rounded-full px-2.5 text-xs', on ? 'bg-fg text-bg' : 'bg-surface text-muted shadow-[0_0_0_1px_rgb(var(--line))]')}>
            {pick(l)}
          </button>
        )
      })}
    </div>
  )
}
