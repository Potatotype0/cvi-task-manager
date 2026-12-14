import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Select } from '@/components/ui/input'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { PROJECT_STATUSES, PROJECT_TYPES, type Project } from '@/lib/types'
import { useSaveProject, type ProjectInput } from './api'
import { useCompanies } from '@/features/companies/api'
import { FolderField } from '@/features/tasks/FolderField'

const blank = (deptId: string | null, leadId: string): ProjectInput => ({
  name: '', code: null, client_name: null, location: null, folder_path: null, folder_id: null, type: 'residential', status: 'active',
  start_date: null, end_date: null, budget_hours: null, company_id: null, lead_id: leadId, department_id: deptId, track_hours: false,
})

export function ProjectDialog({ open, onOpenChange, project, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; project?: Project | null; onSaved?: (p: Project) => void
}) {
  const { t } = useT()
  const me = useMe()
  const { active } = usePeople()
  const save = useSaveProject()
  const { data: companies = [] } = useCompanies()
  const [form, setForm] = useState<ProjectInput>(blank(me.department_id, me.id))
  useEffect(() => { if (open) setForm(project ? { ...project } : blank(me.department_id, me.id)) }, [open, project]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof ProjectInput>(k: K, v: ProjectInput[K]) => setForm((f) => ({ ...f, [k]: v }))
  const text = (k: 'code' | 'client_name' | 'location' | 'folder_path') => ({ value: (form[k] as string) ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value || null) })
  const submit = () => {
    if (!form.name.trim()) return
    const { id: _id, created_at: _c, created_by: _b, ...rest } = form as ProjectInput & { id?: string; created_at?: string }
    save.mutate({ ...rest, id: project?.id, name: form.name.trim() }, { onSuccess: (p) => { onOpenChange(false); onSaved?.(p) } })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={project ? t('projects.settings') : t('projects.new')} className="max-w-xl"
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={submit} disabled={!form.name.trim() || save.isPending}>{project ? t('common.save') : t('common.create')}</Button>
      </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('projects.name')} className="col-span-2">
          <Input autoFocus dir="auto" className="bidi" value={form.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field label={t('projects.code')}><Input dir="ltr" placeholder="CVI-25-014" {...text('code')} /></Field>
        <Field label={t('projects.client')}><Input dir="auto" {...text('client_name')} /></Field>
        <Field label={t('companies.field')}>
          <Select value={form.company_id ?? ''} onChange={(e) => set('company_id', e.target.value || null)}>
            <option value="">{t('companies.none')}</option>
            {companies.filter((c) => !c.archived_at || c.id === form.company_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label={t('projects.location')}><Input dir="auto" {...text('location')} /></Field>
        <Field label={t('folder.projectLabel')} className="col-span-2">
          <FolderField placeholder={t('folder.placeholder')} value={{ path: form.folder_path ?? '', id: form.folder_id ?? null }}
            onChange={(v) => setForm((f) => ({ ...f, folder_path: v.path || null, folder_id: v.path ? v.id : null }))} />
          <span className="mt-1 block text-xs text-muted">{t('folder.projectHint')}</span>
        </Field>
        <Field label={t('projects.type')}>
          <Select value={form.type} onChange={(e) => set('type', e.target.value as Project['type'])}>
            {PROJECT_TYPES.map((x) => <option key={x} value={x}>{t(`projectType.${x}`)}</option>)}
          </Select>
        </Field>
        <Field label={t('projects.status')}>
          <Select value={form.status} onChange={(e) => set('status', e.target.value as Project['status'])}>
            {PROJECT_STATUSES.map((x) => <option key={x} value={x}>{t(`projectStatus.${x}`)}</option>)}
          </Select>
        </Field>
        <Field label={t('projects.lead')}>
          <Select value={form.lead_id ?? ''} onChange={(e) => set('lead_id', e.target.value || null)}>
            <option value="">—</option>
            {active.filter((p) => p.role === 'admin' || p.role === 'top_manager' || p.role === 'manager').map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </Select>
        </Field>
        <Field label={t('projects.start')}><Input type="date" value={form.start_date ?? ''} onChange={(e) => set('start_date', e.target.value || null)} /></Field>
        <Field label={t('projects.end')}><Input type="date" value={form.end_date ?? ''} onChange={(e) => set('end_date', e.target.value || null)} /></Field>
      </div>
    </Dialog>
  )
}
