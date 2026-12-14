/**
 * Drag files from the computer and drop them on a part of the screen.
 * `useFileDrop` gives the props to spread on the drop area and whether files are over it;
 * `DropOverlay` is the dashed "drop here" sheet shown on top of that area (the area must be `relative`).
 * Only real files react: dragging a task card or selected text does nothing.
 */
import { Upload } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import { keepUploadable } from '@/features/tasks/shrink'
import i18n from '@/i18n'
import { cn } from '@/lib/cn'

/** Too-big files are named in one message and left out. */
export const uploadable = (files: File[]) =>
  keepUploadable(files, (names) => toast.error(i18n.t('errors.fileTooBigNamed', { names: names.join('، ') })))

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')

export function useFileDrop(onFiles: (files: File[]) => void, enabled = true) {
  const [over, setOver] = useState(false)
  // dragenter / dragleave fire for every child, so count them instead of trusting one event.
  const depth = useRef(0)
  const off = { over: false, dropProps: {} }
  if (!enabled) return off
  return {
    over,
    dropProps: {
      onDragEnter: (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); depth.current += 1; setOver(true) },
      onDragOver: (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy' },
      onDragLeave: (e: DragEvent) => { if (!hasFiles(e)) return; depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false) },
      onDrop: (e: DragEvent) => {
        if (!hasFiles(e)) return
        e.preventDefault(); e.stopPropagation()
        depth.current = 0; setOver(false)
        const files = uploadable(Array.from(e.dataTransfer.files))
        if (files.length) onFiles(files)
      },
    },
  }
}

export function DropOverlay({ show, label, className }: { show: boolean; label: string; className?: string }) {
  if (!show) return null
  return (
    <div className={cn('pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-2xl border-2 border-dashed border-fg bg-surface/90 backdrop-blur-[2px]', className)}>
      <span className="flex flex-col items-center gap-2 text-sm font-semibold">
        <span className="grid size-12 place-items-center rounded-full bg-fg text-bg"><Upload className="size-5" /></span>
        {label}
      </span>
    </div>
  )
}
