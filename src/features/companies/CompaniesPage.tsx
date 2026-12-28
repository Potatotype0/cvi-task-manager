/**
 * "الشركات": the companies the office always works with. Each one opens to its projects and
 * its tasks, active and finished. A task can belong to a company directly (a brochure,
 * a portfolio) or through its project.
 */
import { Briefcase, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { EmptyState, Skeleton } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Textarea } from '@/components/ui/input'
import { useMe } from '@/features/auth/AuthProvider'
import { useProjects } from '@/features/projects/api'
import { useT } from '@/i18n'
import { isManagerRole } from '@/lib/permissions'
import type { Company } from '@/lib/types'
import { useCompanies, useDeleteCompany, useSaveCompany } from './api'

export function CompaniesPage() {
  const { t } = useT()
  const me = useMe()
  const { data: companies = [], isLoading } = useCompanies()
  const { data: projects = [] } = useProjects()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Company | 'new' | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const mgr = isManagerRole(me)
  const del = useDeleteCompany()

  const projectCount = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of projects) if (p.company_id && !p.deleted_at) m.set(p.company_id, (m.get(p.company_id) ?? 0) + 1)
    return m
  }, [projects])
  const s = q.trim().toLowerCase()
  const list = companies.filter((c) => (showArchived || !c.archived_at) && (!s || c.name.toLowerCase().includes(s)))

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 px-3 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-semibold"><Briefcase className="size-5" /> {t('companies.title')}</h1>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
          <label className="flex h-10 w-full items-center gap-2 rounded-md border sm:w-56 md:h-9 border-line bg-surface px-3">
            <Search className="size-4 shrink-0 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('common.search')} dir="auto" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
          </label>
          {mgr && <Button variant="primary" onClick={() => setEditing('new')}><Plus className="size-4" />{t('companies.new')}</Button>}
        </div>
      </div>
      <p className="text-sm text-muted">{t('companies.hint')}</p>

      {isLoading ? <Skeleton className="h-40" /> : list.length === 0 ? (
        <EmptyState icon={<Briefcase />} title={t('companies.empty')} hint={mgr ? t('companies.emptyHint') : undefined} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {list.map((c) => (
            <div key={c.id} className="card group relative flex items-center gap-3 p-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-chip text-base font-semibold">{c.name.trim()[0]}</span>
              <Link to={`/companies/${c.id}`} className="min-w-0 flex-1 after:absolute after:inset-0">
                <span className="bidi block truncate font-semibold">{c.name}</span>
                <span className="block text-xs text-muted">
                  {t('companies.projects', { count: projectCount.get(c.id) ?? 0 })}
                  {c.archived_at && <> · {t('companies.archived')}</>}
                </span>
              </Link>
              {mgr && (
                <span className="relative z-10 flex items-center gap-0.5">
                  <button onClick={() => setEditing(c)} title={t('common.edit')} className="rounded-md p-3 text-muted hover:bg-raised hover:text-fg md:p-1.5">
                    <Pencil className="size-4" />
                  </button>
                  <button onClick={() => confirm(t('companies.confirmDelete', { name: c.name })) && del.mutate(c.id)} disabled={del.isPending}
                    title={t('companies.delete')} className="rounded-md p-3 text-[#DC2626] hover:bg-[#FEE2E2] md:p-1.5">
                    <Trash2 className="size-4" />
                  </button>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {companies.some((c) => c.archived_at) && (
        <button onClick={() => setShowArchived(!showArchived)} className="self-start text-sm text-muted underline-offset-4 hover:underline">
          {showArchived ? t('companies.hideArchived') : t('companies.showArchived')}
        </button>
      )}
      <CompanyDialog company={editing === 'new' ? null : editing} open={!!editing} onOpenChange={(o) => !o && setEditing(null)} />
    </div>
  )
}

export function CompanyDialog({ company, open, onOpenChange, onSaved }: { company: Company | null; open: boolean; onOpenChange: (o: boolean) => void; onSaved?: (c: Company) => void }) {
  const { t } = useT()
  const save = useSaveCompany()
  const del = useDeleteCompany()
  const navigate = useNavigate()
  const remove = () => company && confirm(t('companies.confirmDelete', { name: company.name })) &&
    del.mutate(company.id, { onSuccess: () => { onOpenChange(false); navigate('/companies') } })
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [notes, setNotes] = useState('')
  const [seen, setSeen] = useState<string | null | undefined>(undefined)
  // Fill the form each time it opens.
  const key = open ? company?.id ?? 'new' : undefined
  if (key !== seen) {
    setSeen(key)
    setName(company?.name ?? ''); setPhone(company?.phone ?? ''); setNotes(company?.notes ?? '')
  }
  const submit = (archived_at = company?.archived_at ?? null) => {
    if (!name.trim()) return
    save.mutate({ id: company?.id, name, phone, notes, archived_at }, { onSuccess: (c) => { onOpenChange(false); onSaved?.(c) } })
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={company ? t('companies.edit') : t('companies.new')} className="max-w-md"
      footer={<>
        {company && (
          <span className="me-auto flex gap-1">
            <Button variant="ghost" className="text-[#DC2626] hover:bg-[#FEE2E2]" onClick={remove} disabled={del.isPending}>
              <Trash2 className="size-4" /> {t('companies.delete')}
            </Button>
            <Button variant="ghost" onClick={() => submit(company.archived_at ? null : new Date().toISOString())}>
              {company.archived_at ? t('companies.restore') : t('companies.archive')}
            </Button>
          </span>
        )}
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={() => submit()} disabled={!name.trim() || save.isPending}>{company ? t('common.save') : t('common.create')}</Button>
      </>}>
      <div className="flex flex-col gap-3">
        <Field label={t('companies.name')}><Input autoFocus dir="auto" className="bidi" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !save.isPending && submit()} /></Field>
        <Field label={t('companies.phone')}><Input dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Field label={t('companies.notes')}><Textarea dir="auto" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
    </Dialog>
  )
}
