/** Phone, a new task: what, for whom, when. Everything else is one tap away and says what it holds. */
import { ChevronDown, FolderOpen, ListChecks, Building2, Mic, SlidersHorizontal, Square, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { AutoTextarea } from '@/components/ui/input'
import { Sheet, SheetClose } from '@/components/ui/dialog'
import { useDictation } from '@/features/tasks/useDictation'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { dueLabel, formatDue, quickDueDays, toDueAt, todayISO } from '@/lib/dates'
import { Act, Head } from './parts'

function Fold({ icon, label, value, children }: { icon: ReactNode; label: string; value: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="border-b border-border">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-[58px] w-full items-center gap-3 text-start [&>svg]:size-[21px] [&>svg]:shrink-0">
        {icon}<span className="flex-1 text-base font-medium">{label}</span>
        <span className="bidi max-w-[50%] truncate text-sm text-muted">{value}</span>
        <ChevronDown className={cn('!size-[18px] text-subtle transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="flex flex-col gap-4 pb-5 pt-1">{children}</div>}
    </section>
  )
}

export function PhoneNewTask({ open, onOpenChange, title, onTitle, onSpoken, due, onDue, who, project, files, steps, projectName, fileCount, stepCount, more, dueField, warn, submitLabel, canSubmit, onSubmit, onDraft }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; onTitle: (v: string) => void
  /** The whole spoken line, once the person stops: names, days and projects are picked out of it. */
  onSpoken: (said: string) => void
  due: string | null; onDue: (v: string | null) => void
  who: ReactNode; project: ReactNode; files: ReactNode; steps: ReactNode; more: ReactNode; dueField: ReactNode; warn?: string | null
  projectName: string; fileCount: number; stepCount: number; submitLabel: string; canSubmit: boolean; onSubmit: () => void; onDraft?: () => void
}) {
  const { t, locale } = useT()
  const mic = useDictation({ onText: onTitle, onEnd: onSpoken })
  const [other, setOther] = useState(false)
  const q = quickDueDays()
  const today = todayISO()
  // Today only while its 4 PM deadline is still ahead.
  const days = [...new Set([...(q.today === today && Date.parse(toDueAt(today)) > Date.now() ? [today] : []), q.tomorrow, q.in2, q.nextWeek])]
  const chosen = days.find((d) => due === toDueAt(d))
  const showField = other || (!!due && !chosen)
  const chip = (on: boolean) => cn('press min-h-12 rounded-xl border px-4 text-[15px] font-semibold', on ? 'border-fg bg-fg text-bg' : 'border-subtle bg-surface')
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t('task.new')}>
      <header className="flex shrink-0 items-center justify-between gap-3 px-5 pb-1 pt-[calc(12px+env(safe-area-inset-top))]">
        <h2 className="text-[22px] font-bold">{t('task.new')}</h2>
        <SheetClose aria-label={t('common.close')} className="grid size-12 place-items-center rounded-xl bg-chip"><X className="size-[22px]" /></SheetClose>
      </header>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">
        <div className="flex items-end gap-2.5 border-b-2 border-fg py-2">
          <AutoTextarea value={title} onChange={(e) => onTitle(e.target.value.replace(/\n/g, ' '))} dir={title ? 'auto' : undefined} placeholder={t('phone.what')} aria-label={t('phone.what')}
            className="bidi min-w-0 flex-1 bg-transparent py-1.5 rtl:!text-right !text-[23px] font-semibold leading-[1.5] outline-none" />
          {mic.supported && (
            <button type="button" onClick={mic.toggle} aria-label={t(mic.listening ? 'phone.stopSpeaking' : 'phone.speak')} aria-pressed={mic.listening}
              className={cn('press grid size-[52px] shrink-0 place-items-center rounded-full', mic.listening ? 'bg-accent text-white motion-safe:animate-pulse' : 'bg-chip')}>
              {mic.listening ? <Square className="size-5 fill-current" /> : <Mic className="size-6" />}
            </button>
          )}
        </div>
        <Head>{t('phone.whom')}</Head>
        <div className="pt-2">{who}</div>
        <Head>{t('phone.whenQ')}</Head>
        <div className="flex flex-wrap gap-2 pt-2">
          {days.map((d) => <button key={d} type="button" aria-pressed={chosen === d && !other} onClick={() => { setOther(false); onDue(toDueAt(d)) }} className={chip(chosen === d && !other)}>{dueLabel(d, locale, today)}</button>)}
          <button type="button" aria-pressed={showField} onClick={() => setOther(true)} className={chip(showField)}>{t('phone.otherDay')}</button>
        </div>
        {showField ? <div className="pt-3 [&_button]:!h-[52px]">{dueField}</div> : due && <p className="pt-2.5 text-sm text-muted">{formatDue(due, locale)}</p>}
        {warn && <p className="pt-2 text-sm font-medium text-accent-ink">{warn}</p>}
        <div className="pt-3">
          <Fold icon={<Building2 />} label={t('task.project')} value={projectName}>{project}</Fold>
          <Fold icon={<FolderOpen />} label={t('phone.files')} value={fileCount ? t('phone.chosen', { count: fileCount }) : t('phone.filesRow')}>{files}</Fold>
          <Fold icon={<ListChecks />} label={t('task.checklist')} value={stepCount ? t('phone.steps', { count: stepCount }) : t('phone.optional')}>{steps}</Fold>
          <Fold icon={<SlidersHorizontal />} label={t('task.moreOptions')} value={t('phone.moreHint')}>{more}</Fold>
        </div>
      </div>
      <div className="flex shrink-0 gap-2 border-t border-border px-5 pb-4 pt-3">
        <Act big className="min-w-0 flex-1" disabled={!canSubmit} onClick={onSubmit}><span className="truncate">{submitLabel}</span></Act>
        {onDraft && <Act big kind="line" className="text-[15px]" onClick={onDraft}>{t('phone.draft')}</Act>}
      </div>
    </Sheet>
  )
}
