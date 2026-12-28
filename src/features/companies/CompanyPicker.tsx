/**
 * Choosing a company on a task or project. Managers can also add a new one right here:
 * it is saved to the shared list and chosen. Editing and deleting are on the companies page.
 */
import { useState, type ComponentProps } from 'react'
import { Select } from '@/components/ui/input'
import { useMe } from '@/features/auth/AuthProvider'
import { useT } from '@/i18n'
import { isManagerRole } from '@/lib/permissions'
import { useCompanies } from './api'
import { CompanyDialog } from './CompaniesPage'

const NEW = '__new__'

/** Is there anything to show? With no companies yet, only a manager (who can add one) sees the field. */
export function useHasCompanyField() {
  const me = useMe()
  const { data: companies = [] } = useCompanies()
  return companies.length > 0 || isManagerRole(me)
}

export function CompanyPicker({ value, onChange, fromProjectId, bare, ...rest }: {
  value: string | null; onChange: (id: string | null) => void
  /** The project's company, used while the task names none itself. */
  fromProjectId?: string | null
  /** A plain select, for the task panel's compact rows. */
  bare?: boolean
} & Omit<ComponentProps<'select'>, 'value' | 'onChange' | 'ref'>) {
  const { t } = useT()
  const me = useMe()
  const { data: companies = [] } = useCompanies()
  const [adding, setAdding] = useState(false)
  const fromProject = fromProjectId ? companies.find((c) => c.id === fromProjectId) : undefined
  const El = bare ? 'select' : Select
  return (
    <>
      <El {...rest} value={value ?? ''} onChange={(e) => e.target.value === NEW ? setAdding(true) : onChange(e.target.value || null)}>
        <option value="">{fromProject ? t('companies.fromProject', { name: fromProject.name }) : t('companies.none')}</option>
        {companies.filter((c) => !c.archived_at || c.id === value).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        {isManagerRole(me) && !rest.disabled && <option value={NEW}>＋ {t('companies.new')}…</option>}
      </El>
      {/* Keys typed in this window must not reach the form behind it (Ctrl+Enter there creates the task). */}
      <div className="contents" onKeyDown={(e) => e.stopPropagation()}>
        <CompanyDialog company={null} open={adding} onOpenChange={setAdding} onSaved={(c) => onChange(c.id)} />
      </div>
    </>
  )
}
