/** Project life-cycle on the project page: rounds, close / reopen, pause / resume, "since you left", stall. */
import { Archive, History, MoreHorizontal, PauseCircle, PlayCircle, RotateCcw } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { Dialog } from '@/components/ui/dialog'
import { undoable } from '@/components/UndoToast'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/dates'
import type { Project, Round, Task } from '@/lib/types'
import { useCloseProject, usePauseProject, useProjectHistory, useReopenProject, useResumeProject, useStalled, useUndoClose } from './lifecycleApi'
import { buildSinceYouLeft } from './sinceYouLeft'

/** R1 / R2 / R3 tabs; older rounds are read-only history. */
export function RoundTabs({ rounds, value, onChange }: { rounds: Round[]; value: string | null; onChange: (id: string) => void }) {
  const { t } = useT()
  if (rounds.length < 2) return null
  return (
    <div className="flex rounded-full border border-line bg-surface p-1">
      {rounds.map((r) => (
        <button key={r.id} onClick={() => onChange(r.id)}
          className={cn('press h-9 rounded-full px-4 font-num text-sm text-muted', value === r.id && 'bg-fg text-bg')}>
          {t('projects.round', { n: r.number })}
        </button>
      ))}
    </div>
  )
}

/** Buttons for the project's state: Close, Pause, Resume, Reopen. */
/**
 * Resume / reopen stay as buttons (they are the next step); pause and close live in the
 * "⋯" menu with the other rare actions, so a live project is not paused by a stray click.
 */
export function LifecycleActions({ project, rounds, tasks, menuItems }: { project: Project; rounds: Round[]; tasks: Task[]; menuItems?: ReactNode }) {
  const { t } = useT()
  const close = useCloseProject()
  const undoClose = useUndoClose()
  const reopen = useReopenProject()
  const pause = usePauseProject()
  const resume = useResumeProject()
  const [dialog, setDialog] = useState<'close' | 'pause' | null>(null)
  const [note, setNote] = useState('')
  const current = rounds[rounds.length - 1]
  const openInRound = tasks.filter((x) => x.round_id === current?.id && x.status !== 'done' && !x.parent_id)
  const closed = project.status === 'completed'
  const paused = project.status === 'on_hold'

  const submit = () => {
    const n = note.trim()
    if (!n) return
    const done = () => { setDialog(null); setNote('') }
    if (dialog === 'close') {
      void undoable(t('projects.closedUndo'), () => close.mutateAsync({ id: project.id, note: n }).then(done), () => undoClose.mutateAsync(project.id).then(() => {}))
    } else {
      void undoable(t('projects.pausedUndo'), () => pause.mutateAsync({ id: project.id, note: n }).then(done), () => resume.mutateAsync(project.id).then(() => {}))
    }
  }

  return (
    <>
      {closed && <Button size="sm" onClick={() => reopen.mutate(project.id)}><RotateCcw /> {t('projects.reopen', { n: (current?.number ?? 1) + 1 })}</Button>}
      {paused && <Button size="sm" variant="primary" onClick={() => resume.mutate(project.id)}><PlayCircle /> {t('projects.resume')}</Button>}
      <Menu trigger={<Button size="sm" variant="ghost" aria-label={t('projects.projectMenu')} title={t('projects.projectMenu')}><MoreHorizontal /></Button>}>
        {menuItems}
        {!closed && <MenuSeparator />}
        {!closed && !paused && <MenuItem onSelect={() => setDialog('pause')}><PauseCircle /> {t('projects.pause')}</MenuItem>}
        {!closed && <MenuItem danger onSelect={() => setDialog('close')}><Archive /> {t('projects.close')}</MenuItem>}
      </Menu>

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)} title={dialog === 'close' ? t('projects.close') : t('projects.pause')}
        footer={<>
          <Button variant="ghost" onClick={() => setDialog(null)}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!note.trim() || close.isPending || pause.isPending} onClick={submit}>
            {dialog === 'close' ? t('projects.close') : t('projects.pause')}
          </Button>
        </>}>
        <div className="space-y-3">
          <textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} dir="auto"
            placeholder={dialog === 'close' ? t('projects.closeNote') : t('projects.pauseNote')}
            className="bidi min-h-[96px] w-full rounded-md border border-line bg-surface px-3 py-2 text-sm" />
          {dialog === 'close' && openInRound.length > 0 && (
            <div className="rounded-lg bg-accent-soft px-3 py-2 text-[13px] text-accent-ink">
              {t('projects.closeOpenTasks', { n: openInRound.length, r: current?.number ?? 1 })}
              <ul className="mt-1 list-disc ps-5">{openInRound.slice(0, 6).map((x) => <li key={x.id} className="bidi">{x.title}</li>)}</ul>
            </div>
          )}
        </div>
      </Dialog>
    </>
  )
}

/** Shown on top of a paused or just-resumed project. */
export function SinceYouLeftCard({ project, tasks, onOpenTask }: { project: Project; tasks: Task[]; onOpenTask: (id: string) => void }) {
  const { t, locale } = useT()
  const { byId } = usePeople()
  const { data } = useProjectHistory(project.id)
  const recentlyResumed = !!project.resumed_at && Date.now() - new Date(project.resumed_at).getTime() < 7 * 864e5
  if (!(project.status === 'on_hold' || recentlyResumed) || !data) return null
  const s = buildSinceYouLeft({ project, tasks, activity: data.activity, files: data.files })
  return (
    <section className="mx-3 mb-3 rounded-xl bg-sand p-4 sm:mx-6">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold"><History className="size-4" /> {t('projects.sinceYouLeft')}</h2>
      {s.pauseNote && (
        <p className="bidi mb-3 rounded-lg bg-surface px-3 py-2 text-sm"><b className="font-semibold">{t('projects.stoppedNote')}:</b> {s.pauseNote}
          {project.paused_at && <span className="block text-xs text-muted">{formatDateTime(project.paused_at, locale)}</span>}
        </p>
      )}
      <div className="grid gap-3 text-[13px] sm:grid-cols-3">
        <List title={t('projects.doneBefore')} items={s.doneBefore.slice(0, 6).map((x) => ({ id: x.id, label: x.title }))} onOpen={onOpenTask} />
        <List title={t('projects.stillOpen')} items={s.open.slice(0, 6).map((x) => ({ id: x.id, label: x.title }))} onOpen={onOpenTask} />
        <div>
          <h3 className="mb-1 font-semibold">{t('projects.latestFiles')}</h3>
          <ul className="space-y-0.5 text-muted">{s.latestFiles.map((f) => <li key={f.id} className="bidi truncate">{f.name}</li>)}</ul>
        </div>
      </div>
      {s.lastActor && <p className="mt-3 text-xs text-muted">{t('projects.lastTouched', { name: byId.get(s.lastActor)?.full_name ?? '—' })}</p>}
    </section>
  )
}

function List({ title, items, onOpen }: { title: string; items: { id: string; label: string }[]; onOpen: (id: string) => void }) {
  return (
    <div>
      <h3 className="mb-1 font-semibold">{title} <span className="font-num text-muted">{items.length}</span></h3>
      <ul className="space-y-0.5">
        {items.map((i) => <li key={i.id}><button onClick={() => onOpen(i.id)} className="bidi truncate text-start hover:underline">{i.label}</button></li>)}
      </ul>
    </div>
  )
}

/** "No activity for 14 days — pause it?" for the people who run the project. */
export function StallBanner({ project, canRun }: { project: Project; canRun: boolean }) {
  const { t } = useT()
  const { data: stalled = [] } = useStalled()
  const pause = usePauseProject()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  if (!canRun || !stalled.includes(project.id)) return null
  return (
    <div className="mx-3 mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-accent-soft px-4 py-3 text-[13px] text-accent-ink sm:mx-6">
      <PauseCircle className="size-4" /><span className="flex-1">{t('projects.stalled')}</span>
      {open ? (
        <>
          <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} dir="auto" placeholder={t('projects.pauseNote')}
            className="bidi h-9 min-w-[200px] flex-1 rounded-md border border-line bg-surface px-3 text-sm text-fg" />
          <Button size="sm" variant="primary" disabled={!note.trim()} onClick={() => pause.mutate({ id: project.id, note: note.trim() })}>{t('projects.pause')}</Button>
        </>
      ) : <Button size="sm" onClick={() => setOpen(true)}>{t('projects.pause')}</Button>}
    </div>
  )
}
