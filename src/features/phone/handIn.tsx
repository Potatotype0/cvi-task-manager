/** Handing in from the phone: what is still missing, and the sheet that sends the work (same rules as the task window). */
import { Send, Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useMe } from '@/features/auth/AuthProvider'
import { useChecklist, useOthersLeft } from '@/features/tasks/api'
import { useTaskPanel } from '@/features/tasks/TaskPanel'
import { Deliverables } from '@/features/tasks/TaskWork'
import { useDeliverables, useHandIn } from '@/features/tasks/workApi'
import { useT } from '@/i18n'
import { canManageTask } from '@/lib/permissions'
import { assigneeIds, type Task } from '@/lib/types'
import { Act, BottomSheet } from './parts'

/** What stops this task from being sent, said by name. */
export function useHandInState(task: Task, on = true) {
  const { t } = useT()
  const me = useMe()
  const { data: items = [], isSuccess: listKnown } = useChecklist(task.id)
  const { data: handed = [], isSuccess: handedKnown } = useDeliverables(on ? task.id : null)
  const { data: othersLeft = 0 } = useOthersLeft(task.id, on && !canManageTask(me, task) && assigneeIds(task).length > 1)
  const missing = items.filter((c) => c.required && (!c.done || (c.needs_proof && !c.proof_path))).length
  const needs = (task.required_deliverables ?? []).filter((k) => !handed.some((d) => d.kind === k))
  const left = [...needs.map((k) => t(`task.need_${k}`)), ...(missing ? [`${t('task.checklist')} (${missing})`] : [])].join(t('task.listComma'))
  const blocked = missing + needs.length > 0
  return { known: listKnown && handedKnown, blocked, left, waiting: !blocked && othersLeft > 0, steps: missing }
}

/** The send button with its one question; "cancel" sits where the button was, so a double tap never sends. */
export function SendButton({ task, onSent }: { task: Task; onSent?: () => void }) {
  const { t } = useT()
  const s = useHandInState(task)
  const handIn = useHandIn(task.id)
  const [asking, setAsking] = useState(false)
  useEffect(() => setAsking(false), [task.id, s.blocked])
  if (!s.known) return <Act big disabled className="w-full">…</Act>
  if (s.blocked || s.waiting) {
    return <p className="flex min-h-[54px] items-center justify-center rounded-xl bg-chip px-4 py-2 text-center text-[15px] font-semibold leading-6">{s.waiting ? t('task.waitingColleagues') : t('task.stillMissing', { list: s.left })}</p>
  }
  if (asking) {
    return (
      <div className="flex flex-col gap-2">
        <b className="text-center text-[15px] font-semibold">{t(task.approval_required ? 'handin.confirmSend' : 'handin.confirmDone')}</b>
        <div className="grid grid-cols-[1.6fr_1fr] gap-2">
          <Act big disabled={handIn.isPending} onClick={() => handIn.mutate({ note: '', items: [] }, { onSuccess: () => onSent?.(), onSettled: () => setAsking(false) })}>
            {t(task.approval_required ? 'handin.confirmSendYes' : 'handin.confirmDoneYes')}
          </Act>
          <Act big kind="line" disabled={handIn.isPending} onClick={() => setAsking(false)}>{t('common.cancel')}</Act>
        </div>
      </div>
    )
  }
  return (
    <Act big className="w-full" onClick={() => setAsking(true)}>
      {task.approval_required ? <><Send className="rtl:-scale-x-100" /> {t('task.sendToReview')}</> : <><Check /> {t('task.markDone')}</>}
    </Act>
  )
}

/** From the list: add the files and send, without opening the task. */
export function HandInSheet({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const { t } = useT()
  const [last, setLast] = useState(task)
  useEffect(() => { if (task) setLast(task) }, [task])
  const x = task ?? last
  if (!x) return null
  return (
    <BottomSheet open={!!task} onOpenChange={(o) => !o && onClose()} title={t('phone.whatHandIn')} sub={x.title} footer={<SheetFooter task={x} onClose={onClose} />}>
      <div className="[&_section]:!p-0 [&_section]:!shadow-none"><Deliverables task={x} /></div>
    </BottomSheet>
  )
}

function SheetFooter({ task, onClose }: { task: Task; onClose: () => void }) {
  const { t } = useT()
  const panel = useTaskPanel()
  const { steps } = useHandInState(task)
  return (
    <>
      <SendButton task={task} onSent={onClose} />
      {/* Steps are ticked inside the task. */}
      {steps > 0 && <Act kind="line" onClick={() => { onClose(); panel.open(task.id) }}>{t('home.openTask')}</Act>}
    </>
  )
}
