/**
 * A new project, the way ProjectNamer makes one: number, code and section give the folder's name, the server builds
 * the folder in pCloud with the standard structure, and the project gets its row in the tracker.
 * "Without a folder" opens the plain form (ProjectDialog).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Select } from '@/components/ui/input'
import { useMe } from '@/features/auth/AuthProvider'
import { CompanyPicker } from '@/features/companies/CompanyPicker'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { toWinPath } from '@/lib/pcloud'
import { CODE_RE, SECTIONS, namerWarnings, projectFolderName, sectionOf, suggestCode, type NamerWarning, type SectionKey } from '../../../supabase/functions/_shared/namerCore'
import { namerErrorText, useCreateProjectFolder, useNamerInfo } from './namerApi'
import { ProjectDialog } from './ProjectDialog'

const blank = { name: '', section: 'residential' as SectionKey, number: '', code: '', city: '', big: false, company: null as string | null, lead: '' }

export function NewProjectDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (projectId: string, parts: boolean) => void }) {
  const { t } = useT()
  const me = useMe()
  const { active } = usePeople()
  const [plain, setPlain] = useState(false)
  const info = useNamerInfo(open && !plain)
  const create = useCreateProjectFolder()
  const [f, setF] = useState(blank)
  // Until the person types their own, the number and code follow the suggestion.
  const [own, setOwn] = useState({ number: false, code: false })
  const set = (v: Partial<typeof blank>) => setF((o) => ({ ...o, ...v }))
  useEffect(() => { if (open) { setPlain(false); setF({ ...blank, lead: me.role === 'admin' ? '' : me.id }); setOwn({ number: false, code: false }); create.reset() } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const d = info.data
  const number = own.number ? Number(f.number) : d?.next ?? 0
  const code = (own.code ? f.code : suggestCode(f.name)).toUpperCase()
  const section = sectionOf(f.section)!
  const taken = !!d?.used.includes(number)
  const warnings = useMemo(() => (d ? namerWarnings(f.name, code, d.known) : []), [d, f.name, code])
  const place = d?.sections[f.section]
  const numberOk = Number.isInteger(number) && number >= 1 && number <= 999
  const ready = !!d && !!f.name.trim() && CODE_RE.test(code) && !!f.city.trim() && numberOk && !taken && !!place && (f.big || d.master)
  const submit = () => {
    if (!ready || create.isPending) return
    create.mutate({ name: f.name, code, city: f.city, number, section: f.section, big: f.big, company_id: f.company, lead_id: f.lead || null, confirmed: warnings.length > 0 }, {
      onSuccess: ({ job }) => {
        if (job.state !== 'ready') toast.warning(t('namer.createdPart'))
        else if (job.tracker_state === 'waiting') toast.warning(t('namer.createdWaiting'))
        else toast.success(t('namer.created'))
        onOpenChange(false)
        if (job.project_id) onCreated(job.project_id, job.kind === 'big')
      },
      onError: (e) => { if ((e as Error).message === 'number-taken') setOwn((o) => ({ ...o, number: false })) },
    })
  }

  if (plain) return <ProjectDialog open={open} onOpenChange={onOpenChange} onSaved={(p) => onCreated(p.id, false)} />
  const problem = info.error ?? create.error
  return (
    <Dialog open={open} onOpenChange={(o) => !create.isPending && onOpenChange(o)} title={t('projects.new')} className="max-w-xl"
      footer={<>
        <Button variant="ghost" className="me-auto text-muted" onClick={() => setPlain(true)} disabled={create.isPending}>{t('namer.noFolder')}</Button>
        <Button variant="primary" onClick={submit} disabled={!ready || create.isPending}>{create.isPending ? t('namer.creating') : warnings.length ? t('namer.createAnyway') : t('namer.create')}</Button>
      </>}>
      <fieldset disabled={create.isPending} className="grid grid-cols-2 gap-3" onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && submit()}>
        <Field label={t('namer.name')} hint={t('namer.nameHint')} className="col-span-2">
          <Input autoFocus dir="ltr" maxLength={150} autoCapitalize="words" value={f.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label={t('namer.section')}>
          <Select value={f.section} onChange={(e) => set({ section: e.target.value as SectionKey })}>
            {SECTIONS.map((s) => <option key={s.key} value={s.key}>{t(`namer.sections.${s.key}`)}</option>)}
          </Select>
        </Field>
        <Field label={t('namer.city')}>
          <Input dir="auto" list="namer-cities" maxLength={60} value={f.city} onChange={(e) => set({ city: e.target.value })} />
          <datalist id="namer-cities">{d?.cities.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label={t('namer.number')}>
          <Input dir="ltr" inputMode="numeric" maxLength={3} placeholder="…" className="font-num" value={own.number ? f.number : d ? String(d.next) : ''}
            onChange={(e) => { set({ number: e.target.value.replace(/\D/g, '') }); setOwn((o) => ({ ...o, number: true })) }} />
        </Field>
        <Field label={<span className="flex justify-between">{t('projects.code')}
          {own.code && <button type="button" className="tap text-info hover:underline" onClick={() => setOwn((o) => ({ ...o, code: false }))}>{t('namer.suggest')}</button>}</span>}>
          <Input dir="ltr" maxLength={4} className="font-num uppercase" value={code} onChange={(e) => { set({ code: e.target.value }); setOwn((o) => ({ ...o, code: true })) }} />
        </Field>
        {/* Right under the number and code, so a grey button is never without its reason on a short screen. */}
        <div className="col-span-2 space-y-1 text-sm empty:hidden" role="status">
          {taken && <Bad>{t('namer.warn.number', { n: String(number).padStart(3, '0'), next: d?.next })}</Bad>}
          {!!code && !CODE_RE.test(code) && <Bad>{t('namer.err.bad-code')}</Bad>}
          {d && !place && <Bad>{t('namer.err.no-category')}</Bad>}
          {d && !d.master && !f.big && <Bad>{t('namer.err.no-master')}</Bad>}
          <Warnings list={warnings} />
          {d?.trackerError && <p className="text-muted">{t('namer.warn.tracker')}</p>}
          {problem && <Bad>{namerErrorText(problem)}</Bad>}
          {create.isPending && <p className="text-muted">{t('namer.creatingHint')}</p>}
        </div>
        <div role="radiogroup" aria-label={t('namer.kind')} className="col-span-2 grid gap-2 sm:grid-cols-2">
          {[false, true].map((big) => (
            <button key={String(big)} type="button" role="radio" aria-checked={f.big === big} onClick={() => set({ big })}
              className={cn('rounded-xl border p-3 text-start', f.big === big ? 'border-fg bg-raised' : 'border-line hover:bg-raised')}>
              <b className="block text-sm font-semibold">{t(big ? 'namer.big' : 'namer.small')}</b>
              <span className="block text-xs leading-5 text-muted">{t(big ? 'namer.bigHint' : 'namer.smallHint')}</span>
            </button>
          ))}
        </div>
        <Field label={t('companies.field')}><CompanyPicker value={f.company} onChange={(company) => set({ company })} /></Field>
        <Field label={t('projects.lead')}>
          <Select value={f.lead} onChange={(e) => set({ lead: e.target.value })}>
            <option value="">—</option>
            {active.filter((p) => p.role === 'admin' || p.role === 'top_manager' || p.role === 'manager').map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </Select>
        </Field>
        <FolderPreview className="col-span-2" name={f.name.trim() && numberOk ? projectFolderName(number, section.code, code, f.name) : ''} place={place ? toWinPath(place) : ''} />
      </fieldset>
    </Dialog>
  )
}

export const Bad = ({ children }: { children: ReactNode }) => <p className="bidi text-accent-ink">{children}</p>
export function Warnings({ list }: { list: NamerWarning[] }) {
  const { t } = useT()
  return <>{list.map((w) => <Bad key={w.kind + w.folder}>{t(`namer.warn.${w.kind}`, { folder: `\u2068${w.folder}\u2069`, pct: w.pct })}</Bad>)}</>
}

/** The exact folder name, and where it goes. */
export function FolderPreview({ name, place, className }: { name: string; place: string; className?: string }) {
  const { t } = useT()
  return (
    <div className={cn('rounded-xl bg-raised p-3', className)}>
      <span className="block text-xs text-muted">{t('namer.preview')}</span>
      <b className="font-num mt-1 block break-words text-[15px] font-semibold leading-6"><bdi dir="ltr">{name || '—'}</bdi></b>
      {place && <span className="block break-words text-xs text-muted"><bdi dir="ltr">{place}</bdi></span>}
    </div>
  )
}
