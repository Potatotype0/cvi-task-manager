/** The parts of a project (01-RES-HOUSES, 02-SER-MOSQUE…): folders inside its folder, each with the full structure. */
import { Folder } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Skeleton } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Select } from '@/components/ui/input'
import { useT } from '@/i18n'
import type { Project } from '@/lib/types'
import { COMPONENT_SECTIONS, componentFolderName, namerWarnings, sectionOf, type SectionKey } from '../../../supabase/functions/_shared/namerCore'
import { Bad, FolderPreview, Warnings } from './NewProjectDialog'
import { namerErrorText, useCreatePart, useParts } from './namerApi'

export function PartsDialog({ open, onOpenChange, project }: { open: boolean; onOpenChange: (o: boolean) => void; project: Project }) {
  const { t } = useT()
  const parts = useParts(project.id, open)
  const create = useCreatePart()
  const [name, setName] = useState('')
  const [section, setSection] = useState<SectionKey>('residential')
  const [typed, setTyped] = useState<string | null>(null)
  useEffect(() => { if (open) { setName(''); setTyped(null); create.reset() } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const d = parts.data
  const number = typed === null ? d?.next ?? 0 : Number(typed)
  const taken = d?.known.some((c) => c.number === number)
  const numberOk = Number.isInteger(number) && number >= 1 && number <= 99
  const warnings = useMemo(() => (d ? namerWarnings(name, '', d.known) : []), [d, name])
  const ready = !!d && !!name.trim() && numberOk && !taken
  const submit = () => {
    if (!ready || create.isPending) return
    create.mutate({ projectid: project.id, name, number, section, confirmed: warnings.length > 0 }, {
      onSuccess: ({ job }) => { if (job.state === 'ready') toast.success(t('namer.partCreated')); else toast.warning(t('namer.createdPart')); setName(''); setTyped(null) },
    })
  }
  const problem = parts.error ?? create.error
  return (
    <Dialog open={open} onOpenChange={(o) => !create.isPending && onOpenChange(o)} title={t('namer.parts')} className="max-w-lg"
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={create.isPending}>{t('common.close')}</Button>
        <Button variant="primary" onClick={submit} disabled={!ready || create.isPending}>{create.isPending ? t('namer.creating') : warnings.length ? t('namer.createAnyway') : t('namer.addPart')}</Button>
      </>}>
      <div className="space-y-4">
        <p className="text-sm leading-6 text-muted">{t('namer.partsHint')}</p>
        {parts.isLoading ? <Skeleton className="h-16" /> : d && (d.known.length === 0 ? <p className="text-sm text-muted">{t('namer.noParts')}</p> : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {d.known.map((c) => <li key={c.folder} dir="ltr" className="font-num flex items-center gap-2 px-3 py-2.5 text-sm"><Folder className="size-4 shrink-0 text-muted" /><span className="min-w-0 break-words">{c.folder}</span></li>)}
          </ul>
        ))}
        <fieldset disabled={create.isPending || !d} className="grid grid-cols-2 gap-3" onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && submit()}>
          <Field label={t('namer.partName')} hint={t('namer.nameHint')} className="col-span-2"><Input dir="ltr" maxLength={150} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label={t('namer.section')}>
            <Select value={section} onChange={(e) => setSection(e.target.value as SectionKey)}>{COMPONENT_SECTIONS.map((s) => <option key={s} value={s}>{t(`namer.sections.${s}`)}</option>)}</Select>
          </Field>
          <Field label={t('namer.number')}>
            <Input dir="ltr" inputMode="numeric" maxLength={2} className="font-num" value={typed ?? (d ? String(d.next) : '')} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))} />
          </Field>
          <FolderPreview className="col-span-2" name={name.trim() && numberOk ? componentFolderName(number, sectionOf(section)!.code, name) : ''} place="" />
        </fieldset>
        <div className="space-y-1 text-sm empty:hidden" role="status">
          {taken && <Bad>{t('namer.warn.number', { n: String(number).padStart(2, '0'), next: d?.next })}</Bad>}
          <Warnings list={warnings} />
          {problem && <Bad>{namerErrorText(problem)}</Bad>}
          {create.isPending && <p className="text-muted">{t('namer.creatingHint')}</p>}
        </div>
      </div>
    </Dialog>
  )
}
