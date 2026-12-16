/**
 * The drawing tool's places in a task:
 *   ReviewPictures    in "send back for edits": pick a picture (task file, pCloud, or the phone's camera),
 *                     mark it up, and it goes back with the note
 *   ReturnedPictures  what the doer sees under the note: the marked pictures, tap to open
 */
import { Camera, FileImage, ImagePlus, PenLine, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { isPicture, pcloudImage } from '@/lib/pcloud'
import type { Attachment } from '@/lib/types'
import { useAttachments, useSignedUrls } from '@/features/tasks/api'
import { useTaskPcloudFiles } from '@/features/tasks/pcloudFilesApi'
import { useDeliverables } from '@/features/tasks/workApi'
import { openImages } from '@/components/ImageViewer'
import { MarkupEditor, type MarkupSource } from './MarkupEditor'

export const isImageFile = (a: Pick<Attachment, 'mime' | 'name'>) =>
  (a.mime ?? '').startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(a.name)

/** A small "draw on it" button for a picture. */
export function MarkButton({ onClick, className, label }: { onClick: () => void; className?: string; label?: boolean }) {
  const { t } = useT()
  return (
    <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick() }} title={t('markup.drawOn')} aria-label={t('markup.drawOn')}
      className={cn('press inline-flex items-center gap-1 rounded-md text-xs font-medium', label ? 'h-8 bg-fg px-2.5 text-bg' : 'grid size-8 place-items-center text-muted hover:bg-raised hover:text-fg', className)}>
      <PenLine className="size-3.5" />{label && t('markup.drawOn')}
    </button>
  )
}

/** Object URLs for files picked in this session, freed when they go. */
function usePreviews(files: File[]) {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls])
  return urls
}

export function ReviewPictures({ taskId, files, onChange }: { taskId: string; files: File[]; onChange: (f: File[]) => void }) {
  const { t } = useT()
  const [choosing, setChoosing] = useState(false)
  const [source, setSource] = useState<MarkupSource | null>(null)
  const device = useRef<HTMLInputElement>(null)
  const { data: attachments = [] } = useAttachments(taskId)
  const { data: cloud = [] } = useTaskPcloudFiles(taskId)
  const pictures = attachments.filter(isImageFile)
  const { data: handed = [] } = useDeliverables(taskId)
  // pCloud pictures given with the task, plus any the doer handed in.
  const cloudPictures = [
    ...cloud.filter((f) => isPicture(f.ext)),
    ...handed.filter((d) => d.pcloud_id != null && !d.pcloud_is_folder && isPicture(d.ext ?? ''))
      .map((d) => ({ file_id: Number(d.pcloud_id), name: d.name ?? '', path: d.path ?? '', ext: d.ext ?? '' })),
  ].filter((f, i, all) => all.findIndex((o) => o.file_id === f.file_id) === i)
  const urls = useSignedUrls(pictures.map((p) => p.path))
  const previews = usePreviews(files)

  const tile = 'press flex h-20 w-24 shrink-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border border-border bg-surface text-[11px] text-muted hover:border-fg hover:text-fg'
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {files.map((f, i) => (
          <span key={`${f.name}-${i}`} className="relative h-16 w-20 overflow-hidden rounded-md border border-border bg-surface">
            <img src={previews[i]} alt={f.name} className="size-full object-cover" />
            <button type="button" aria-label={t('markup.remove')} onClick={() => onChange(files.filter((_, j) => j !== i))}
              className="absolute end-0.5 top-0.5 grid size-5 place-items-center rounded bg-black/65 text-white"><X className="size-3" /></button>
          </span>
        ))}
        <button type="button" onClick={() => setChoosing((v) => !v)}
          className={cn('press inline-flex h-9 items-center gap-1.5 rounded-md border border-dashed px-3 text-sm', choosing ? 'border-fg text-fg' : 'border-line text-muted hover:text-fg')}>
          <ImagePlus className="size-4" />{t('markup.addPicture')}
        </button>
      </div>
      {choosing && (
        <div className="scrollbar-thin flex gap-2 overflow-x-auto rounded-lg bg-surface/70 p-2">
          <button type="button" className={tile} onClick={() => device.current?.click()}>
            <Camera className="size-5" />{t('markup.fromDevice')}
          </button>
          {pictures.map((p) => (
            <button key={p.id} type="button" className={cn(tile, 'p-0')} title={p.name}
              onClick={() => urls.data?.[p.path] && setSource({ image: urls.data[p.path], name: p.name })}>
              {urls.data?.[p.path] ? <img src={urls.data[p.path]} alt={p.name} className="size-full object-cover" /> : <FileImage className="size-5" />}
            </button>
          ))}
          {cloudPictures.map((f) => (
            <button key={f.file_id} type="button" className={tile} title={f.path}
              onClick={() => setSource({ image: () => pcloudImage(f.file_id), name: f.name })}>
              <FileImage className="size-5" /><span dir="ltr" className="w-full truncate px-1 text-center">{f.name}</span>
            </button>
          ))}
        </div>
      )}
      <input ref={device} type="file" accept="image/*" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) setSource({ image: f, name: f.name }); e.target.value = '' }} />
      <MarkupEditor source={source} onClose={() => setSource(null)} onSave={(f) => { onChange([...files, f]); setChoosing(false) }} />
    </div>
  )
}

export function ReturnedPictures({ taskId, reviewId }: { taskId: string; reviewId: string }) {
  const { data: attachments = [] } = useAttachments(taskId)
  const mine = attachments.filter((a) => a.review_id === reviewId)
  const urls = useSignedUrls(mine.map((a) => a.path))
  if (!mine.length) return null
  return (
    <div className="flex flex-wrap gap-2">
      {mine.map((a) => (
        <a key={a.id} href={urls.data?.[a.path]} target="_blank" rel="noreferrer" title={a.name}
          onClick={(e) => { if (!urls.data) return; e.preventDefault(); openImages(mine.filter((x) => urls.data![x.path]).map((x) => ({ url: urls.data![x.path], name: x.name })), mine.filter((x) => urls.data![x.path]).findIndex((x) => x.id === a.id)) }}
          className="block h-24 w-32 overflow-hidden rounded-md border border-accent/25 bg-surface">
          {urls.data?.[a.path] && <img src={urls.data[a.path]} alt={a.name} className="size-full object-cover" />}
        </a>
      ))}
    </div>
  )
}
