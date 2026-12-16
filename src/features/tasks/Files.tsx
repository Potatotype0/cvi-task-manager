import { FileText, Loader2, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { DropOverlay, uploadable, useFileDrop } from '@/components/ui/drop'
import { useMe } from '@/features/auth/AuthProvider'
import { useT } from '@/i18n'
import { MarkupEditor, type MarkupSource } from '@/features/markup/MarkupEditor'
import { isImageFile as isImage, MarkButton } from '@/features/markup/pieces'
import { openImages } from '@/components/ImageViewer'
import { useAttachments, useDeleteAttachment, useSignedUrls, useUploadAttachments } from './api'
const size = (n: number | null) => (n == null ? '' : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1e3)} KB`)

export function Files({ taskId, canManage }: { taskId: string; canManage: boolean }) {
  const { t } = useT()
  const me = useMe()
  const { data: files = [] } = useAttachments(taskId)
  const upload = useUploadAttachments(taskId)
  const del = useDeleteAttachment(taskId)
  const urls = useSignedUrls(files.map((f) => f.path))
  const input = useRef<HTMLInputElement>(null)
  // Drawing on a picture saves a new file next to it ("… - marked.jpg"); the original stays.
  const [marking, setMarking] = useState<MarkupSource | null>(null)

  const send = (list: FileList | File[] | null) => { const ok = uploadable([...(list ?? [])]); if (ok.length) upload.mutate(ok) }
  // The whole files section takes dropped files, not only the small button.
  const { over, dropProps } = useFileDrop(send)

  return (
    <section className="relative" {...dropProps}>
      <DropOverlay show={over} label={t('drop.files')} />
      <h3 className="mb-2 text-sm font-semibold">{t('task.attachments')}</h3>
      {files.length > 0 && (
        <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {files.map((f) => {
            const url = urls.data?.[f.path]
            return (
              <div key={f.id} className="group relative overflow-hidden rounded-xl border border-border bg-surface">
                <a href={url} target="_blank" rel="noreferrer" className="block"
                  onClick={(e) => {
                    if (!url || !isImage(f)) return
                    e.preventDefault()
                    const shots = files.filter((x) => isImage(x) && urls.data?.[x.path])
                    openImages(shots.map((x) => ({ url: urls.data![x.path], name: x.name })), shots.findIndex((x) => x.id === f.id))
                  }}>
                  {isImage(f) && url
                    ? <img src={url} alt={f.name} className="h-24 w-full bg-sand object-cover" loading="lazy" />
                    : <div className="flex h-24 items-center justify-center bg-sand"><FileText className="size-8 text-muted" /></div>}
                  <div className="truncate px-2 py-1 text-xs" dir="auto" title={f.name}>{f.name}</div>
                  <div className="px-2 pb-1 text-[10px] text-muted">{size(f.size_bytes)}</div>
                </a>
                {isImage(f) && url && (
                  <MarkButton onClick={() => setMarking({ image: url, name: f.name })}
                    className="absolute start-1 top-1 bg-black/60 text-white hover:bg-black/75 hover:text-white" />
                )}
                {(canManage || f.uploaded_by === me.id) && (
                  <button onClick={() => del.mutate(f)}
                    className="absolute end-1 top-1 hidden rounded bg-black/60 p-1 text-white group-hover:block"><Trash2 className="size-3.5" /></button>
                )}
              </div>
            )
          })}
        </div>
      )}
      <input ref={input} type="file" multiple hidden onChange={(e) => { send(e.target.files); e.target.value = '' }} />
      <button
        onClick={() => input.current?.click()}
        className="press flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line py-4 text-sm text-muted hover:border-subtle hover:text-fg">
        {upload.isPending ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
        {t('task.dropHint')}
      </button>
      <MarkupEditor source={marking} onClose={() => setMarking(null)} onSave={(file) => upload.mutateAsync([file]).then(() => {})} />
    </section>
  )
}
