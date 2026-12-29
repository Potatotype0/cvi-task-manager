/**
 * "المسودات": tasks prepared in private. Nobody else sees them and nobody is told until they
 * are published, all at once or a few at a time, to the people and deadline chosen then.
 * A preset (like the villa drawing list) drops a whole list of drafts onto a project or company.
 */
import { EyeOff, LayoutList, Plus, Send, SquarePen, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { EmptyState, Skeleton } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Select } from '@/components/ui/input'
import { useMe } from '@/features/auth/AuthProvider'
import { useCompanies } from '@/features/companies/api'
import { useProjects } from '@/features/projects/api'
import { NewTaskDialog } from '@/features/tasks/NewTaskDialog'
import { PeoplePicker, ProjectSearchPicker } from '@/features/tasks/pickers'
import { DueInput } from '@/features/tasks/TaskWork'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { canAssignTo, canBeDoer, isManagerRole } from '@/lib/permissions'
import type { TaskDraft } from '@/lib/types'
import { presetToDrafts, useAddDrafts, useDeleteDrafts, useDrafts, usePresets, usePublishDrafts, useUpdateDraft } from './api'
import { needsWindow } from './form'
import { PresetsDialog } from './PresetsDialog'

export function DraftsPage() {
  const { t } = useT()
  const me = useMe()
  const { data: drafts = [], isLoading } = useDrafts()
  const { data: projects = [] } = useProjects()
  const { data: companies = [] } = useCompanies()
  const add = useAddDrafts()
  const del = useDeleteDrafts()
  const [title, setTitle] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [publishing, setPublishing] = useState(false)
  const [applying, setApplying] = useState(false)
  const [opened, setOpened] = useState<TaskDraft | null>(null)
  const [editingPresets, setEditingPresets] = useState(false)

  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
  const companyById = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies])

  // Group: where it is for (project / company / nothing), then section › sub-section.
  const groups = useMemo(() => {
    const out = new Map<string, { label: string; items: TaskDraft[] }>()
    for (const d of drafts) {
      const key = d.project_id ? `p:${d.project_id}` : d.company_id ? `c:${d.company_id}` : '-'
      const p = d.project_id ? projectById.get(d.project_id) : undefined
      const label = p ? `${p.code ? `${p.code} · ` : ''}${p.name}` : d.company_id ? companyById.get(d.company_id)?.name ?? '' : t('drafts.loose')
      if (!out.has(key)) out.set(key, { label, items: [] })
      out.get(key)!.items.push(d)
    }
    return [...out.entries()]
  }, [drafts, projectById, companyById, t])

  const toggle = (ids: string[], on: boolean) => setPicked((old) => {
    const next = new Set(old)
    for (const id of ids) { if (on) next.add(id); else next.delete(id) }
    return next
  })
  const chosen = drafts.filter((d) => picked.has(d.id))

  const addOne = () => {
    if (!title.trim()) return
    add.mutate([{ title: title.trim() }])
    setTitle('')
  }

  return (
    <div className="mx-auto flex min-h-full max-w-4xl flex-col gap-4 px-3 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-semibold"><EyeOff className="size-5" /> {t('drafts.title')}</h1>
        <div className="flex flex-wrap gap-2">
          {isManagerRole(me) && <Button variant="ghost" onClick={() => setEditingPresets(true)}><LayoutList className="size-4" />{t('presets.manage')}</Button>}
          <Button onClick={() => setApplying(true)}><LayoutList className="size-4" />{t('presets.apply')}</Button>
        </div>
      </div>
      <p className="text-sm text-muted">{t('drafts.hint')}</p>

      <div className="flex gap-2">
        <Input dir="auto" className="bidi" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('drafts.addPlaceholder')}
          onKeyDown={(e) => e.key === 'Enter' && addOne()} />
        <Button variant="primary" onClick={addOne} disabled={!title.trim()}><Plus className="size-4" />{t('common.add')}</Button>
      </div>

      {isLoading ? <Skeleton className="h-40" /> : drafts.length === 0 ? (
        <EmptyState icon={<EyeOff />} title={t('drafts.empty')} hint={t('drafts.emptyHint')} />
      ) : groups.map(([key, g]) => {
        const ids = g.items.map((d) => d.id)
        const all = ids.every((id) => picked.has(id))
        let lastHead = ''
        return (
          <section key={key} className="card overflow-hidden">
            <h2 className="flex h-12 items-center gap-3 border-b border-border px-4 text-base font-semibold">
              <input type="checkbox" checked={all} onChange={(e) => toggle(ids, e.target.checked)} className="size-4 accent-[var(--fg,#0A0A0A)]" />
              <span className="bidi flex-1 truncate">{g.label}</span>
              <span className="rounded-full bg-sand px-2.5 py-px font-num text-xs font-bold">{g.items.length}</span>
            </h2>
            {g.items.map((d) => {
              const head = [d.section, d.sub_section].filter(Boolean).join(' › ')
              const showHead = head && head !== lastHead
              lastHead = head
              return (
                <div key={d.id}>
                  {showHead && <div className="bg-side px-4 py-1.5 text-xs font-semibold tracking-wide text-muted" dir="ltr">{head}</div>}
                  <DraftRow draft={d} picked={picked.has(d.id)} onPick={(on) => toggle([d.id], on)} onOpen={() => setOpened(d)} />
                </div>
              )
            })}
          </section>
        )
      })}

      {chosen.length > 0 && (
        <div className="sticky bottom-3 z-30 mx-auto mt-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-2 rounded-xl bg-fg px-3 py-2 text-bg shadow-pop [&_button]:min-h-11 [&_button]:min-w-11 md:[&_button]:min-h-0 md:[&_button]:min-w-0">
          <span className="px-2 text-sm">{t('drafts.picked', { count: chosen.length })}</span>
          <Button size="sm" className="bg-bg text-fg hover:bg-bg/90" onClick={() => setPublishing(true)}><Send className="size-4" />{t('drafts.publish')}</Button>
          <Button size="sm" variant="ghost" className="text-bg hover:bg-white/10" onClick={() => {
            if (!confirm(t('drafts.deleteConfirm', { count: chosen.length }))) return
            del.mutate(chosen.map((d) => d.id), { onSuccess: () => setPicked(new Set()) })
          }}><Trash2 className="size-4" />{t('common.delete')}</Button>
          <button onClick={() => setPicked(new Set())} className="grid place-items-center rounded-md p-1.5 hover:bg-white/10" title={t('common.close')}><X className="size-4" /></button>
        </div>
      )}

      <NewTaskDialog open={!!opened} onOpenChange={(o) => { if (!o) setOpened(null) }} from={opened} />
      <PublishDialog drafts={chosen} open={publishing} onOpenChange={setPublishing} onDone={() => setPicked(new Set())} />
      <ApplyPresetDialog open={applying} onOpenChange={setApplying} />
      <PresetsDialog open={editingPresets} onOpenChange={setEditingPresets} />
    </div>
  )
}

function DraftRow({ draft, picked, onPick, onOpen }: { draft: TaskDraft; picked: boolean; onPick: (on: boolean) => void; onOpen: () => void }) {
  const { t } = useT()
  const me = useMe()
  const update = useUpdateDraft()
  const del = useDeleteDrafts()
  return (
    <div className={cn('group flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/70 px-4 py-2 last:border-b-0', picked && 'bg-raised')}>
      <input type="checkbox" checked={picked} onChange={(e) => onPick(e.target.checked)} className="size-4" />
      {/* The normal new-task window, filled with this draft: change anything and create it from there. */}
      <button type="button" onClick={onOpen} title={t('drafts.openHint')}
        className="flex min-h-11 min-w-[160px] flex-1 items-center gap-2 rounded-sm px-1 py-1 text-start text-sm font-medium hover:bg-raised md:min-h-8">
        <span className="bidi min-w-0 flex-1 break-words">{draft.title}</span>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-info"><SquarePen className="size-3.5" />{t('common.open')}</span>
      </button>
      <PeoplePicker value={draft.doers ?? []} onChange={(ids) => update.mutate({ id: draft.id, doers: ids })}
        filter={(p) => canBeDoer(p) && canAssignTo(me, p)} placeholder={t('drafts.who')} />
      <DueInput compact value={draft.due_at} onChange={(v) => update.mutate({ id: draft.id, due_at: v })} />
      <button onClick={() => del.mutate([draft.id])} title={t('common.delete')}
        className="rounded-md p-1.5 text-muted opacity-0 hover:bg-raised hover:text-fg group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:p-2.5 [@media(hover:none)]:opacity-100"><Trash2 className="size-4" /></button>
      {draft.notes && <p className="bidi basis-full truncate ps-8 text-xs text-muted" title={draft.notes}>{draft.notes}</p>}
    </div>
  )
}

/** Publish the picked drafts: optionally give them all to the same people and deadline. */
function PublishDialog({ drafts, open, onOpenChange, onDone }: { drafts: TaskDraft[]; open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const { t } = useT()
  const me = useMe()
  const publish = usePublishDrafts()
  const [doers, setDoers] = useState<string[]>([])
  const [owners, setOwners] = useState<string[]>([])
  const [due, setDue] = useState<string | null>(null)
  // A task for someone else needs a deadline; say which drafts still lack one.
  const noDue = drafts.filter((d) => !(due ?? d.due_at) && (doers.length ? doers : d.doers ?? []).some((id) => id !== me.id)).length
  const noOne = drafts.filter((d) => !(doers.length ? doers : d.doers ?? []).length).length
  const submit = () => publish.mutate({ ids: drafts.map((d) => d.id), doers, owners, due }, {
    onSuccess: (ids) => {
      toast.success(t('drafts.published', { count: ids.length }))
      onOpenChange(false); onDone(); setDoers([]); setOwners([]); setDue(null)
    },
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('drafts.publishTitle', { count: drafts.length })} className="max-w-lg"
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={submit} disabled={!!noDue || publish.isPending}><Send className="size-4" />{t('drafts.publish')}</Button>
      </>}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">{t('drafts.publishHint')}</p>
        <Field label={t('task.assignees')} hint={t('drafts.keepOwn')}>
          <PeoplePicker value={doers} onChange={setDoers} filter={(p) => canBeDoer(p) && canAssignTo(me, p)} placeholder={t('drafts.keepOwnShort')} />
        </Field>
        <Field label={t('drafts.owners')} hint={t('drafts.ownersHint')}>
          <PeoplePicker value={owners} onChange={setOwners} filter={(p) => isManagerRole(p)} placeholder={t('drafts.meByDefault')} />
        </Field>
        <Field label={t('task.deadline')} hint={t('drafts.keepOwn')}>
          <DueInput value={due} onChange={setDue} />
        </Field>
        {drafts.some(needsWindow) && <p className="text-sm text-accent-ink">{t('drafts.needsWindow', { list: drafts.filter(needsWindow).map((d) => d.title).join('، ') })}</p>}
        {noOne > 0 && <p className="text-sm text-muted">{t('drafts.noOne', { count: noOne })}</p>}
        {noDue > 0 && <p className="text-sm text-accent-ink">{t('drafts.needDue', { count: noDue })}</p>}
      </div>
    </Dialog>
  )
}

/** Drop a preset's list onto a project or a company as drafts, ready to check, date and publish. */
function ApplyPresetDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useT()
  const { data: presets = [] } = usePresets()
  const { data: projects = [] } = useProjects()
  const { data: companies = [] } = useCompanies()
  const add = useAddDrafts()
  const [presetId, setPresetId] = useState('')
  const [target, setTarget] = useState('')
  const preset = presets.find((p) => p.id === (presetId || presets[0]?.id))
  const submit = () => {
    if (!preset) return
    const [kind, id] = target.split(':')
    const rows = presetToDrafts(preset, { project_id: kind === 'p' ? id : null, company_id: kind === 'c' ? id : null })
    add.mutate(rows, { onSuccess: () => { toast.success(t('presets.applied', { count: rows.length })); onOpenChange(false) } })
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('presets.apply')} className="max-w-md"
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={submit} disabled={!preset || add.isPending}>{t('presets.applyN', { count: preset?.items.length ?? 0 })}</Button>
      </>}>
      {presets.length === 0 ? <p className="text-sm text-muted">{t('presets.none')}</p> : (
        <div className="flex flex-col gap-3">
          <Field label={t('presets.which')}>
            <Select value={preset?.id ?? ''} onChange={(e) => setPresetId(e.target.value)}>
              {presets.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.items.length})</option>)}
            </Select>
          </Field>
          <Field label={t('presets.forWhat')}>
            <ProjectSearchPicker value={target} onChange={setTarget} placeholder={t('drafts.loose')} label={t('presets.forWhat')}
              projects={projects.filter((p) => !p.archived_at && !p.deleted_at).map((p) => ({ ...p, id: `p:${p.id}` }))}
              more={{ title: t('nav.companies'), items: companies.filter((c) => !c.archived_at).map((c) => ({ id: `c:${c.id}`, name: c.name })) }} />
          </Field>
          <p className="text-xs text-muted">{t('presets.applyHint')}</p>
        </div>
      )}
    </Dialog>
  )
}
