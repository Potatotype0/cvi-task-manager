/**
 * قائمة التحقق: a checklist for each person on the task, read only by that person and the managers
 * (the database hides it from colleagues, 0047). Every step can hold the pCloud places of its files
 * and folders, behind a blue pCloud button so the list stays short.
 *   StepLists  the lists themselves (also used in the new-task window, before anything is saved)
 *   Checklist  the section in a task's work window
 */
import { Check, ChevronDown, Copy, FolderCheck, FolderPlus, FolderSearch, Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Avatar } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { assigneeIds, type Task } from '@/lib/types'
import { useChecklist, useChecklistMutations } from './api'
import { addPlaces, groupSteps, placesPatch, stepPlaces, type Step, type StepPlace } from './checklistLogic'
import { FolderPicker, ShowInPcloudButton, useShowInPcloud } from './FolderField'
import { copyText } from './TaskWhere'

export interface StepListsProps {
  items: Step[]
  doers: string[]
  /** May this viewer add to a person's list (null = the only list when nobody is chosen yet)? */
  canAdd: (member: string | null) => boolean
  /** Change the words or delete. */
  canEdit: (s: Step) => boolean
  /** Tick, and set the pCloud place. */
  canWork: (s: Step) => boolean
  onAdd: (member: string | null, text: string) => void
  /** Without it there are no tick boxes (a task not made yet). */
  onTick?: (s: Step, done: boolean) => void
  onText: (s: Step, text: string) => void
  /** All the files and folders of a step, after adding or taking one off. */
  onPlaces: (s: Step, places: StepPlace[]) => void
  onRemove: (s: Step) => void
  /** A manager's view: one closed line per person, opened with a tap. */
  collapsed?: boolean
}

export function StepLists({ items, doers, canAdd, collapsed = false, ...row }: StepListsProps) {
  const { t } = useT()
  const me = useMe()
  const { byId } = usePeople()
  // My own list first; a list with nothing in it shows only to someone who may add to it.
  const groups = groupSteps(items, doers).filter((g) => g.items.length > 0 || canAdd(g.member))
    .sort((a, b) => Number(b.member === me.id) - Number(a.member === me.id))
  const named = doers.length > 1 || (collapsed && doers.length > 0)
  const [opened, setOpened] = useState<string[]>([])

  return (
    <div className="flex flex-col gap-3">
      {groups.map((g) => {
        const id = g.member ?? 'shared'
        // My own list is work to do, so it is never closed.
        const folds = collapsed && named && g.member !== me.id
        const show = !folds || opened.includes(id)
        const done = g.items.filter((i) => i.done).length
        const Head = folds ? 'button' : 'div'
        return (
        <div key={id} className={cn(named && 'rounded-[10px] border border-border px-3 py-2', named && g.member === me.id && 'border-line bg-raised/60')}>
          {named && (
            <Head {...(folds ? { type: 'button' as const, 'aria-expanded': show, onClick: () => setOpened((o) => (show ? o.filter((x) => x !== id) : [...o, id])) } : {})}
              className={cn('flex w-full items-center gap-2 text-start text-[13px] font-medium', folds ? 'min-h-10' : 'min-h-8')}>
              {g.member && <Avatar person={byId.get(g.member)} size={22} />}
              <span className="bidi truncate">{g.member ? byId.get(g.member)?.full_name ?? '—' : t('task.stepsShared')}</span>
              {g.member === me.id && <span className="rounded-full bg-fg px-1.5 py-px text-[10px] font-semibold text-bg">{t('task.yourSteps')}</span>}
              <span className="flex-1" />
              {folds && g.items.length === 0 && <span className="text-xs font-normal text-subtle">{t('task.noSteps')}</span>}
              {row.onTick && g.items.length > 0 && (
                <>
                  {folds && <span className="h-1.5 w-16 overflow-hidden rounded-full bg-chip sm:w-24"><span className="block h-full rounded-full bg-fg transition-all" style={{ width: `${(done / g.items.length) * 100}%` }} /></span>}
                  <span dir="ltr" className="font-num text-xs text-muted">{done}/{g.items.length}</span>
                </>
              )}
              {folds && <ChevronDown className={cn('size-4 shrink-0 text-muted transition-transform', show && 'rotate-180')} />}
            </Head>
          )}
          {show && g.items.length > 0 && (
            <ul className={cn('flex flex-col', !named && 'border-t border-border/70')}>
              {g.items.map((s) => <StepRow key={s.id} step={s} {...row} />)}
            </ul>
          )}
          {show && canAdd(g.member) && <AddStep onAdd={(text) => row.onAdd(g.member, text)} />}
        </div>
        )
      })}
    </div>
  )
}

function AddStep({ onAdd }: { onAdd: (text: string) => void }) {
  const { t } = useT()
  const [text, setText] = useState('')
  const add = () => { if (text.trim()) onAdd(text.trim()); setText('') }
  return (
    <div className="flex items-center gap-2.5 rounded-md px-1 focus-within:bg-raised hover:bg-raised">
      <Plus className="size-4 shrink-0 text-muted" />
      {/* Saved on leaving the box too, so a typed step is never lost. */}
      <input value={text} maxLength={500} dir="auto" onChange={(e) => setText(e.target.value)} onBlur={add}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); add() } }}
        placeholder={t('task.addItem')} aria-label={t('task.addItem')} className="bidi h-10 min-w-0 flex-1 bg-transparent text-sm outline-none" />
    </div>
  )
}

const iconBtn = 'press grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-chip hover:text-fg [&_svg]:size-4'

function StepRow({ step, canEdit, canWork, onTick, onText, onPlaces, onRemove }: { step: Step } & Omit<StepListsProps, 'items' | 'doers' | 'canAdd' | 'onAdd' | 'collapsed'>) {
  const { t } = useT()
  const [text, setText] = useState(step.text)
  useEffect(() => setText(step.text), [step.text])
  const [open, setOpen] = useState(false)
  const edit = canEdit(step), work = canWork(step)
  const places = stepPlaces(step)
  const commit = () => {
    const v = text.trim()
    if (!v) setText(step.text)
    else if (v !== step.text) onText(step, v)
  }

  return (
    // Finished = green, never crossed out or faded: what was done must stay easy to read.
    <li className={cn('border-b border-border/70 py-1 last:border-0', step.done && 'bg-[#15803D]/[.07]')}>
      <div className="flex items-start gap-2">
        {onTick && (
          <button type="button" role="checkbox" aria-checked={!!step.done} aria-label={step.text} disabled={!work} onClick={() => onTick(step, !step.done)}
            className={cn('press grid size-8 shrink-0 place-items-center', !step.done && 'disabled:opacity-50')}>
            <span className={cn('grid size-5 place-items-center rounded-[5px] border-[1.5px]', step.done ? 'border-[#15803D] bg-[#15803D] text-white' : 'border-subtle bg-surface')}>
              {step.done && <Check className="size-3.5" strokeWidth={3} />}
            </span>
          </button>
        )}
        {edit ? (
          <textarea value={text} rows={1} maxLength={500} dir="auto" aria-label={t('task.addItem')}
            onChange={(e) => setText(e.target.value)} onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.currentTarget.blur() } }}
            className="bidi min-w-0 flex-1 resize-none rounded bg-transparent px-1 py-1 text-sm leading-6 outline-none focus:bg-surface [field-sizing:content]" />
        ) : (
          <span dir="auto" className="bidi min-w-0 flex-1 px-1 py-1 text-sm leading-6">{step.text}</span>
        )}
        {step.done && <span className="shrink-0 px-1 text-xs font-semibold leading-8 text-[#15803D]">{t('task.stepDone')}</span>}
        {work && (
          <button type="button" title={t('task.stepPlace')} aria-label={t('task.stepPlace')} aria-expanded={open} onClick={() => setOpen(!open)}
            className={cn('press mt-0.5 inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-info px-2 text-[11.5px] font-semibold [&_svg]:size-3.5',
              places.length || open ? 'bg-info text-white' : 'bg-info-soft text-info hover:bg-info hover:text-white')}>
            {places.length ? <FolderCheck /> : <FolderPlus />}<span dir="ltr">pCloud{places.length > 1 ? ` (${places.length})` : ''}</span>
          </button>
        )}
        {edit && (
          <button type="button" title={t('common.remove')} aria-label={t('common.remove')} onClick={() => onRemove(step)} className={cn(iconBtn, 'hover:text-accent-ink')}><X /></button>
        )}
      </div>
      <div className={cn(onTick ? 'ps-11' : 'ps-1')}>
        {places.map((p) => (
          <PlaceLine key={p.path} place={p} onRemove={open && work ? () => onPlaces(step, places.filter((x) => x !== p)) : undefined} />
        ))}
        {open && work && <PlaceEditor onAdd={(more) => onPlaces(step, addPlaces(places, more))} onClose={() => setOpen(false)} />}
      </div>
    </li>
  )
}

/** A saved place: the path, copy, look at it in pCloud, and take it off while editing. */
function PlaceLine({ place, onRemove }: { place: StepPlace; onRemove?: () => void }) {
  const { t } = useT()
  const show = useShowInPcloud()
  const id = place.pcloud_id ? Number(place.pcloud_id) : null
  return (
    <div className="mb-1 flex items-center gap-1 rounded-md bg-info-soft pe-1 ps-2.5">
      <code dir="ltr" title={place.path!} className="min-w-0 flex-1 break-all py-1.5 text-start font-mono text-[11.5px] leading-4 text-info">{place.path}</code>
      <button type="button" title={t('folder.copy')} aria-label={t('folder.copy')} onClick={() => copyText(place.path!, t('folder.pathCopied'))} className={iconBtn}><Copy className="!size-3.5" /></button>
      {id !== null && <ShowInPcloudButton onClick={() => show.open(place.pcloud_is_folder ? 'folder' : 'file', id)} busy={show.busy === id} />}
      {onRemove && <button type="button" title={t('task.stepPlaceClear')} aria-label={t('task.stepPlaceClear')} onClick={onRemove} className={cn(iconBtn, 'hover:text-accent-ink')}><X className="!size-3.5" /></button>}
      {show.picker}
    </div>
  )
}

/** Choose files or a folder in pCloud (as many as needed), or type / paste a path. */
function PlaceEditor({ onAdd, onClose }: { onAdd: (p: StepPlace[]) => void; onClose: () => void }) {
  const { t } = useT()
  const [value, setValue] = useState('')
  const [picking, setPicking] = useState(false)
  const commit = () => {
    const v = value.trim()
    if (v) onAdd([{ path: v, pcloud_id: null, pcloud_is_folder: false }])
    setValue('')
  }
  return (
    <div className="mb-1.5 flex flex-wrap items-center gap-2">
      <Input autoFocus dir={value ? 'ltr' : undefined} spellCheck={false} value={value} placeholder={t('task.stepPlaceAdd')} aria-label={t('task.stepPlace')}
        onChange={(e) => setValue(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); commit(); onClose() } }}
        className={cn('h-9 min-w-[180px] flex-1 text-[12.5px]', value && 'font-mono')} />
      <Button type="button" onClick={() => setPicking(true)} className="h-9 shrink-0 gap-1.5 border-info bg-info text-white hover:border-info hover:bg-info/90"><FolderSearch className="size-4" />{t('folder.choose')}</Button>
      <FolderPicker open={picking} onOpenChange={setPicking} allowFiles onPick={({ folder, files }) => {
        // Ticked files are what they came for; otherwise the open folder.
        if (files.length) onAdd(files.map((f) => ({ path: f.path, pcloud_id: f.file_id, pcloud_is_folder: false })))
        else if (folder) onAdd([{ path: folder.path, pcloud_id: folder.id, pcloud_is_folder: true }])
        onClose()
      }} />
    </div>
  )
}

/** The checklist in a task's work window. */
export function Checklist({ task, manage, canWork }: { task: Task; manage: boolean; canWork: boolean }) {
  const { t } = useT()
  const me = useMe()
  const { data: items = [] } = useChecklist(task.id)
  const { add, update, remove } = useChecklistMutations(task.id)
  const doers = assigneeIds(task)
  const mine = doers.includes(me.id)
  const open = canWork && task.status !== 'done'
  const canAdd = (member: string | null) => open && (manage || (mine && (member === me.id || member === null)))
  if (!items.length && !(open && (manage || mine))) return null
  const done = items.filter((i) => i.done).length

  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-3 text-[13px] font-semibold text-muted">
        {t('task.checklist')}
        {items.length > 0 && (
          <>
            <span dir="ltr" className="font-num text-xs text-muted">{done}/{items.length}</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-chip"><span className="block h-full rounded-full bg-fg transition-all" style={{ width: `${(done / items.length) * 100}%` }} /></span>
          </>
        )}
      </h3>
      <StepLists items={items} doers={doers} canAdd={canAdd} collapsed={manage}
        canEdit={(s) => open && (manage || (mine && s.created_by === me.id))}
        canWork={(s) => open && (manage || (mine && (!s.member_id || s.member_id === me.id || !doers.includes(s.member_id))))}
        onAdd={(member, text) => add.mutate({ text, member_id: member, required: true, needs_proof: false, position: Math.max(-1, ...items.map((i) => i.position)) + 1 })}
        onTick={(s, value) => update.mutate({ id: s.id, done: value })}
        onText={(s, text) => update.mutate({ id: s.id, text })}
        onPlaces={(s, places) => update.mutate({ id: s.id, ...placesPatch(s, places) })}
        onRemove={(s) => remove.mutate(s.id)} />
    </section>
  )
}
