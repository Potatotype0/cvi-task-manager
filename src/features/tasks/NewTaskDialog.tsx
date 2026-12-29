import { ChevronDown, EyeOff, FileText, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { DropOverlay, uploadable, useFileDrop } from '@/components/ui/drop'
import { errorKey } from '@/lib/supabase'
import { Avatar, InfoTip, PRIORITY_STYLE } from '@/components/ui/bits'
import { assigneeIds } from '@/lib/types'
import { useTasks } from './api'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Select } from '@/components/ui/input'
import { useMe } from '@/features/auth/AuthProvider'
import { useProjects } from '@/features/projects/api'
import { CompanyPicker, useHasCompanyField } from '@/features/companies/CompanyPicker'
import { useAddDrafts, useUpdateDraft } from '@/features/drafts/api'
import { draftTitle, formOf, noteDoc, packForm } from '@/features/drafts/form'
import { unsentNotes } from '@/features/drafts/unsent'
import { useUnsent } from '@/features/drafts/useUnsent'
import { useT } from '@/i18n'
import { addWorkdays, formatDue, isPastDue, toDueAt, todayISO } from '@/lib/dates'
import { usePeople } from '@/features/people/api'
import { taskMessage, whatsappLink } from './whatsapp'
import { canAssignOthers, canAssignTo, canBeDoer, canBeReviewer, managesProject } from '@/lib/permissions'
import { PRIORITIES, type FileType, type Priority, type TaskDraft, type TaskStatus } from '@/lib/types'
import { uploadAttachments, useCreateTask } from './api'
import { PeopleChips, ProjectSearchPicker } from './pickers'
import { cleanParts } from './partsLogic'
import { StepLists } from './Checklist'
import { placesPatch, stepsToSave, type Step } from './checklistLogic'
import { FolderField, PcloudFileList } from './FolderField'
import type { PickedFile } from './pcloudFilesApi'
import { DueInput, NeedsPicker } from './TaskWork'
import type { DeliverableKind } from './workApi'
import { cn } from '@/lib/cn'
import { useTaskPanel } from './TaskPanel'
import { parseQuickAdd } from './parseQuickAdd'
import { PhoneNewTask } from '@/features/phone/PhoneNewTask'
import { usePhone } from '@/lib/viewport'

export interface NewTaskDefaults { projectId?: string | null; companyId?: string | null; status?: TaskStatus; columnId?: string | null; phaseId?: string | null; assignees?: string[] }

/** from: a draft opened in the normal window. Creating the task removes it; closing keeps the changes in it. */
export function NewTaskDialog({ open, onOpenChange, defaults = {}, from = null }: { open: boolean; onOpenChange: (o: boolean) => void; defaults?: NewTaskDefaults; from?: TaskDraft | null }) {
  const { t, locale } = useT()
  const me = useMe()
  const { byId, active } = usePeople()
  const create = useCreateTask()
  const panel = useTaskPanel()
  const phone = usePhone()
  const { data: projects = [] } = useProjects()
  const [title, setTitle] = useState('')
  const [subject, setSubject] = useState('')
  const [projectId, setProjectId] = useState<string | null>(null)
  const [companyId, setCompanyId] = useState<string | null>(null)
  const hasCompanyField = useHasCompanyField()
  // The pCloud folder starts as the project's folder until the giver types their own.
  const [folder, setFolder] = useState('')
  const [folderId, setFolderId] = useState<number | null>(null)
  const [folderTyped, setFolderTyped] = useState(false)
  const [files, setFiles] = useState<PickedFile[]>([])
  // Files from the computer (dropped on the form or picked); uploaded to the task once it exists.
  const [local, setLocal] = useState<File[]>([])
  const localInput = useRef<HTMLInputElement>(null)
  const addLocal = (list: FileList | File[] | null) => { const f = uploadable([...(list ?? [])]); if (f.length) setLocal((old) => [...old, ...f]) }
  const { over, dropProps } = useFileDrop(addLocal)
  const qc = useQueryClient()
  const [assignees, setAssignees] = useState<string[]>([])
  const [owners, setOwners] = useState<string[]>([])
  // Several doers: optionally give each his own part.
  const [split, setSplit] = useState(false)
  const [parts, setParts] = useState<Record<string, string>>({})
  // The checklist, one per doer.
  const [steps, setSteps] = useState<Step[]>([])
  const patchStep = (s: Step, p: Partial<Step>) => setSteps((old) => old.map((x) => (x.id === s.id ? { ...x, ...p } : x)))
  const [priority, setPriority] = useState<Priority>('medium')
  const [due, setDue] = useState<string | null>(null)
  const [start, setStart] = useState<string | null>(null)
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
    const m = new Map<string, { open: number; late: number }>()
    for (const x of allTasks) {
      if (x.status === 'done') continue
      for (const id of assigneeIds(x)) {
        const v = m.get(id) ?? { open: 0, late: 0 }
        v.open++
        if (isPastDue(x)) v.late++
        m.set(id, v)
      }
    }
    return m
  }, [allTasks])
  const doers = active.filter((p) => canBeDoer(p) && canAssignTo(me, p))
    .sort((a, b) => (load.get(a.id)?.open ?? 0) - (load.get(b.id)?.open ?? 0))

  const addDraft = useAddDrafts()
  const changeDraft = useUpdateDraft()
  const note = formOf(from ?? { notes: null }).note
  const draft = {
    title: title.trim(), project_id: projectId, company_id: companyId, doers: assignees, owners, due_at: due, priority,
    approval_required: approval, required_deliverables: needs,
    // Read in the list, and the description when it is published from there.
    notes: [note, unsentNotes({ subject: t('task.subject'), steps: t('task.checklist') }, subject, steps.map((s) => s.text))].filter(Boolean).join(' · ') || null,
    form: packForm({ subject, start, folder, folderId, folderTyped, files, split, parts, steps, fileTypes, note }),
  }

  // An opened draft as it was filled in, to know whether anything changed since. Null until it is.
  const asOpened = useRef<string | null>(null)
  const opened = useRef<'no' | 'filling' | 'yes'>('no')
  useEffect(() => {
    if (!open) { opened.current = 'no'; asOpened.current = null } else if (opened.current === 'filling') { opened.current = 'yes'; asOpened.current = JSON.stringify(draft) }
  })
  useEffect(() => {
    if (!open) return
    const x = formOf(from ?? { notes: null })
    const home = projects.find((p) => p.id === (from ? from.project_id : defaults.projectId))
    setTitle(from?.title ?? '')
    setSubject(x.subject)
    setProjectId((from ? from.project_id : defaults.projectId) ?? null)
    setCompanyId((from ? from.company_id : defaults.companyId) ?? null)
    setFolder(x.folderTyped ? x.folder : home?.folder_path ?? '')
    setFolderId(x.folderTyped ? x.folderId : home?.folder_id ?? null)
    setFolderTyped(x.folderTyped)
    setFiles(x.files)
    setLocal([])
    // Managers always choose who does it (it used to default to themselves); members do their own.
    const who = from ? (from.doers ?? []).filter((id) => doers.some((p) => p.id === id)) : defaults.assignees ?? []
    setAssignees(who.length ? who : assignOthers ? [] : [me.id])
    const charge = (from?.owners ?? []).filter((id) => managers.some((p) => p.id === id))
    setOwners(charge.length ? charge : canBeReviewer(me) ? [me.id] : [])
    setSplit(x.split)
    setParts(x.parts)
    setSteps(x.steps)
    setPriority(from?.priority ?? 'medium')
    setDue(from ? from.due_at : toDueAt(addWorkdays(todayISO(), 2)))
    setStart(x.start)
    setApproval(from?.approval_required ?? true)
    setNeeds(from?.required_deliverables ?? [])
    setFileTypes(x.fileTypes)
    setMore(false)
    opened.current = 'filling'
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  // Members add tasks only to projects they can see; managers to projects they manage or see.
  const usable = projects.filter((p) => !p.archived_at && (assignOthers || managesProject(me, p) || p.id === (from ? from.project_id : defaults.projectId)))

  // A task given to someone else must have a deadline (the database refuses it too).
  const forOther = assignees.some((id) => id !== me.id)
  const missingDue = forOther && !due
  const startLate = !!start && !!due && start > due
  const missingAssignee = !assignees[0]

  const chooseProject = (id: string | null) => {
    setProjectId(id)
    if (!folderTyped) {
      setFolder(projects.find((p) => p.id === id)?.folder_path ?? '')
      setFolderId(projects.find((p) => p.id === id)?.folder_id ?? null)
    }
  }

  // Written but not given: closing the form, leaving the page or closing the app moves it to المسودات.
  // An opened draft keeps its changes the same way. Only the Cancel button throws them away.
  const changed = !from || (asOpened.current !== null && (JSON.stringify(draft) !== asOpened.current || local.length > 0))
  const unsent = useUnsent({ rows: open && title.trim() && changed ? [draft] : [], files: local.length > 0, edit: from?.id,
    sending: create.isPending || addDraft.isPending || changeDraft.isPending, paused: create.isPaused || addDraft.isPaused || changeDraft.isPaused })
  const close = (o: boolean) => { if (!o) unsent.keep(); onOpenChange(o) }
  const saveDraft = () => {
    if (!title.trim()) return
    const done = { onSuccess: () => { toast.success(t('drafts.saved')); onOpenChange(false) } }
    if (from) changeDraft.mutate({ id: from.id, ...draft }, done)
    else addDraft.mutate([draft], done)
  }

  const submit = () => {
    if (!title.trim() || missingDue || missingAssignee || startLate) return
    create.mutate({
      title: from ? draftTitle(from, title.trim()) : title.trim(), ...(note ? { description: noteDoc(note) } : {}), draft_id: from?.id,
      subject: subject.trim() || null, project_id: projectId, company_id: companyId, phase_id: defaults.phaseId ?? null, priority, due_at: due, start_at: start,
      folder_path: folder.trim() || null, folder_id: folder.trim() ? folderId : null, pcloud_files: files,
      required_deliverables: needs, required_file_types: needs.includes('file') ? fileTypes : [],
      status: defaults.status, column_id: projectId === defaults.projectId ? defaults.columnId ?? null : null,
      assignees, owners, reviewer_id: approval ? owners[0] ?? (assignOthers ? me.id : null) : null, approval_required: approval,
      parts: split && assignees.length > 1 ? cleanParts(parts, assignees) : undefined,
      checklist: stepsToSave(steps, assignees),
    }, {
      onSuccess: (task) => {
        if (local.length) {
          const n = local.length
          toast.promise(uploadAttachments(task.id, local).finally(() => qc.invalidateQueries({ queryKey: ['attachments', task.id] })), {
            loading: t('drop.uploading', { count: n }), success: t('drop.uploaded', { count: n }), error: (e) => t(errorKey(e)),
          })
        }
        // Right after giving a task: one tap to tell the person on WhatsApp.
        const person = forOther ? byId.get(assignees.find((id) => id !== me.id)!) : null
        toast.success(t('task.created'), person
          ? { duration: 10_000, action: { label: t('whatsapp.send'), onClick: () => window.open(whatsappLink(person.phone, taskMessage(title.trim(), due ? formatDue(due, locale) : null, task.id, `${location.origin}${location.pathname}`)), '_blank') } }
          : { action: { label: t('common.more'), onClick: () => panel.open(task.id) } })
        onOpenChange(false)
      },
    })
  }

  // The form's parts, laid out one way on the computer and another on the phone.
  const subjectField = <Field label={t('task.subject')} hint={t('task.subjectHint')}>
          <Input dir="auto" className="bidi" maxLength={60} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={t('task.subjectPlaceholder')} />
        </Field>
  const whoField = (<>
          <PeopleChips people={doers} value={assignees} onChange={setAssignees}
            meta={assignOthers ? (id) => {
              const l = load.get(id)
              if (!l?.open) return <span className="text-info">{t('task.loadFree')}</span>
              return <span className={cn('font-num', l.late && 'text-accent-ink')}>{l.late ? t('task.loadLate', { n: l.late }) : t('task.loadOpen', { n: l.open })}</span>
            } : undefined} />
          {assignees.length > 1 && (
            <div className="mt-2 rounded-lg bg-raised/60 p-3">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} className="accent-[hsl(var(--gold))]" />
                {t('task.split')} <InfoTip text={t('task.splitHint')} />
              </label>
              {split && (
                <ul className="mt-2.5 space-y-2">
                  {assignees.map((id) => (
                    <li key={id} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                      <span className="flex shrink-0 items-center gap-2 text-[13px] font-medium sm:w-40">
                        <Avatar person={byId.get(id)} size={22} /><span className="truncate">{byId.get(id)?.full_name}</span>
                      </span>
                      <Input dir="auto" className="bidi h-9 flex-1" maxLength={500} value={parts[id] ?? ''}
                        onChange={(e) => setParts((p) => ({ ...p, [id]: e.target.value }))} placeholder={t('task.partPlaceholder')} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
  </>)
  const stepsField = <div>
          <div className="mb-1.5 flex items-center gap-1 text-xs font-medium text-muted">{t('task.checklist')} <InfoTip text={t('task.checklistHint')} /></div>
          <StepLists items={steps} doers={assignees} canAdd={() => true} canEdit={() => true} canWork={() => true}
            onAdd={(member, text) => setSteps((old) => [...old, { id: crypto.randomUUID(), text, member_id: member }])}
            onText={(s, text) => patchStep(s, { text })} onPlaces={(s, places) => patchStep(s, placesPatch(s, places))}
            onRemove={(s) => setSteps((old) => old.filter((x) => x.id !== s.id))} />
        </div>
  const projectField = <Field label={t('task.project')}>
          <ProjectSearchPicker value={projectId ?? ''} projects={usable} placeholder={t('task.noProject')} label={t('task.project')} onChange={(v) => chooseProject(v || null)} />
        </Field>
  const companyField = hasCompanyField && (
          <Field label={t('companies.field')}>
            <CompanyPicker value={companyId} onChange={setCompanyId} fromProjectId={projects.find((p) => p.id === projectId)?.company_id} />
          </Field>
        )
  const folderField = <Field label={t('folder.label')}>
          <FolderField value={{ path: folder, id: folderId }} placeholder={t('folder.placeholder')}
            onChange={(v) => { setFolder(v.path); setFolderId(v.id); setFolderTyped(true) }}
            onFiles={(picked) => setFiles((old) => [...old, ...picked.filter((p) => !old.some((o) => o.file_id === p.file_id))])} />
          <PcloudFileList files={files} className="mt-2" onRemove={(f) => setFiles((old) => old.filter((o) => o.file_id !== f.file_id))} />
          <span className="mt-1 block text-xs text-muted">{t('folder.taskHint')}</span>
        </Field>
  const attachField = <Field label={t('task.attachments')}>
          {local.length > 0 && (
            <ul className="mb-2 flex flex-col gap-1">
              {local.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg bg-raised px-2.5 py-1.5 text-sm">
                  <FileText className="size-4 shrink-0 text-muted" />
                  <span dir="ltr" className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
                  <span className="font-num shrink-0 text-xs text-muted">{f.size > 1e6 ? `${(f.size / 1e6).toFixed(1)} MB` : `${Math.ceil(f.size / 1e3)} KB`}</span>
                  <button type="button" aria-label={t('common.remove')} onClick={() => setLocal((old) => old.filter((_, j) => j !== i))}
                    className="grid size-6 place-items-center rounded text-muted hover:bg-surface hover:text-fg"><X className="size-3.5" /></button>
                </li>
              ))}
            </ul>
          )}
          <input ref={localInput} type="file" multiple hidden onChange={(e) => { addLocal(e.target.files); e.target.value = '' }} />
          <button type="button" onClick={() => localInput.current?.click()}
            className="press flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line py-3 text-sm text-muted hover:border-subtle hover:text-fg">
            <Upload className="size-4" />{t('task.dropHint')}
          </button>
        </Field>
  const startField = <Field label={<span className="inline-flex items-center gap-1">{t('task.start')}<InfoTip text={t('task.startHint')} /></span>}>
            <DueInput compact value={start} onChange={setStart} defaultTime="08:00" placeholder={t('task.startPick')} />
          </Field>
  const deadlineField = <Field label={t('task.deadline')}>
            <DueInput compact value={due} onChange={setDue} />
            {missingDue && <span className="mt-1 block text-xs text-accent-ink">{t('errors.deadlineRequired')}</span>}
          </Field>
  const ownersField = managers.length > 0 && (
          <Field label={<span className="inline-flex items-center gap-1">{t('task.owners')}{owners.length > 1 && <InfoTip text={t('task.ownersHint')} />}</span>}>
            <PeopleChips people={managers} value={owners} onChange={setOwners} />
          </Field>
        )
  const rareFields = (<>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <Field label={t('task.priority')}>
                <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)} className={cn('font-medium', PRIORITY_STYLE[priority])}>
                  {PRIORITIES.map((p) => <option key={p} value={p}>{t(`priority.${p}`)}</option>)}
                </Select>
              </Field>
            </div>
            <Field label={t('task.needs')}><NeedsPicker value={needs} onChange={setNeeds} fileTypes={fileTypes} onFileTypes={setFileTypes} /></Field>
            {/* An employee's own task always needs a manager's approval (0054), so there is nothing to choose. */}
            {assignOthers && <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={approval} onChange={(e) => setApproval(e.target.checked)} className="accent-[hsl(var(--gold))]" />
              {t('task.approval')} <InfoTip text={t('task.approvalHint')} />
            </label>}
  </>)

  const canSubmit = !!title.trim() && !missingDue && !missingAssignee && !startLate && !create.isPending
  const canDraft = !!title.trim() && !addDraft.isPending && !changeDraft.isPending && !local.length

  if (phone) {
    const first = byId.get(assignees[0] ?? '')?.full_name.split(/\s+/)[0]
    // A spoken line fills the form: "تصميم اللوبي لكرار بكرة" sets the title, the person and the day.
    const spoken = (said: string) => {
      const p = parseQuickAdd(said, doers, usable, todayISO(), { spoken: true })
      if (p.title) setTitle(p.title)
      if (p.assignees.length) setAssignees(p.assignees.map((a) => a.id))
      if (p.due) setDue(toDueAt(p.due, p.time ?? undefined))
      if (p.priority) setPriority(p.priority)
      if (p.project) chooseProject(p.project.id)
    }
    return (
      <PhoneNewTask open={open} onOpenChange={close} title={title} onTitle={setTitle} onSpoken={spoken} due={due} onDue={setDue}
        who={whoField} project={<>{projectField}{companyField}</>} files={<>{attachField}{folderField}</>} steps={stepsField}
        more={<>{subjectField}{ownersField}{startField}{rareFields}</>} dueField={<DueInput compact value={due} onChange={setDue} />}
        warn={missingDue ? t('errors.deadlineRequired') : startLate ? t('errors.startAfterDeadline') : null}
        projectName={projects.find((p) => p.id === projectId)?.name ?? t('task.noProject')} fileCount={files.length + local.length} stepCount={steps.length}
        submitLabel={!assignees.length ? t('phone.chooseWho') : !forOther ? t('phone.addMine') : assignees.length > 1 ? t('phone.giveMany', { count: assignees.length }) : t('phone.giveOne', { name: first })}
        canSubmit={canSubmit} onSubmit={submit} onDraft={canDraft ? saveDraft : undefined} />
    )
  }

  return (
    <Dialog open={open} onOpenChange={close} title={t('task.new')}
      footer={<>
        <Button variant="ghost" onClick={() => { unsent.discard(); onOpenChange(false) }}>{t('common.cancel')}</Button>
        {/* Not ready to give yet: keep it private in المسودات and publish it later. */}
        <Button variant="ghost" className="me-auto" onClick={saveDraft} disabled={!canDraft}
          title={t(local.length ? 'drafts.noFiles' : 'drafts.saveHint')}><EyeOff className="size-4" />{t('drafts.save')}</Button>
        <Button variant="primary" onClick={submit} disabled={!title.trim() || missingDue || missingAssignee || startLate || create.isPending}>{t('common.create')}</Button>
      </>}>
      <div className="relative" {...dropProps}>
      <DropOverlay show={over} label={t('drop.newTask')} />
      <div className="space-y-4" onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && submit()}>
        <Input autoFocus dir="auto" className="bidi h-11 text-base" placeholder={t('task.titlePlaceholder')}
          value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
        {subjectField}
        <Field label={t('task.assignees')}>{whoField}</Field>
        {stepsField}
        {projectField}
        {companyField}
        {folderField}
        {attachField}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {startField}
          {deadlineField}
        </div>
        {startLate && <span className="-mt-2 block text-xs text-accent-ink">{t('errors.startAfterDeadline')}</span>}
        {ownersField}

        {/* Everything else: rarely changed, so one tap away instead of always on screen */}
        <button type="button" onClick={() => setMore(!more)} aria-expanded={more}
          className="flex items-center gap-1.5 text-sm text-muted hover:text-fg">
          <ChevronDown className={cn('size-4 transition-transform', more && 'rotate-180')} />{t('task.moreOptions')}
        </button>
        {more && (
          <div className="space-y-4 rounded-xl bg-raised/60 p-3">{rareFields}</div>
        )}
      </div>
      </div>
    </Dialog>
  )
}
