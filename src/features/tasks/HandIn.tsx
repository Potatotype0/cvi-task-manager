/**
 * Hand-in through pCloud.
 *   HandInSummary   the reviewer (and everyone after): the note, and each place with Copy path / Open / Download
 * Sending for review has no window: the button in the task sends what is in the التسليم box.
 */
import { Copy, Folder, MessageSquareQuote, X } from 'lucide-react'
import { useMe } from '@/features/auth/AuthProvider'
import { useT } from '@/i18n'
import type { Task } from '@/lib/types'
import { PcloudFileList, ShowInPcloudButton, useShowInPcloud } from './FolderField'
import type { PickedFile } from './pcloudFilesApi'
import { copyText } from './TaskWhere'
import { useDeliverables, useRemoveDeliverable } from './workApi'

const lastName = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path

/** What was handed in: the note and the pCloud places. Nothing when there is neither. */
export function HandInSummary({ task, className }: { task: Task; className?: string }) {
  const { t } = useT()
  const { data: handed = [] } = useDeliverables(task.id)
  const show = useShowInPcloud()
  const me = useMe()
  const remove = useRemoveDeliverable(task.id)
  // Whoever picked a place can take it off again until the task is done (a wrong pick must not be stuck).
  const mine = (createdBy: string | null) => createdBy === me.id && task.status !== 'done'
  const places = handed.filter((d) => d.pcloud_id != null && d.path)
  const folders = places.filter((d) => d.pcloud_is_folder)
  const files: (PickedFile & { id: string; mine: boolean })[] = places.filter((d) => !d.pcloud_is_folder)
    .map((d) => ({ id: d.id, mine: mine(d.created_by), file_id: Number(d.pcloud_id), name: d.name ?? lastName(d.path!), path: d.path!, ext: d.ext ?? '', size: Number(d.size ?? 0) }))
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
          {!!d.pcloud_id && <ShowInPcloudButton onClick={() => show.open('folder', Number(d.pcloud_id))} busy={show.busy === Number(d.pcloud_id)} />}
          {mine(d.created_by) && (
            <button type="button" title={t('common.remove')} aria-label={t('common.remove')} onClick={() => remove.mutate(d.id)}
              className="press grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-raised hover:text-fg"><X className="size-3.5" /></button>
          )}
        </div>
      ))}
      <PcloudFileList files={files.filter((f) => !f.mine)} />
      <PcloudFileList files={files.filter((f) => f.mine)} onRemove={(f) => remove.mutate((f as { id: string }).id)} className="mt-2" />
      {show.picker}
    </div>
  )
}
