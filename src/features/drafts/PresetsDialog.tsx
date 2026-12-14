/**
 * Managers: make and edit presets (القوالب). Each line is section, sub-section, the work,
 * and who usually does it, like the office's villa drawing list.
 */
import { Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Select } from '@/components/ui/input'
import { useMe } from '@/features/auth/AuthProvider'
import { PeoplePicker } from '@/features/tasks/pickers'
import { useT } from '@/i18n'
import { canAssignTo, canBeDoer } from '@/lib/permissions'
import type { PresetItem } from '@/lib/types'
import { useDeletePreset, usePresets, useSavePreset } from './api'

const blankLine = (from?: PresetItem): PresetItem => ({ section: from?.section ?? '', sub: from?.sub ?? '', title: '', doers: [] })

export function PresetsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useT()
  const me = useMe()
  const { data: presets = [] } = usePresets()
  const save = useSavePreset()
  const remove = useDeletePreset()
  const [id, setId] = useState<string>('')
  const [name, setName] = useState('')
  const [items, setItems] = useState<PresetItem[]>([])

  // Open on the first preset; switching presets loads its lines.
  useEffect(() => { if (open && !id && presets[0]) setId(presets[0].id) }, [open, presets, id])
  useEffect(() => {
    const p = presets.find((x) => x.id === id)
    setName(p?.name ?? '')
    setItems(p ? p.items.map((it) => ({ ...blankLine(), ...it })) : [blankLine()])
  }, [id, presets])

  const setLine = (i: number, patch: Partial<PresetItem>) => setItems((old) => old.map((it, j) => (j === i ? { ...it, ...patch } : it)))
  const submit = () => save.mutate({ id: id || undefined, name, items: items.filter((it) => it.title.trim()) }, { onSuccess: (p) => setId(p.id) })

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('presets.manage')} className="max-w-4xl"
      footer={<>
        {id && <Button variant="ghost" className="me-auto" onClick={() => { if (confirm(t('presets.deleteConfirm'))) remove.mutate(id, { onSuccess: () => setId('') }) }}><Trash2 className="size-4" />{t('common.delete')}</Button>}
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.close')}</Button>
        <Button variant="primary" onClick={submit} disabled={!name.trim() || save.isPending}>{t('common.save')}</Button>
      </>}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t('presets.which')} className="min-w-[200px] flex-1">
            <Select value={id} onChange={(e) => setId(e.target.value)}>
              {!id && <option value="">{t('presets.newOne')}</option>}
              {presets.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.items.length})</option>)}
            </Select>
          </Field>
          <Button onClick={() => setId('')}><Plus className="size-4" />{t('presets.new')}</Button>
        </div>
        <Field label={t('presets.name')}><Input dir="auto" className="bidi" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="max-h-[50vh] overflow-auto rounded-md border border-line">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-side text-xs text-muted">
              <tr>
                <th className="px-2 py-1.5 text-start font-medium">{t('presets.section')}</th>
                <th className="px-2 py-1.5 text-start font-medium">{t('presets.sub')}</th>
                <th className="px-2 py-1.5 text-start font-medium">{t('presets.work')}</th>
                <th className="px-2 py-1.5 text-start font-medium">{t('presets.who')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={i} className="border-t border-border/70">
                  <td className="px-1"><input dir="auto" value={it.section} onChange={(e) => setLine(i, { section: e.target.value })} className="w-full rounded-sm bg-transparent px-1.5 py-1 outline-none hover:bg-raised focus:bg-raised" /></td>
                  <td className="px-1"><input dir="auto" value={it.sub} onChange={(e) => setLine(i, { sub: e.target.value })} className="w-full rounded-sm bg-transparent px-1.5 py-1 outline-none hover:bg-raised focus:bg-raised" /></td>
                  <td className="px-1"><input dir="auto" value={it.title} onChange={(e) => setLine(i, { title: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter') setItems((old) => [...old.slice(0, i + 1), blankLine(it), ...old.slice(i + 1)]) }}
                    className="w-full min-w-[180px] rounded-sm bg-transparent px-1.5 py-1 outline-none hover:bg-raised focus:bg-raised" /></td>
                  <td className="px-1"><PeoplePicker value={it.doers} onChange={(ids) => setLine(i, { doers: ids })} filter={(p) => canBeDoer(p) && canAssignTo(me, p)} placeholder="—" /></td>
                  <td className="px-1"><button onClick={() => setItems((old) => old.filter((_, j) => j !== i))} className="rounded p-1 text-muted hover:bg-raised hover:text-fg" title={t('common.remove')}><X className="size-4" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Button variant="ghost" className="self-start" onClick={() => setItems((old) => [...old, blankLine(old[old.length - 1])])}><Plus className="size-4" />{t('presets.addLine')}</Button>
      </div>
    </Dialog>
  )
}
