/**
 * Exporting a finished task for the client (0052).
 *   ExportDialog   the file list, all ticked, before anything is copied
 *   ExportStatus   above the hand-in: copying, the link (copy / WhatsApp / open / stop), or what went wrong
 *   ProjectExports the project page's button and list
 */
import { AlertCircle, Copy, ExternalLink, FileText, Folder, Link2Off, Loader2, MessageCircle, RotateCcw, Share2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { useProject, useSaveProject } from '@/features/projects/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/dates'
import { sweepExports, toWinPath } from '@/lib/pcloud'
import type { Task } from '@/lib/types'
import { canExport, exportErrorKey, useProjectExports, useStopExport, useTaskExports, type TaskExport, type useExportTask } from './exportsApi'
import { FolderField, type FolderValue } from './FolderField'
import { copyText } from './TaskWhere'
import { whatsappLink } from './whatsapp'
import { useDeliverables } from './workApi'

const lastName = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path

/** approve: the same window also approves the task first. */
export function ExportDialog({ task, open, onOpenChange, approve = false, onConfirm }: {
  task: Task; open: boolean; onOpenChange: (o: boolean) => void; approve?: boolean; onConfirm: (ids: string[]) => void
}) {
  const { t } = useT()
  const { data: handed = [] } = useDeliverables(task.id)
  const { data: project } = useProject(task.project_id ?? undefined)
  const saveProject = useSaveProject()
  const [off, setOff] = useState<Set<string>>(new Set())
  const [folder, setFolder] = useState<FolderValue>({ path: '', id: null })
  useEffect(() => { if (open) { setOff(new Set()); setFolder({ path: '', id: null }) } }, [open])

  const files = handed.filter(canExport)
  const ids = files.filter((d) => !off.has(d.id)).map((d) => d.id)
  const others = handed.length - files.length
  const needsFolder = !!project && !project.folder_path && !project.folder_id
  const home = project ? project.folder_path : 'P:\\CVI'
  const confirm = async () => {
    // The project had no folder: the one chosen here is saved on it, once.
    if (needsFolder && project) await saveProject.mutateAsync({ id: project.id, name: project.name, folder_path: folder.path, folder_id: folder.id })
    onOpenChange(false)
    onConfirm(ids)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(approve ? 'export.approveTitle' : 'export.title')}
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={() => void confirm().catch(() => {})} disabled={!ids.length || saveProject.isPending || (needsFolder && !folder.path.trim())}>
          <Share2 /> {t(approve ? 'export.approveAnd' : 'export.button')} ({ids.length})
        </Button>
      </>}>
      <p className="mb-3 text-[13px] leading-6 text-muted">{t('export.hint')}</p>
      <ul className="flex flex-col gap-1.5">
        {files.map((d) => {
          const on = !off.has(d.id)
          const name = d.attachments?.name ?? d.name ?? lastName(d.path ?? '')
          return (
            <li key={d.id}>
              <label className={cn('flex cursor-pointer items-center gap-2.5 rounded-lg border border-line px-3 py-2.5 text-sm hover:bg-raised', !on && 'opacity-55')}>
                <input type="checkbox" checked={on} className="size-4 shrink-0 accent-[hsl(var(--fg))]"
                  onChange={() => setOff((s) => { const n = new Set(s); if (n.has(d.id)) n.delete(d.id); else n.add(d.id); return n })} />
                {d.pcloud_is_folder ? <Folder className="size-4 shrink-0" /> : <FileText className="size-4 shrink-0 text-muted" />}
                <span dir="ltr" className="bidi min-w-0 flex-1 truncate text-start font-medium" title={d.path ?? name}>{name}</span>
                {d.pcloud_is_folder && <span className="shrink-0 rounded bg-chip px-1.5 py-0.5 text-[11px] text-muted">{t('export.wholeFolder')}</span>}
              </label>
            </li>
          )
        })}
      </ul>
      {!files.length && <p className="text-sm text-muted">{t('export.noFiles')}</p>}
      {others > 0 && files.length > 0 && <p className="mt-2 text-xs text-muted">{t('export.notCopied', { count: others })}</p>}
      {needsFolder ? (
        <div className="mt-4 rounded-lg bg-raised p-3">
          <p className="mb-2 text-[13px] font-medium">{t('export.chooseFolder')}</p>
          <FolderField value={folder} onChange={setFolder} placeholder={t('folder.placeholder')} />
        </div>
      ) : home && (
        <p className="mt-4 text-xs leading-5 text-muted">{t('export.goesTo')} <code dir="ltr" className="break-all font-mono text-[11.5px] text-fg">{home.replace(/[\\/]+$/, '')}\EXP</code></p>
      )}
    </Dialog>
  )
}

/** One export: its folder, and its link while it is open. */
export function ExportRow({ row, about }: { row: TaskExport; about: string }) {
  const { t, locale } = useT()
  const stop = useStopExport()
  const [asking, setAsking] = useState(false)
  const live = row.state === 'ready' && !!row.link && !row.stopped_at && !row.stop_wanted_at
  // Marked to be stopped but not confirmed by pCloud yet: ask the server again.
  const stopping = row.state === 'ready' && !row.stopped_at && !!row.stop_wanted_at
  useEffect(() => { if (stopping) void sweepExports() }, [stopping])
  const icon = 'press grid size-9 shrink-0 place-items-center rounded-md text-muted hover:bg-raised hover:text-fg [&_svg]:size-4'
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface px-3 py-2.5 shadow-[0_0_0_1px_hsl(var(--line))]">
      <div className="flex items-start gap-2.5">
        <Folder className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <div dir="ltr" className="bidi truncate text-start text-sm font-medium" title={row.name}>{row.name}</div>
          <div className="text-[11.5px] text-muted">{formatDateTime(row.created_at, locale)}{' · '}
            <span className={cn(live && 'font-semibold text-[#15803D]', (row.state === 'failed' || stopping) && 'text-accent-ink')}>
              {t(row.state === 'running' ? 'export.running' : row.state === 'failed' ? 'export.failed' : live ? 'export.open' : stopping ? 'export.stopping' : 'export.stopped')}
            </span>
          </div>
        </div>
        {row.folder_path && (
          <button type="button" className={icon} title={t('folder.copy')} aria-label={t('folder.copy')}
            onClick={() => copyText(toWinPath(row.folder_path!), t('folder.pathCopied'))}><Copy /></button>
        )}
      </div>
      {live && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="primary" onClick={() => copyText(row.link!, t('export.linkCopied'))}><Copy /> {t('export.copyLink')}</Button>
          <Button size="sm" asChild><a href={whatsappLink(null, `${about}\n${row.link}`)} target="_blank" rel="noreferrer"><MessageCircle /> {t('export.whatsapp')}</a></Button>
          <Button size="sm" asChild><a href={row.link!} target="_blank" rel="noreferrer"><ExternalLink /> {t('handin.open')}</a></Button>
          <span className="flex-1" />
          {asking ? <>
            <span className="text-xs">{t('export.stopAsk')}</span>
            <Button size="sm" variant="danger" disabled={stop.isPending} onClick={() => stop.mutate(row.id, { onSettled: () => setAsking(false) })}>{t('export.stopYes')}</Button>
            <Button size="sm" variant="ghost" disabled={stop.isPending} onClick={() => setAsking(false)}>{t('common.cancel')}</Button>
          </> : <Button size="sm" variant="ghost" onClick={() => setAsking(true)}><Link2Off /> {t('export.stop')}</Button>}
        </div>
      )}
    </div>
  )
}

/** Above the hand-in of a finished task: the latest export, or why it did not work. */
export function ExportStatus({ task, run, onAgain }: { task: Task; run: ReturnType<typeof useExportTask>; onAgain: () => void }) {
  const { t } = useT()
  const { data: rows = [] } = useTaskExports(task.id)
  const { data: project } = useProject(task.project_id ?? undefined)
  const about = [project?.name, task.title].filter(Boolean).join(' - ')
  if (run.isPending) {
    return <p className="flex items-center gap-2 rounded-lg bg-surface px-3 py-2.5 text-[13px] shadow-[0_0_0_1px_hsl(var(--line))]"><Loader2 className="size-4 animate-spin" /> {t('export.copying')}</p>
  }
  // The newest one, plus any older one whose link is still open.
  const shown = rows.filter((r, i) => i === 0 || (r.state === 'ready' && !r.stopped_at)).filter((r) => !(run.isError && r.state === 'failed'))
  const detail = (run.error as (Error & { detail?: string }) | null)?.detail
  return (
    <div className="flex flex-col gap-2 empty:hidden">
      {run.isError && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-accent/25 bg-accent-soft px-3 py-2.5 text-[13px] leading-6 text-accent-ink">
          <AlertCircle className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">{t(exportErrorKey(run.error))}{detail && <code dir="ltr" className="ms-2 break-all font-mono text-[11px] opacity-80">{detail}</code>}</span>
          <Button size="sm" onClick={onAgain}><RotateCcw /> {t('export.again')}</Button>
        </div>
      )}
      {shown.map((r) => <ExportRow key={r.id} row={r} about={about} />)}
    </div>
  )
}

/** Project page: every export of its tasks. Nothing until there is one. */
export function ProjectExports({ projectId, projectName }: { projectId: string; projectName: string }) {
  const { t } = useT()
  const { data: rows = [] } = useProjectExports(projectId)
  const [open, setOpen] = useState(false)
  if (!rows.length) return null
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}><Share2 /> {t('export.list')} <span className="font-num opacity-70">{rows.length}</span></Button>
      <Dialog open={open} onOpenChange={setOpen} title={t('export.list')} className="max-w-xl">
        <div className="flex flex-col gap-2">
          {rows.map((r) => <ExportRow key={r.id} row={r} about={`${projectName} - ${r.name.replace(/^\d+ - \S+ - /, '')}`} />)}
        </div>
      </Dialog>
    </>
  )
}
