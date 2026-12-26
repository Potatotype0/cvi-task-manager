/**
 * Hand-in through pCloud.
 *   HandInSummary   the reviewer (and everyone after): the note, uploaded files, links, written answers,
 *                   and each pCloud place with Copy path / Open / Download
 * Sending for review has no window: the button in the task sends what is in the التسليم box.
 */
import { Copy, ExternalLink, FileText, Folder, Image, Link2, MessageSquareQuote, PenLine, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { openImages } from '@/components/ImageViewer'
import { useMe } from '@/features/auth/AuthProvider'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import type { Task } from '@/lib/types'
import { PcloudFileList, ShowInPcloudButton, useShowInPcloud } from './FolderField'
import type { PickedFile } from './pcloudFilesApi'
import { copyText } from './TaskWhere'
import { useSignedUrls } from './api'
import { useDeliverables, useRemoveDeliverable } from './workApi'

const lastName = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path

const isPicture = (name: string) => /\.(jpe?g|png|webp|gif|bmp)$/i.test(name)
const row = 'mb-2 flex w-full items-center gap-2.5 rounded-lg bg-surface px-3 py-2.5 text-start text-sm shadow-[0_0_0_1px_hsl(var(--line))]'

/** What was handed in: the note, the files, links and answers. Nothing when there is none. */
export function HandInSummary({ task, className, action }: { task: Task; className?: string; /** A button beside the title. */ action?: ReactNode }) {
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
  const uploads = handed.flatMap((d) => (d.attachments ? [{ id: d.id, ...d.attachments }] : []))
  const { data: urls = {} } = useSignedUrls(uploads.map((u) => u.path))
  const links = handed.filter((d) => d.link && /^https?:\/\//i.test(d.link))
  const answers = handed.filter((d) => d.kind === 'answer' && d.answer)
  const pictures = uploads.filter((u) => isPicture(u.name) && urls[u.path])
  if (!task.handin_note && !handed.length) return null
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-center gap-3">
        <span className="flex-1 text-[11px] font-medium text-muted">{t('handin.handedIn')}</span>
        {action}
      </div>
      {task.handin_note && (
        <p className="mb-2 flex gap-2 rounded-lg bg-surface px-3 py-2 text-sm leading-6 shadow-[0_0_0_1px_hsl(var(--line))]">
          <MessageSquareQuote className="mt-1 size-4 shrink-0 text-muted" /><span className="bidi whitespace-pre-wrap">{task.handin_note}</span>
        </p>
      )}
      {answers.map((d) => (
        <p key={d.id} className={cn(row, 'items-start leading-6')}><PenLine className="mt-1 size-4 shrink-0 text-muted" /><span className="bidi min-w-0 whitespace-pre-wrap">{d.answer}</span></p>
      ))}
      {uploads.map((u) => (
        <a key={u.id} href={urls[u.path]} target="_blank" rel="noreferrer" className={cn(row, 'hover:bg-raised')}
          onClick={(e) => {
            if (!pictures.some((x) => x.id === u.id)) return
            e.preventDefault()
            openImages(pictures.map((x) => ({ url: urls[x.path], name: x.name })), pictures.findIndex((x) => x.id === u.id))
          }}>
          {isPicture(u.name) ? <Image className="size-4 shrink-0 text-muted" /> : <FileText className="size-4 shrink-0 text-muted" />}
          <span className="bidi min-w-0 flex-1 truncate font-medium">{u.name}</span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-info"><ExternalLink className="size-3.5" />{t('handin.open')}</span>
        </a>
      ))}
      {links.map((d) => (
        <a key={d.id} href={d.link!} target="_blank" rel="noreferrer" className={cn(row, 'hover:bg-raised')}>
          <Link2 className="size-4 shrink-0 text-muted" /><span dir="ltr" className="min-w-0 flex-1 truncate text-start">{d.link}</span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-info"><ExternalLink className="size-3.5" />{t('handin.open')}</span>
        </a>
      ))}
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
