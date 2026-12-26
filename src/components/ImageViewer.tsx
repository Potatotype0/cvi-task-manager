/**
 * Picture viewer: opens right inside the app (no new browser tab) with zoom.
 * Open it from anywhere with openImages([{ url, name }], index). Mounted once in Layout.
 *
 * Zoom: mouse wheel, + / - buttons, keys + - 0, double-click (fit <-> 2.5x), pinch on a phone.
 * Move: drag when zoomed in. Several pictures: arrows or the side buttons.
 */
import * as D from '@radix-ui/react-dialog'
import { ChevronLeft, ChevronRight, Download, Maximize2, Minus, Plus, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useT } from '@/i18n'
import { clampZoom, MAX_ZOOM, MIN_ZOOM } from './imageZoom'

export interface ViewerImage { url: string; name?: string }

const EVENT = 'cvi:view-images'

/** Show one picture, or a set to flip through starting at `index`. */
export function openImages(images: ViewerImage[], index = 0) {
  const list = images.filter((i) => !!i.url)
  if (!list.length) return
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { images: list, index: Math.min(Math.max(index, 0), list.length - 1) } }))
}

interface View { s: number; x: number; y: number }
const FIT: View = { s: 1, x: 0, y: 0 }

export function ImageViewer() {
  const { t } = useT()
  const [images, setImages] = useState<ViewerImage[]>([])
  const [index, setIndex] = useState(0)
  const [view, setView] = useState<View>(FIT)
  const [dragging, setDragging] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const last = useRef<{ dist: number; mx: number; my: number } | null>(null)
  const moved = useRef(false)
  const onBackdrop = useRef(false)

  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ images: ViewerImage[]; index: number }>).detail
      setImages(d.images); setIndex(d.index); setView(FIT)
    }
    window.addEventListener(EVENT, h)
    return () => window.removeEventListener(EVENT, h)
  }, [])

  const open = images.length > 0
  const close = () => { setImages([]); setView(FIT) }
  const go = useCallback((to: number) => { setIndex((i) => (images.length ? (to + images.length) % images.length : i)); setView(FIT) }, [images.length])

  /** Zoom to `next`, keeping the point under (cx, cy) (relative to the stage centre) where it is. */
  const zoomAt = useCallback((next: number, cx = 0, cy = 0) => {
    setView((v) => {
      const s = clampZoom(next)
      if (s === MIN_ZOOM) return FIT
      const k = s / v.s
      return { s, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }
    })
  }, [])

  const centre = (clientX: number, clientY: number) => {
    const r = stage.current!.getBoundingClientRect()
    return { cx: clientX - (r.left + r.width / 2), cy: clientY - (r.top + r.height / 2) }
  }

  // Wheel needs a non-passive listener so the page behind does not scroll.
  useEffect(() => {
    const el = stage.current
    if (!el || !open) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const { cx, cy } = centre(e.clientX, e.clientY)
      setView((v) => {
        const s = clampZoom(v.s * Math.exp(-e.deltaY * 0.0015))
        if (s === MIN_ZOOM) return FIT
        const k = s / v.s
        return { s, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [open, index])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '+' || e.key === '=') zoomAt(view.s * 1.4)
      else if (e.key === '-' || e.key === '_') zoomAt(view.s / 1.4)
      else if (e.key === '0') setView(FIT)
      else if (e.key === 'ArrowRight') go(document.documentElement.dir === 'rtl' ? index - 1 : index + 1)
      else if (e.key === 'ArrowLeft') go(document.documentElement.dir === 'rtl' ? index + 1 : index - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, view.s, index, go, zoomAt])

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return // the arrow buttons keep their own clicks
    onBackdrop.current = e.target === e.currentTarget
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    moved.current = false
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      last.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }
    }
    setDragging(true)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId)
    if (!p) return
    const dx = e.clientX - p.x, dy = e.clientY - p.y
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (Math.abs(dx) + Math.abs(dy) > 2) moved.current = true
    if (pointers.current.size === 2 && last.current) {
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      const { cx, cy } = centre((a.x + b.x) / 2, (a.y + b.y) / 2)
      zoomAt(view.s * (dist / last.current.dist), cx, cy)
      last.current.dist = dist
    } else if (pointers.current.size === 1 && view.s > 1) {
      setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))
    }
  }
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    last.current = null
    if (!pointers.current.size) setDragging(false)
  }

  const download = async () => {
    const img = images[index]
    try {
      const blob = await (await fetch(img.url)).blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = img.name || 'image'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
    } catch { window.location.href = img.url }
  }

  const cur = images[index]
  const btn = 'press inline-flex size-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-30 [&_svg]:size-5'
  const pct = Math.round(view.s * 100)

  return (
    <D.Root open={open} onOpenChange={(o) => { if (!o) close() }}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[70] bg-black/90" />
        <D.Content aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()}
          className="safe-x fixed inset-0 z-[71] flex flex-col pb-[var(--sab)] pt-[var(--sat)] outline-none">
          <D.Title className="sr-only">{cur?.name || t('viewer.title')}</D.Title>
          <div className="flex shrink-0 items-center gap-2 px-3 py-2.5 text-white">
            <D.Close aria-label={t('viewer.close')} className={btn}><X /></D.Close>
            <span dir="auto" className="min-w-0 flex-1 truncate text-sm">{cur?.name}</span>
            {images.length > 1 && <span dir="ltr" className="font-num text-xs opacity-70">{index + 1} / {images.length}</span>}
            <button type="button" onClick={() => zoomAt(view.s / 1.4)} disabled={view.s <= MIN_ZOOM} aria-label={t('viewer.zoomOut')} title={t('viewer.zoomOut')} className={btn}><Minus /></button>
            <button type="button" onClick={() => setView(FIT)} title={t('viewer.fit')} className="press h-10 min-w-14 rounded-full bg-white/10 px-3 font-num text-xs hover:bg-white/20">{pct}%</button>
            <button type="button" onClick={() => zoomAt(view.s * 1.4)} disabled={view.s >= MAX_ZOOM} aria-label={t('viewer.zoomIn')} title={t('viewer.zoomIn')} className={btn}><Plus /></button>
            <button type="button" onClick={() => setView(FIT)} aria-label={t('viewer.fit')} title={t('viewer.fit')} className={btn}><Maximize2 /></button>
            <button type="button" onClick={download} aria-label={t('viewer.download')} title={t('viewer.download')} className={btn}><Download /></button>
          </div>
          <div ref={stage}
            className="relative min-h-0 flex-1 touch-none select-none overflow-hidden"
            style={{ cursor: view.s > 1 ? (dragging ? 'grabbing' : 'grab') : 'zoom-in' }}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
            onClick={() => { if (onBackdrop.current && !moved.current) close() }}
            onDoubleClick={(e) => { const { cx, cy } = centre(e.clientX, e.clientY); view.s > 1 ? setView(FIT) : zoomAt(2.5, cx, cy) }}>
            {cur && (
              <img key={cur.url} src={cur.url} alt={cur.name ?? ''} draggable={false}
                className="absolute inset-0 m-auto max-h-full max-w-full object-contain"
                style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`, transition: dragging ? 'none' : 'transform 120ms ease-out' }} />
            )}
            {images.length > 1 && (
              <>
                <button type="button" onClick={() => go(index - 1)} aria-label={t('viewer.prev')} className={`${btn} absolute start-3 top-1/2 -translate-y-1/2 !size-12`}><ChevronLeft className="rtl:rotate-180" /></button>
                <button type="button" onClick={() => go(index + 1)} aria-label={t('viewer.next')} className={`${btn} absolute end-3 top-1/2 -translate-y-1/2 !size-12`}><ChevronRight className="rtl:rotate-180" /></button>
              </>
            )}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
