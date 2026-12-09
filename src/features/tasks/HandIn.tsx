/**
 * Hand-in through pCloud.
 *   HandInDialog    the doer, when sending for review: where the finished work is in pCloud (a folder and / or
 *                   files, picked in the app) and a note for the reviewer
 *   HandInSummary   the reviewer (and everyone after): the note, and each place with Copy path / Open / Download
 */
import { Check, Copy, ExternalLink, Folder, FolderSearch, Loader2, MessageSquareQuote, Send, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { useT } from '@/i18n'
import { webUrl } from '@/lib/pcloud'
import type { Task } from '@/lib/types'
import { FolderPicker, PcloudFileList, type FolderValue } from './FolderField'
import type { PickedFile } from './pcloudFilesApi'
import { copyText } from './TaskWhere'
import { useDeliverables, useHandIn, type HandInItem } from './workApi'

const lastName = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path

export function HandInDialog({ task, open, onOpenChange }: { task: Task; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useT()
  const handIn = useHandIn(task.id)
  const { data: handed = [] } = useDeliverables(task.id)
  const [picking, setPicking] = useState(false)
  const [folder, setFolder] = useState<FolderValue | null>(null)
  const [files, setFiles] = useState<PickedFile[]>([])
  const [note, setNote] = useState('')
  useEffect(() => { if (open) { setFolder(null); setFiles([]); setNote('') } }, [open])

  const needsFile = (task.required_deliverables ?? []).includes('file')
  const hasFile = handed.some((d) => d.kind === 'file') || !!folder || files.length > 0
  const review = task.approval_required

  const send = () => {
    const items: HandInItem[] = [
      ...(folder ? [{ id: folder.id ?? 0, folder: true, path: folder.path, name: lastName(folder.path) }] : []),
      ...files.map((f) => ({ id: f.file_id, folder: false, path: f.path, name: f.name, ext: f.ext, size: f.size })),
    ]
    handIn.mutate({ note, items }, { onSuccess: () => onOpenChange(false) })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t(review ? 'handin.title' : 'handin.titleDone')} className="max-w-xl"
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={send} disabled={handIn.isPending || (needsFile && !hasFile)}>
          {handIn.isPending ? <Loader2 className="animate-spin" /> : review ? <Send className="rtl:-scale-x-100" /> : <Check />}
          {t(review ? 'task.sendToReview' : 'task.markDone')}
        </Button>
      </>}>
      <div className="flex flex-col gap-4">
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{t('handin.where')}</h3>
            <Button size="sm" onClick={() => setPicking(true)}><FolderSearch className="size-4" />{t('handin.choose')}</Button>
          </div>
          <p className="text-xs leading-5 text-muted">{t(needsFile ? 'handin.whereHintNeeded' : 'handin.whereHint')}</p>
          {folder && (
            <div className="flex items-center gap-2.5 rounded-lg bg-surface px-3 py-2 shadow-[0_0_0_1px_hsl(var(--line))]">
              <Folder className="size-4 shrink-0 text-fg" />
              <div className="min-w-0 flex-1">
                <div dir="ltr" className="truncate text-start text-sm font-medium">{lastName(folder.path)}</div>
                <div dir="ltr" className="truncate text-start font-mono text-[11px] text-subtle">{folder.path}</div>
              </div>
              <button type="button" aria-label={t('folder.remove')} onClick={() => setFolder(null)}
                className="press grid size-8 place-items-center rounded-md text-muted hover:bg-raised hover:text-fg"><X className="size-3.5" /></button>
            </div>
          )}
          <PcloudFileList files={files} onRemove={(f) => setFiles((old) => old.filter((o) => o.file_id !== f.file_id))} />
          {needsFile && !hasFile && <p className="text-xs text-accent-ink">{t('handin.needFile')}</p>}
        </section>
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t('handin.note')}</h3>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} dir="auto" placeholder={t('handin.notePlaceholder')}
            className="bidi min-h-[88px] w-full rounded-md border border-line bg-surface px-3 py-2 text-sm" />
        </section>
      </div>
      <FolderPicker open={picking} onOpenChange={setPicking} allowFiles
        onPick={({ folder: f, files: picked }) => {
          if (f) setFolder(f)
          if (picked.length) setFiles((old) => [...old, ...picked.filter((p) => !old.some((o) => o.file_id === p.file_id))])
        }} />
    </Dialog>
  )
}

/** What was handed in: the note and the pCloud places. Nothing when there is neither. */
export function HandInSummary({ task, className }: { task: Task; className?: string }) {
  const { t } = useT()
  const { data: handed = [] } = useDeliverables(task.id)
  const places = handed.filter((d) => d.pcloud_id != null && d.path)
  const folders = places.filter((d) => d.pcloud_is_folder)
  const files: (PickedFile & { id: string })[] = places.filter((d) => !d.pcloud_is_folder)
    .map((d) => ({ id: d.id, file_id: Number(d.pcloud_id), name: d.name ?? lastName(d.path!), path: d.path!, ext: d.ext ?? '', size: Number(d.size ?? 0) }))
  if (!task.handin_note && !places.length) return null
  return (
    <div className={className}>
      <div className="mb-1.5 text-[11px] font-medium text-muted">{t('handin.handedIn')}</div>
      {task.handin_note && (
        <p className="mb-2 flex gap-2 rounded-lg bg-surface px-3 py-2 text-sm leading-6 shadow-[0_0_0_1px_hsl(var(--line))]">
          <MessageSquareQuote className="mt-1 size-4 shrink-0 text-muted" /><span className="bidi whitespace-pre-wrap">{task.handin_note}</span>
        </p>
      )}
      {folders.map((d) => (
        <div key={d.id} className="mb-2 flex items-center gap-2.5 rounded-lg bg-surface px-3 py-2 shadow-[0_0_0_1px_hsl(var(--line))]">
          <Folder className="size-4 shrink-0 text-fg" />
          <div className="min-w-0 flex-1">
            <div dir="ltr" className="truncate text-start text-sm font-medium">{d.name ?? lastName(d.path!)}</div>
            <div dir="ltr" className="truncate text-start font-mono text-[11px] text-subtle">{d.path}</div>
          </div>
          <button type="button" title={t('folder.copy')} aria-label={t('folder.copy')} onClick={() => copyText(d.path!, t('folder.pathCopied'))}
            className="press grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-raised hover:text-fg"><Copy className="size-3.5" /></button>
          {!!d.pcloud_id && (
            <a href={webUrl(Number(d.pcloud_id))} target="_blank" rel="noreferrer" title={t('folder.open')} aria-label={t('folder.open')}
              className="press grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-raised hover:text-fg"><ExternalLink className="size-3.5" /></a>
          )}
        </div>
      ))}
      <PcloudFileList files={files} />
    </div>
  )
}
