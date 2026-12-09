import { ChevronDown } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { InfoTip } from '@/components/ui/bits'
import { assigneeIds } from '@/lib/types'
import { useTasks } from './api'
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
import { canAssignOthers, canAssignTo, canBeReviewer, managesProject } from '@/lib/permissions'
import { PRIORITIES, type FileType, type Priority, type TaskStatus } from '@/lib/types'
import { useCreateTask } from './api'
import { PeopleChips } from './pickers'
import { FolderField, PcloudFileList } from './FolderField'
import type { PickedFile } from './pcloudFilesApi'
import { DueInput, NeedsPicker } from './TaskWork'
import type { DeliverableKind } from './workApi'
import { cn } from '@/lib/cn'
import { useTaskPanel } from './TaskPanel'

export interface NewTaskDefaults { projectId?: string | null; status?: TaskStatus; columnId?: string | null; phaseId?: string | null; assignees?: string[] }

export function NewTaskDialog({ open, onOpenChange, defaults = {} }: { open: boolean; onOpenChange: (o: boolean) => void; defaults?: NewTaskDefaults }) {
  const { t, locale } = useT()
  const me = useMe()
  const { byId, active } = usePeople()
  const create = useCreateTask()
  const panel = useTaskPanel()
  const { data: projects = [] } = useProjects()
  const [title, setTitle] = useState('')
  const [projectId, setProjectId] = useState<string | null>(null)
  // The pCloud folder starts as the project's folder until the giver types their own.
  const [folder, setFolder] = useState('')
  const [folderId, setFolderId] = useState<number | null>(null)
  const [folderTyped, setFolderTyped] = useState(false)
  const [files, setFiles] = useState<PickedFile[]>([])
  const [assignees, setAssignees] = useState<string[]>([])
  const [owners, setOwners] = useState<string[]>([])
  const [priority, setPriority] = useState<Priority>('medium')
  const [due, setDue] = useState<string | null>(null)
  const [approval, setApproval] = useState(true)
  const [needs, setNeeds] = useState<DeliverableKind[]>([])
  const [fileTypes, setFileTypes] = useState<FileType[]>([])
  const [more, setMore] = useState(false)
  const assignOthers = canAssignOthers(me)
  // المراجِع: the lower managers (Adel, Reda) and the top manager. المكلَّفون: whoever I may give work to.
  const managers = active.filter(canBeReviewer)
  const { data: allTasks = [] } = useTasks()
  // How busy each person is, so the giver can pick someone free (free people first).
  const load = useMemo(() => {
    const today = todayISO()
    const m = new Map<string, { open: number; late: number }>()
    for (const x of allTasks) {
      if (x.status === 'done' || x.parent_id) continue
      for (const id of assigneeIds(x)) {
        const v = m.get(id) ?? { open: 0, late: 0 }
        v.open++
        if (x.due_date && x.due_date < today) v.late++
        m.set(id, v)
      }
    }
    return m
  }, [allTasks])
  const doers = active.filter((p) => p.role !== 'admin' && canAssignTo(me, p))
    .sort((a, b) => (load.get(a.id)?.open ?? 0) - (load.get(b.id)?.open ?? 0))

  useEffect(() => {
    if (!open) return
    setTitle('')
    setProjectId(defaults.projectId ?? null)
    setFolder(projects.find((p) => p.id === defaults.projectId)?.folder_path ?? '')
    setFolderId(projects.find((p) => p.id === defaults.projectId)?.folder_id ?? null)
    setFolderTyped(false)
    setFiles([])
    // Managers always choose who does it (it used to default to themselves); members do their own.
    setAssignees(defaults.assignees?.length ? defaults.assignees : assignOthers ? [] : [me.id])
    setOwners(canBeReviewer(me) ? [me.id] : [])
    setPriority('medium')
    setDue(toDueAt(addWorkdays(todayISO(), 2)))
    setApproval(assignOthers) // a personal to-do doesn't need approval
    setNeeds([])
    setFileTypes([])
    setMore(false)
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
      folder_path: folder.trim() || null, folder_id: folder.trim() ? folderId : null, pcloud_files: files,
      required_deliverables: needs, required_file_types: needs.includes('file') ? fileTypes : [],
      status: defaults.status, column_id: projectId === defaults.projectId ? defaults.columnId ?? null : null,
      assignees, owners, reviewer_id: approval ? owners[0] ?? me.id : null, approval_required: approval,
    }, {
      onSuccess: (task) => {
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
        <Field label={t('task.assignees')}>
          <PeopleChips people={doers} value={assignees} onChange={setAssignees}
            meta={assignOthers ? (id) => {
              const l = load.get(id)
              if (!l?.open) return <span className="text-info">{t('task.loadFree')}</span>
              return <span className={cn('font-num', l.late && 'text-accent-ink')}>{l.late ? t('task.loadLate', { n: l.late }) : t('task.loadOpen', { n: l.open })}</span>
            } : undefined} />
        </Field>
        <Field label={t('task.project')}>
          <Select value={projectId ?? ''} onChange={(e) => {
            const id = e.target.value || null
            setProjectId(id)
            if (!folderTyped) {
              setFolder(projects.find((p) => p.id === id)?.folder_path ?? '')
              setFolderId(projects.find((p) => p.id === id)?.folder_id ?? null)
            }
          }}>
            <option value="">{t('task.noProject')}</option>
            {usable.map((p) => <option key={p.id} value={p.id}>{p.code ? `${p.code} · ` : ''}{p.name}</option>)}
          </Select>
        </Field>
        <Field label={t('folder.label')}>
          <FolderField value={{ path: folder, id: folderId }} placeholder={t('folder.placeholder')}
            onChange={(v) => { setFolder(v.path); setFolderId(v.id); setFolderTyped(true) }}
            onFiles={(picked) => setFiles((old) => [...old, ...picked.filter((p) => !old.some((o) => o.file_id === p.file_id))])} />
          <PcloudFileList files={files} className="mt-2" onRemove={(f) => setFiles((old) => old.filter((o) => o.file_id !== f.file_id))} />
          <span className="mt-1 block text-xs text-muted">{t('folder.taskHint')}</span>
        </Field>
        <Field label={t('task.deadline')}>
          <DueInput compact value={due} onChange={setDue} />
          {missingDue && <span className="mt-1 block text-xs text-accent-ink">{t('errors.deadlineRequired')}</span>}
        </Field>
        {managers.length > 0 && (
          <Field label={<span className="inline-flex items-center gap-1">{t('task.owners')}{owners.length > 1 && <InfoTip text={t('task.ownersHint')} />}</span>}>
            <PeopleChips people={managers} value={owners} onChange={setOwners} />
          </Field>
        )}

        {/* Everything else: rarely changed, so one tap away instead of always on screen */}
        <button type="button" onClick={() => setMore(!more)} aria-expanded={more}
          className="flex items-center gap-1.5 text-sm text-muted hover:text-fg">
          <ChevronDown className={cn('size-4 transition-transform', more && 'rotate-180')} />{t('task.moreOptions')}
        </button>
        {more && (
          <div className="space-y-4 rounded-xl bg-raised/60 p-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <Field label={t('task.priority')}>
                <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                  {PRIORITIES.map((p) => <option key={p} value={p}>{t(`priority.${p}`)}</option>)}
                </Select>
              </Field>
            </div>
            <Field label={t('task.needs')}><NeedsPicker value={needs} onChange={setNeeds} fileTypes={fileTypes} onFileTypes={setFileTypes} /></Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={approval} onChange={(e) => setApproval(e.target.checked)} className="accent-[hsl(var(--gold))]" />
              {t('task.approval')} <InfoTip text={t('task.approvalHint')} />
            </label>
          </div>
        )}
      </div>
    </Dialog>
  )
}
