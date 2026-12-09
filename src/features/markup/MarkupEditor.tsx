/**
 * One drawing tool for the whole app: mark up a picture with a pen, arrow, box, circle or text, in a few
 * colours, with undo / redo and an eraser that removes a whole mark. Works with a finger on a phone.
 * Used for pictures on a task (its files and its pCloud files), for "send back for edits", and later in chat.
 *
 * It opens over everything (its own dialog layer, so it also works on top of the task page) and hands back
 * a JPEG of the picture with the marks burnt in.
 */
import * as D from '@radix-ui/react-dialog'
import { ArrowUpRight, Circle, Eraser, Loader2, Pencil, Redo2, Square, Trash2, Type, Undo2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { fitWithin } from '@/features/tasks/shrink'
import { COLORS, hasArabic, isMark, markedName, paint, sizes, toJpeg, topHit, type Shape, type Tool } from './shapes'

export interface MarkupSource {
  /** The picture: a file from the device, a blob from pCloud, or a link to a file in the app's storage. */
  image: Blob | string | (() => Promise<Blob>)
  name: string
}

const TOOLS: { tool: Tool; icon: typeof Pencil }[] = [
  { tool: 'pen', icon: Pencil }, { tool: 'arrow', icon: ArrowUpRight }, { tool: 'rect', icon: Square },
  { tool: 'ellipse', icon: Circle }, { tool: 'text', icon: Type }, { tool: 'eraser', icon: Eraser },
]

async function loadBitmap(image: MarkupSource['image']) {
  const blob = typeof image === 'function' ? await image() : typeof image === 'string' ? await (await fetch(image)).blob() : image
  return createImageBitmap(blob)
}

export function MarkupEditor({ source, onClose, onSave }: {
  /** null = closed. */
  source: MarkupSource | null
  onClose: () => void
  /** The marked picture, as a JPEG file named "<name> - marked.jpg". May be async (the editor waits). */
  onSave: (file: File) => void | Promise<void>
}) {
  const { t } = useT()
  const open = !!source
  const base = useRef<HTMLCanvasElement>(null)
  const marks = useRef<HTMLCanvasElement>(null)
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)
  const [failed, setFailed] = useState(false)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [tool, setTool] = useState<Tool>('pen')
  const [color, setColor] = useState<string>(COLORS[0])
  const [thick, setThick] = useState(false)
  // Undo / redo keep whole lists of marks: small, and exact.
  const [past, setPast] = useState<Shape[][]>([])
  const [shapes, setShapes] = useState<Shape[]>([])
  const [future, setFuture] = useState<Shape[][]>([])
  const draft = useRef<Shape | null>(null)
  const [typing, setTyping] = useState<{ x: number; y: number; left: number; top: number; value: string } | null>(null)
  const [saving, setSaving] = useState(false)
  // The picture's size on screen: as big as fits, never stretched.
  const stage = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = stage.current
    if (!el || !size.width) return
    const fit = () => {
      const k = Math.min((el.clientWidth - 24) / size.width, (el.clientHeight - 24) / size.height)
      setShown({ width: Math.max(1, Math.floor(size.width * k)), height: Math.max(1, Math.floor(size.height * k)) })
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [size, bitmap])

  // Load the picture, at most 2000 px on its long side.
  useEffect(() => {
    if (!source) return
    let gone = false
    setBitmap(null); setFailed(false); setPast([]); setShapes([]); setFuture([]); setTyping(null); setTool('pen')
    loadBitmap(source.image).then((b) => { if (!gone) { setBitmap(b); setSize(fitWithin(b.width, b.height)) } }).catch(() => !gone && setFailed(true))
    return () => { gone = true }
  }, [source])

  useLayoutEffect(() => {
    const c = base.current
    if (!c || !bitmap) return
    c.width = size.width; c.height = size.height
    c.getContext('2d')!.drawImage(bitmap, 0, 0, size.width, size.height)
  }, [bitmap, size])

  const redraw = useCallback(() => {
    const c = marks.current
    if (!c || !size.width) return
    if (c.width !== size.width) { c.width = size.width; c.height = size.height }
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, c.width, c.height)
    paint(ctx, draft.current ? [...shapes, draft.current] : shapes)
  }, [shapes, size])
  useLayoutEffect(redraw, [redraw])

  const sz = sizes(size.width, size.height)
  const commit = (next: Shape[]) => { setPast((p) => [...p.slice(-60), shapes]); setShapes(next); setFuture([]) }
  const undo = () => { if (!past.length) return; setFuture((f) => [shapes, ...f]); setShapes(past[past.length - 1]); setPast((p) => p.slice(0, -1)) }
  const redo = () => { if (!future.length) return; setPast((p) => [...p, shapes]); setShapes(future[0]); setFuture((f) => f.slice(1)) }

  /** Screen point → picture pixels; also how many picture pixels one screen pixel is. */
  const at = (e: { clientX: number; clientY: number }) => {
    const r = marks.current!.getBoundingClientRect()
    const k = size.width / r.width
    return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k, k, left: e.clientX - r.left, top: e.clientY - r.top }
  }

  const finishText = () => {
    if (typing?.value.trim()) commit([...shapes, { kind: 'text', color, size: sz.text, x: typing.x, y: typing.y, text: typing.value.trim() }])
    setTyping(null)
  }

  const down = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (!size.width || e.button > 0) return
    const p = at(e)
    if (typing) { finishText(); return }
    if (tool === 'text') { setTyping({ x: p.x, y: p.y, left: p.left, top: p.top, value: '' }); return }
    if (tool === 'eraser') {
      const i = topHit(shapes, p.x, p.y, 14 * p.k)
      if (i >= 0) commit(shapes.filter((_, j) => j !== i))
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    const width = thick ? sz.thick : sz.thin
    draft.current = tool === 'pen'
      ? { kind: 'pen', color, width, points: [[p.x, p.y]] }
      : { kind: tool, color, width, x1: p.x, y1: p.y, x2: p.x, y2: p.y }
    redraw()
  }
  const move = (e: RPointerEvent<HTMLCanvasElement>) => {
    const d = draft.current
    if (!d) return
    const p = at(e)
    if (d.kind === 'pen') {
      const [lx, ly] = d.points[d.points.length - 1]
      if (Math.hypot(p.x - lx, p.y - ly) >= p.k * 1.5) d.points.push([p.x, p.y])
    } else if (d.kind !== 'text') { d.x2 = p.x; d.y2 = p.y }
    redraw()
  }
  const up = () => {
    const d = draft.current
    draft.current = null
    if (d && isMark(d, sz.thin * 2)) commit([...shapes, d])
    else redraw()
  }

  // Keyboard: Ctrl+Z / Ctrl+Y on a computer.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (typing || !(e.ctrlKey || e.metaKey)) return
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo() }
      else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const save = async () => {
    if (!source || !base.current || !marks.current) return
    if (typing) finishText()
    setSaving(true)
    try {
      const out = document.createElement('canvas')
      out.width = size.width; out.height = size.height
      const ctx = out.getContext('2d')!
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out.width, out.height)
      ctx.drawImage(base.current, 0, 0)
      paint(ctx, typing?.value.trim() ? [...shapes, { kind: 'text', color, size: sz.text, x: typing.x, y: typing.y, text: typing.value.trim() }] : shapes)
      const blob = await toJpeg(out)
      await onSave(new File([blob], markedName(source.name), { type: 'image/jpeg' }))
      onClose()
    } finally { setSaving(false) }
  }

  const tip = (k: string) => ({ title: t(`markup.${k}`), 'aria-label': t(`markup.${k}`) })

  return (
    <D.Root open={open} onOpenChange={(o) => { if (!o && !saving) onClose() }}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[60] bg-black/80" />
        <D.Content onPointerDownOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => { if (typing) { e.preventDefault(); setTyping(null) } }}
          className="fixed inset-0 z-[61] flex flex-col bg-[#161616] text-white outline-none">
          <D.Title className="sr-only">{t('markup.title')}</D.Title>
          <D.Description className="sr-only">{t('markup.title')}</D.Description>

          {/* Top: close, name, undo / redo, save */}
          <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-white/10 px-2 sm:px-3">
            <button type="button" onClick={onClose} disabled={saving} {...tip('close')}
              className="press grid size-10 place-items-center rounded-md text-white/80 hover:bg-white/10"><X className="size-5" /></button>
            <span dir="auto" className="min-w-0 flex-1 truncate text-sm text-white/70">{source?.name}</span>
            <button type="button" onClick={undo} disabled={!past.length} {...tip('undo')}
              className="press grid size-10 place-items-center rounded-md hover:bg-white/10 disabled:opacity-30"><Undo2 className="size-5 rtl:-scale-x-100" /></button>
            <button type="button" onClick={redo} disabled={!future.length} {...tip('redo')}
              className="press grid size-10 place-items-center rounded-md hover:bg-white/10 disabled:opacity-30"><Redo2 className="size-5 rtl:-scale-x-100" /></button>
            <button type="button" onClick={() => shapes.length && commit([])} disabled={!shapes.length} {...tip('clear')}
              className="press grid size-10 place-items-center rounded-md hover:bg-white/10 disabled:opacity-30"><Trash2 className="size-5" /></button>
            <button type="button" onClick={save} disabled={!bitmap || saving}
              className="press ms-1 inline-flex h-10 items-center gap-2 rounded-md bg-white px-4 text-sm font-semibold text-black hover:bg-white/90 disabled:opacity-40">
              {saving && <Loader2 className="size-4 animate-spin" />}{t('markup.save')}
            </button>
          </header>

          {/* The picture */}
          <div ref={stage} className="relative grid min-h-0 flex-1 place-items-center overflow-hidden">
            {failed ? <p className="text-sm text-white/70">{t('markup.loadFailed')}</p>
              : !bitmap ? <Loader2 className="size-6 animate-spin text-white/60" />
              : (
                <div className="relative" style={shown}>
                  <canvas ref={base} className="absolute inset-0 size-full rounded-sm" />
                  <canvas ref={marks} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
                    className={cn('absolute inset-0 size-full touch-none', tool === 'text' ? 'cursor-text' : tool === 'eraser' ? 'cursor-cell' : 'cursor-crosshair')} />
                  {typing && (
                    <textarea autoFocus value={typing.value} dir="auto" rows={1} placeholder={t('markup.typeHere')}
                      onChange={(e) => setTyping({ ...typing, value: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finishText() } }}
                      style={{
                        left: hasArabic(typing.value) ? undefined : typing.left, right: hasArabic(typing.value) ? `calc(100% - ${typing.left}px)` : undefined,
                        top: typing.top, color, fontSize: Math.max(14, sz.text * (shown.width / (size.width || 1))),
                      }}
                      className="absolute min-w-[140px] resize-none rounded border border-dashed border-white/70 bg-black/40 px-1 font-bold leading-tight outline-none placeholder:text-white/50" />
                  )}
                </div>
              )}
          </div>

          {/* Bottom: tools, colours, line width. Big targets for a thumb. */}
          <footer className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-white/10 px-3 py-2.5 pb-[max(10px,env(safe-area-inset-bottom))]">
            <div className="flex items-center gap-1">
              {TOOLS.map(({ tool: k, icon: Icon }) => (
                <button key={k} type="button" onClick={() => { if (typing) finishText(); setTool(k) }} aria-pressed={tool === k} {...tip(`tool_${k}`)}
                  className={cn('press grid size-11 place-items-center rounded-lg', tool === k ? 'bg-white text-black' : 'text-white/80 hover:bg-white/10')}>
                  <Icon className="size-5" />
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              {COLORS.map((c) => (
                <button key={c} type="button" onClick={() => setColor(c)} aria-pressed={color === c} {...tip(`color_${c.slice(1)}`)}
                  className={cn('grid size-9 place-items-center rounded-full', color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-[#161616]' : '')}>
                  <span className="size-6 rounded-full border border-white/30" style={{ background: c }} />
                </button>
              ))}
              <button type="button" onClick={() => setThick((v) => !v)} {...tip(thick ? 'thick' : 'thin')}
                className="press ms-1 grid h-9 w-11 place-items-center rounded-lg text-white/80 hover:bg-white/10">
                <span className="w-6 rounded-full bg-current" style={{ height: thick ? 6 : 2 }} />
              </button>
            </div>
          </footer>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
