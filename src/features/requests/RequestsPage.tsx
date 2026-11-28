import { Check, Inbox, Plus, Send, X } from 'lucide-react'
import { useState } from 'react'
import { EmptyState, Skeleton } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input } from '@/components/ui/input'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useAnswerRequest, useRequests, useSendRequest, type Request } from '@/features/summary/api'
import { PeoplePicker } from '@/features/tasks/pickers'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { DueInput } from '@/features/tasks/TaskWork'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { addWorkdays, formatDue, toDueAt, todayISO } from '@/lib/dates'

/** "I need something" / "I'm telling you something": asks that become tasks when accepted. */
export function RequestsPage() {
  const { t } = useT()
  const me = useMe()
  const { data: all = [], isLoading } = useRequests()
  const [tab, setTab] = useState<'inbox' | 'sent'>('inbox')
  const [creating, setCreating] = useState(false)
  const list = all.filter((r) => (tab === 'inbox' ? r.to_id === me.id : r.from_id === me.id))
  const openInbox = all.filter((r) => r.to_id === me.id && r.status === 'open').length

  return (
    <div className="mx-auto max-w-3xl px-3 py-6 sm:px-6">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="flex flex-1 items-center gap-2 text-xl font-semibold"><Inbox className="size-5" /> {t('requests.title')}</h1>
        <Button variant="primary" onClick={() => setCreating(true)}><Plus /> {t('requests.new')}</Button>
      </header>
      <div className="mb-4 flex w-fit rounded-full border border-line bg-surface p-1">
        {(['inbox', 'sent'] as const).map((k) => (
          <button key={k} onClick={() => setTab(k)} className={cn('press h-9 rounded-full px-4 text-sm text-muted', tab === k && 'bg-fg text-bg')}>
            {t(`requests.tab_${k}`)}{k === 'inbox' && openInbox > 0 && <span className="ms-1.5 font-num">{openInbox}</span>}
          </button>
        ))}
      </div>
      {isLoading ? <Skeleton className="h-32" /> : list.length === 0 ? <EmptyState title={t('requests.empty')} /> : (
        <ul className="flex flex-col gap-2">{list.map((r) => <RequestCard key={r.id} r={r} incoming={tab === 'inbox'} />)}</ul>
      )}
      <NewRequestDialog open={creating} onOpenChange={setCreating} />
    </div>
  )
}

function RequestCard({ r, incoming }: { r: Request; incoming: boolean }) {
  const { t, locale } = useT()
  const { byId } = usePeople()
  const answer = useAnswerRequest()
  const panel = useTaskPanel()
  const [declining, setDeclining] = useState(false)
  const [reply, setReply] = useState('')
  const other = byId.get(incoming ? r.from_id : r.to_id)?.full_name ?? '—'
  return (
    <li className="rounded-xl bg-surface p-4 shadow-[0_0_0_1px_rgb(var(--line))]">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="bidi font-medium">{r.title}</div>
          <div className="text-xs text-muted">{incoming ? t('requests.from', { name: other }) : t('requests.to', { name: other })} · {t('requests.neededBy', { date: formatDue(r.needed_by, locale) })}</div>
          {r.note && <p className="bidi mt-2 text-sm">{r.note}</p>}
          {r.link && <a href={r.link} target="_blank" rel="noreferrer" dir="ltr" className="mt-1 block truncate text-sm underline">{r.link}</a>}
          {r.reply && <p className="bidi mt-2 rounded-md bg-raised px-3 py-2 text-[13px]">{r.reply}</p>}
        </div>
        <span className={cn('rounded-full px-2.5 py-0.5 text-xs', r.status === 'open' ? 'bg-fg text-bg' : 'bg-raised text-muted')}>{t(`requests.status_${r.status}`)}</span>
      </div>
      {incoming && r.status === 'open' && (
        declining ? (
          <div className="mt-3 flex gap-2">
            <Input autoFocus value={reply} onChange={(e) => setReply(e.target.value)} placeholder={t('requests.reply')} dir="auto" />
            <Button disabled={!reply.trim()} onClick={() => answer.mutate({ id: r.id, accept: false, reply })}>{t('requests.decline')}</Button>
          </div>
        ) : (
          <div className="mt-3 flex gap-2">
            <Button variant="ink" onClick={() => answer.mutate({ id: r.id, accept: true }, { onSuccess: (taskId) => taskId && panel.open(taskId) })}><Check /> {t('requests.accept')}</Button>
            <Button variant="ghost" onClick={() => setDeclining(true)}><X /> {t('requests.decline')}</Button>
          </div>
        )
      )}
      {r.task_id && <button onClick={() => panel.open(r.task_id!)} className="mt-2 text-xs text-muted underline">{t('requests.openTask')}</button>}
    </li>
  )
}

export function NewRequestDialog({ open, onOpenChange, toId }: { open: boolean; onOpenChange: (o: boolean) => void; toId?: string }) {
  const { t } = useT()
  const me = useMe()
  const send = useSendRequest()
  const [to, setTo] = useState<string[]>(toId ? [toId] : [])
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [link, setLink] = useState('')
  const [due, setDue] = useState<string | null>(toDueAt(addWorkdays(todayISO(), 1)))
  const ready = !!to[0] && !!title.trim() && !!due
  const submit = () => ready && send.mutate({ to_id: to[0], title: title.trim(), note: note.trim() || undefined, link: link.trim() || undefined, needed_by: due! },
    { onSuccess: () => { onOpenChange(false); setTitle(''); setNote(''); setLink('') } })
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('requests.new')}
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={!ready || send.isPending} onClick={submit}><Send /> {t('requests.send')}</Button>
      </>}>
      <div className="space-y-3">
        <Field label={t('requests.toWho')}>
          <div className="flex h-9 items-center rounded-md border border-border px-1">
            <PeoplePicker multiple={false} value={to} onChange={setTo} filter={(p) => p.active && p.id !== me.id} />
          </div>
        </Field>
        <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('requests.what')} dir="auto" className="bidi h-11" />
        <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('requests.note')} dir="auto"
          className="bidi min-h-[72px] w-full rounded-md border border-line bg-surface px-3 py-2 text-sm" />
        <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" dir="ltr" type="url" />
        <Field label={t('requests.neededByLabel')}><DueInput value={due} onChange={setDue} /></Field>
      </div>
    </Dialog>
  )
}
