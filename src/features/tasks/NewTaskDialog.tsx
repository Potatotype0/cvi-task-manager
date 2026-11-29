import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Select } from '@/components/ui/input'
import { useMe } from '@/features/auth/AuthProvider'
import { useProjects } from '@/features/projects/api'
import { useT } from '@/i18n'
import { addWorkdays, formatDue, toDueAt, todayISO } from '@/lib/dates'
import { usePeople } from '@/features/people/api'
import { taskMessage, whatsappLink } from './whatsapp'
import { canAssignOthers, canAssignTo, managesProject } from '@/lib/permissions'
import { PRIORITIES, type FileType, type Priority, type TaskStatus } from '@/lib/types'
import { useCreateTask } from './api'
import { PeopleChips } from './pickers'
import { DueInput, NeedsPicker } from './TaskWork'
import { setTaskLabels, useLabels, type DeliverableKind } from './workApi'
import { cn } from '@/lib/cn'
import { useTaskPanel } from './TaskPanel'

export interface NewTaskDefaults { projectId?: string | null; status?: TaskStatus; columnId?: string | null; phaseId?: string | null }

export function NewTaskDialog({ open, onOpenChange, defaults = {} }: { open: boolean; onOpenChange: (o: boolean) => void; defaults?: NewTaskDefaults }) {
  const { t, pick, locale } = useT()
  const me = useMe()
  const { byId, active } = usePeople()
  const create = useCreateTask()
  const panel = useTaskPanel()
  const { data: projects = [] } = useProjects()
  const [title, setTitle] = useState('')
  const [projectId, setProjectId] = useState<string | null>(null)
  const [assignees, setAssignees] = useState<string[]>([])
  const [owners, setOwners] = useState<string[]>([])
  const [priority, setPriority] = useState<Priority>('medium')
  const [due, setDue] = useState<string | null>(null)
  const [approval, setApproval] = useState(true)
  const [needs, setNeeds] = useState<DeliverableKind[]>([])
  const [fileTypes, setFileTypes] = useState<FileType[]>([])
  const [labelIds, setLabelIds] = useState<string[]>([])
  const { data: labels = [] } = useLabels()
  const assignOthers = canAssignOthers(me)
  // المسؤولون: the lower managers (Adel, Reda). المكلَّفون: whoever I may give work to.
  const managers = active.filter((p) => p.role === 'manager')
  const doers = active.filter((p) => p.role !== 'admin' && canAssignTo(me, p))

  useEffect(() => {
    if (!open) return
    setTitle('')
    setProjectId(defaults.projectId ?? null)
    // Managers always choose who does it (it used to default to themselves); members do their own.
    setAssignees(assignOthers ? [] : [me.id])
    setOwners(me.role === 'manager' ? [me.id] : [])
    setPriority('medium')
    setDue(toDueAt(addWorkdays(todayISO(), 2)))
    setApproval(assignOthers) // a personal to-do doesn't need approval
    setNeeds([])
    setFileTypes([])
    setLabelIds([])
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  // Members add tasks only to projects they can see; managers to projects they manage or see.
  const usable = projects.filter((p) => !p.archived_at && (assignOthers || managesProject(me, p) || p.id === defaults.projectId))

  // A task given to someone else must have a deadline (the database refuses it too).
  const forOther = assignees.some((id) => id !== me.id)
  const missingDue = forOther && !due
  const missingAssignee = !assignees[0]

  const submit = () => {
    if (!title.trim() || missingDue || missingAssignee) return
    create.mutate({
      title: title.trim(), project_id: projectId, phase_id: defaults.phaseId ?? null, priority, due_at: due,
      required_deliverables: needs, required_file_types: needs.includes('file') ? fileTypes : [],
      status: defaults.status, column_id: projectId === defaults.projectId ? defaults.columnId ?? null : null,
      assignees, owners, reviewer_id: approval ? owners[0] ?? me.id : null, approval_required: approval,
    }, {
      onSuccess: async (task) => {
        if (labelIds.length) await setTaskLabels(task.id, labelIds).catch(() => {})
        // Right after giving a task: one tap to tell the person on WhatsApp.
        const person = forOther ? byId.get(assignees.find((id) => id !== me.id)!) : null
        toast.success(t('task.created'), person
          ? { duration: 10_000, action: { label: t('whatsapp.send'), onClick: () => window.open(whatsappLink(person.phone, taskMessage(title.trim(), due ? formatDue(due, locale) : null, task.id, `${location.origin}${location.pathname}`)), '_blank') } }
          : { action: { label: t('common.more'), onClick: () => panel.open(task.id) } })
        onOpenChange(false)
      },
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('task.new')}
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={submit} disabled={!title.trim() || missingDue || missingAssignee || create.isPending}>{t('common.create')}</Button>
      </>}>
      <div className="space-y-4" onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && submit()}>
        <Input autoFocus dir="auto" className="bidi h-11 text-base" placeholder={t('task.titlePlaceholder')}
          value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t('task.project')}>
            <Select value={projectId ?? ''} onChange={(e) => setProjectId(e.target.value || null)}>
              <option value="">{t('task.noProject')}</option>
              {usable.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label={t('task.priority')}>
            <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{t(`priority.${p}`)}</option>)}
            </Select>
          </Field>
        </div>
        {managers.length > 0 && (
          <Field label={t('task.owners')} hint={owners.length > 1 ? t('task.ownersHint') : undefined}>
            <PeopleChips people={managers} value={owners} onChange={setOwners} />
          </Field>
        )}
        <Field label={t('task.assignees')}>
          <PeopleChips people={doers} value={assignees} onChange={setAssignees} />
        </Field>
        <Field label={t('task.deadline')}>
          <DueInput value={due} onChange={setDue} />
          {missingDue && <span className="mt-1 block text-xs text-accent-ink">{t('errors.deadlineRequired')}</span>}
        </Field>
        <Field label={t('task.needs')}><NeedsPicker value={needs} onChange={setNeeds} fileTypes={fileTypes} onFileTypes={setFileTypes} /></Field>
        {labels.length > 0 && (
          <Field label={t('task.labels')}>
            <div className="flex flex-wrap gap-1.5">
              {labels.map((l) => {
                const on = labelIds.includes(l.id)
                return (
                  <button key={l.id} type="button" aria-pressed={on} onClick={() => setLabelIds(on ? labelIds.filter((x) => x !== l.id) : [...labelIds, l.id])}
                    className={cn('press h-8 rounded-full px-3 text-[13px]', on ? 'bg-fg text-bg' : 'bg-raised text-fg')}>{pick(l)}</button>
                )
              })}
            </div>
          </Field>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={approval} onChange={(e) => setApproval(e.target.checked)} className="accent-[hsl(var(--gold))]" />
          {t('task.approval')} <span className="text-xs text-muted">— {t('task.approvalHint')}</span>
        </label>
      </div>
    </Dialog>
  )
}
