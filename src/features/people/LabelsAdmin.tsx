/** Admin: team labels on people, task labels, team managers, and the Excel backup. */
import { InfoTip } from '@/components/ui/bits'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Plus, Tag } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { exportAll } from '@/features/backup/exportExcel'
import { useLabels } from '@/features/tasks/workApi'
import { useT } from '@/i18n'
import i18n from '@/i18n'
import { cn } from '@/lib/cn'
import { todayISO } from '@/lib/dates'
import { errorKey, supabase } from '@/lib/supabase'
import type { Profile } from '@/lib/types'

const ok = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T }
const fail = (e: unknown) => toast.error(i18n.t(errorKey(e)))

export function useProfileLabels() {
  return useQuery({
    queryKey: ['profile-labels'],
    queryFn: async () => ok(await supabase.from('profile_labels').select('profile_id, label_id')) as { profile_id: string; label_id: string }[],
  })
}

/** Site / Office chips on a person's row; click to switch a team on or off. */
export function TeamChips({ person }: { person: Profile }) {
  const { pick } = useT()
  const qc = useQueryClient()
  const { data: labels = [] } = useLabels()
  const { data: links = [] } = useProfileLabels()
  const toggle = useMutation({
    mutationFn: async ({ labelId, on }: { labelId: string; on: boolean }) => {
      if (on) ok(await supabase.from('profile_labels').delete().match({ profile_id: person.id, label_id: labelId }))
      else ok(await supabase.from('profile_labels').insert({ profile_id: person.id, label_id: labelId }))
    },
    onError: fail,
    onSettled: () => qc.invalidateQueries({ queryKey: ['profile-labels'] }),
  })
  return (
    <div className="flex gap-1">
      {labels.filter((l) => l.kind === 'team').map((l) => {
        const on = links.some((x) => x.profile_id === person.id && x.label_id === l.id)
        return (
          <button key={l.id} onClick={() => toggle.mutate({ labelId: l.id, on })} aria-pressed={on}
            className={cn('h-7 rounded-full px-2.5 text-xs', on ? 'bg-fg text-bg' : 'bg-raised text-muted')}>{pick(l)}</button>
        )
      })}
    </div>
  )
}

export function LabelsAdmin({ people }: { people: Profile[] }) {
  const { t, pick, locale } = useT()
  const qc = useQueryClient()
  const { data: labels = [] } = useLabels()
  const [name, setName] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['labels'] })
  const save = useMutation({
    mutationFn: async (row: { id?: string; kind?: 'task'; name_ar?: string; name_en?: string; manager_id?: string | null }) => {
      if (row.id) { const { id, ...patch } = row; ok(await supabase.from('labels').update(patch).eq('id', id)) }
      else ok(await supabase.from('labels').insert({ ...row, position: labels.length + 1 }))
    },
    onError: fail, onSettled: refresh,
  })
  const managers = people.filter((p) => p.active && p.role === 'manager')
  const nameKey = locale === 'ar' ? 'name_ar' : 'name_en'

  return (
    <section className="mt-8 grid gap-4 md:grid-cols-2">
      <div className="card p-4">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Tag className="size-4" /> {t('people.teams')}</h2>
        <ul className="space-y-2">
          {labels.filter((l) => l.kind === 'team').map((l) => (
            <li key={l.id} className="flex items-center gap-2 text-sm">
              <span className="w-20 font-medium">{pick(l)}</span>
              <select value={l.manager_id ?? ''} onChange={(e) => save.mutate({ id: l.id, manager_id: e.target.value || null })}
                className="h-8 flex-1 rounded border border-border bg-surface px-1">
                <option value="">{t('people.noManager')}</option>
                {managers.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            </li>
          ))}
        </ul>
        <h2 className="mb-2 mt-5 text-sm font-semibold">{t('people.taskLabels')}</h2>
        <ul className="space-y-1.5">
          {labels.filter((l) => l.kind === 'task').map((l) => (
            <li key={l.id}>
              <Input defaultValue={pick(l)} key={pick(l)} className="bidi h-8" dir="auto"
                onBlur={(e) => e.target.value.trim() && e.target.value !== pick(l) && save.mutate({ id: l.id, [nameKey]: e.target.value.trim() })} />
            </li>
          ))}
        </ul>
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { save.mutate({ kind: 'task', name_ar: name.trim(), name_en: name.trim() }); setName('') } }}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('people.newLabel')} className="h-8" dir="auto" />
          <Button size="sm" type="submit"><Plus /> {t('common.create')}</Button>
        </form>
      </div>
      <BackupCard />
    </section>
  )
}

const PAGE = 1000

async function fetchAll(table: string, columns: string[]) {
  const rows: Record<string, unknown>[] = []
  for (let from = 0; ; from += PAGE) {
    const page = ok(await supabase.from(table).select(columns.join(',')).range(from, from + PAGE - 1)) as unknown as Record<string, unknown>[]
    rows.push(...page)
    if (page.length < PAGE) return rows
  }
}

function BackupCard() {
  const { t } = useT()
  const [busy, setBusy] = useState(false)
  const download = async () => {
    setBusy(true)
    try {
      const blob = await exportAll(fetchAll)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `CVI-Tasks-backup-${todayISO()}.xlsx`
      a.click()
      URL.revokeObjectURL(a.href)
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return (
    <div className="card p-4">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Download className="size-4" /> {t('people.backup')} <InfoTip text={t('people.backupHint')} /></h2>
      <Button onClick={download} disabled={busy}><Download /> {t('people.backupDownload')}</Button>
    </div>
  )
}
