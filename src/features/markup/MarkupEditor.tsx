/**
 * One drawing tool for the whole app: mark up a picture with a pen, arrow, box, circle or text, in a few
 * colours, with undo / redo and an eraser that removes a whole mark. Works with a finger on a phone.
 * Used for pictures on a task (its files and its pCloud files), for "send back for edits", and later in chat.
 *
 * It opens over everything (its own dialog layer, so it also works on top of the task page) and hands back
 * a JPEG of the picture with the marks burnt in.
 */
import * as D from '@radix-ui/react-dialog'
import { ArrowUpRight, Circle, Eraser, Loader2, MousePointer2, Pencil, Redo2, Square, Trash2, Type, Undo2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { fitWithin } from '@/features/tasks/shrink'
import {
  bounds, COLORS, defaultBox, grip, isMark, keepInside, markedName, moved, noteColors, noteLayout, paint, paintSelection, sizeName, sizes, toJpeg,
  type Grip, type Note, type NoteSize, type Shape, type Tool,
} from './shapes'

export interface MarkupSource {
  /** The picture: a file from the device, a blob from pCloud, or a link to a file in the app's storage. */
  image: Blob | string | (() => Promise<Blob>)
  name: string
}

const TOOLS: { tool: Tool; icon: typeof Pencil }[] = [
  { tool: 'move', icon: MousePointer2 }, { tool: 'pen', icon: Pencil }, { tool: 'arrow', icon: ArrowUpRight }, { tool: 'rect', icon: Square },
  { tool: 'ellipse', icon: Circle }, { tool: 'text', icon: Type }, { tool: 'eraser', icon: Eraser },
]

async function loadBitmap(image: MarkupSource['image']) {
  const blob = typeof image === 'function' ? await image() : typeof image === 'string' ? await (await fetch(image)).blob() : image
  return createImageBitmap(blob)
}

/** A note being written: a new one (index null) or one already on the picture. */
type Editing = { index: number | null; note: Note }
type Drag =
  | { mode: 'move'; index: number; part: Grip; sx: number; sy: number; orig: Shape; moved: boolean; was: boolean }
  | { mode: 'new'; tx: number; ty: number; x: number; y: number; moved: boolean }

/** The marks with the note being written put in its place (so it shows, and is saved, as it is). */
function withEditing(shapes: Shape[], editing: Editing | null) {
  if (!editing) return shapes
  if (editing.index === null) return [...shapes, editing.note]
  return shapes.map((s, i) => (i === editing.index ? editing.note : s))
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
  const [noteSize, setNoteSize] = useState<NoteSize>('m')
  // Undo / redo keep whole lists of marks: small, and exact.
  const [past, setPast] = useState<Shape[][]>([])
  const [shapes, setShapes] = useState<Shape[]>([])
  const [future, setFuture] = useState<Shape[][]>([])
  const draft = useRef<Shape | null>(null)
  const drag = useRef<Drag | null>(null)
  const preview = useRef<Shape[] | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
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
    setBitmap(null); setFailed(false); setPast([]); setShapes([]); setFuture([]); setEditing(null); setSel(null); setTool('pen')
    loadBitmap(source.image).then((b) => { if (!gone) { setBitmap(b); setSize(fitWithin(b.width, b.height)) } }).catch(() => !gone && setFailed(true))
    return () => { gone = true }
  }, [source])

  useLayoutEffect(() => {
    const c = base.current
    if (!c || !bitmap) return
    c.width = size.width; c.height = size.height
    c.getContext('2d')!.drawImage(bitmap, 0, 0, size.width, size.height)
  }, [bitmap, size])

  const sz = sizes(size.width, size.height)
  /** Picture pixels per screen pixel. */
  const k = size.width / (shown.width || 1)

  const redraw = useCallback(() => {
    const c = marks.current
    if (!c || !size.width) return
    if (c.width !== size.width) { c.width = size.width; c.height = size.height }
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, c.width, c.height)
    const list = withEditing(preview.current ?? shapes, editing)
    const d = drag.current
    const extra: Shape[] = draft.current ? [draft.current] : []
    // A new note being pulled out: show its pointer and an empty box under the finger.
    if (d?.mode === 'new' && d.moved) extra.push({ kind: 'note', color, size: sz.note[noteSize], tx: d.tx, ty: d.ty, bx: d.x, by: d.y, text: '' })
    paint(ctx, [...list, ...extra])
    if (sel !== null && !editing && list[sel]) paintSelection(ctx, list[sel], k)
  }, [shapes, size, editing, sel, k, color, noteSize, sz.note])
  useLayoutEffect(redraw, [redraw])

  const commit = (next: Shape[]) => { setPast((p) => [...p.slice(-60), shapes]); setShapes(next); setFuture([]) }
  const undo = () => { if (!past.length) return; setSel(null); setFuture((f) => [shapes, ...f]); setShapes(past[past.length - 1]); setPast((p) => p.slice(0, -1)) }
  const redo = () => { if (!future.length) return; setSel(null); setPast((p) => [...p, shapes]); setShapes(future[0]); setFuture((f) => f.slice(1)) }

  /** Screen point → picture pixels; also how many picture pixels one screen pixel is. */
  const at = (e: { clientX: number; clientY: number }) => {
    const r = marks.current!.getBoundingClientRect()
    const kk = size.width / r.width
    return { x: (e.clientX - r.left) * kk, y: (e.clientY - r.top) * kk, k: kk }
  }

  /** The top-most mark under a point; with the note tool only notes count (so a note can point at a circle). */
  const hitAt = (x: number, y: number, tol: number, notesOnly: boolean) => {
    for (let i = shapes.length - 1; i >= 0; i--) {
      if (notesOnly && shapes[i].kind !== 'note') continue
      const g = grip(shapes[i], x, y, tol)
      if (g) return { i, part: g }
    }
    return null
  }

  const startEdit = (i: number) => {
    const s = shapes[i]
    if (s?.kind !== 'note') return
    setSel(null)
    setEditing({ index: i, note: s })
    setNoteSize(sizeName(s.size, size.width, size.height))
  }

  /** Change the note being written; its box always stays inside the picture. */
  const editNote = (patch: Partial<Note>) => editing && setEditing({ ...editing, note: keepInside({ ...editing.note, ...patch }, size.width, size.height) })

  /** Put the note being written on the picture (an empty note is dropped). */
  const finishEdit = () => {
    if (!editing) return
    const text = editing.note.text.replace(/^\s+|\s+$/g, '')
    const note = { ...editing.note, text }
    if (editing.index === null) {
      if (text) { commit([...shapes, note]); setSel(shapes.length) }
    } else if (text) {
      commit(shapes.map((s, i) => (i === editing.index ? note : s))); setSel(editing.index)
    } else commit(shapes.filter((_, i) => i !== editing.index))
    setEditing(null)
  }
  const cancelEdit = () => setEditing(null)

  /** Change the chosen mark (colour, size) as one undo step. */
  const changeSel = (fn: (s: Shape) => Shape) => { if (sel !== null && shapes[sel]) commit(shapes.map((s, i) => (i === sel ? fn(s) : s))) }
  const removeSel = () => { if (sel !== null) { commit(shapes.filter((_, i) => i !== sel)); setSel(null) } }

  const pickColor = (c: string) => {
    setColor(c)
    if (editing) editNote({ color: c })
    else changeSel((s) => ({ ...s, color: c }))
  }
  const pickSize = (n: NoteSize) => {
    setNoteSize(n)
    if (editing) editNote({ size: sz.note[n] })
    else changeSel((s) => (s.kind === 'note' ? keepInside({ ...s, size: sz.note[n] }, size.width, size.height) : s))
  }

  const down = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (!size.width || e.button > 0) return
    if (editing) { finishEdit(); return }
    const p = at(e)
    const tol = 10 * p.k
    if (tool === 'move' || tool === 'text') {
      const hit = hitAt(p.x, p.y, tol, tool === 'text')
      if (hit) {
        e.currentTarget.setPointerCapture(e.pointerId)
        const s = shapes[hit.i]
        drag.current = { mode: 'move', index: hit.i, part: hit.part, sx: p.x, sy: p.y, orig: s, moved: false, was: sel === hit.i }
        setSel(hit.i)
        if (s.kind === 'note') setNoteSize(sizeName(s.size, size.width, size.height))
        return
      }
      setSel(null)
      if (tool === 'text') {
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { mode: 'new', tx: p.x, ty: p.y, x: p.x, y: p.y, moved: false }
      }
      return
    }
    setSel(null)
    if (tool === 'eraser') {
      const hit = hitAt(p.x, p.y, 14 * p.k, false)
      if (hit) commit(shapes.filter((_, j) => j !== hit.i))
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
    const p = at(e)
    const g = drag.current
    if (g?.mode === 'move') {
      const dx = p.x - g.sx, dy = p.y - g.sy
      if (!g.moved && Math.hypot(dx, dy) < 4 * p.k) return
      g.moved = true
      preview.current = shapes.map((s, i) => {
        if (i !== g.index) return s
        const m = moved(g.orig, g.part, dx, dy)
        return m.kind === 'note' && g.part === 'box' ? keepInside(m, size.width, size.height) : m
      })
      redraw()
      return
    }
    if (g?.mode === 'new') {
      g.x = p.x; g.y = p.y
      if (Math.hypot(p.x - g.tx, p.y - g.ty) > sz.note[noteSize] * 1.5) g.moved = true
      redraw()
      return
    }
    const d = draft.current
    if (!d) return
    if (d.kind === 'pen') {
      const [lx, ly] = d.points[d.points.length - 1]
      if (Math.hypot(p.x - lx, p.y - ly) >= p.k * 1.5) d.points.push([p.x, p.y])
    } else if (d.kind !== 'note') { d.x2 = p.x; d.y2 = p.y }
    redraw()
  }
  const up = () => {
    const g = drag.current
    drag.current = null
    if (g?.mode === 'move') {
      const next = preview.current
      preview.current = null
      if (g.moved && next) commit(next)
      // A second tap on a chosen note: write in it.
      else if (g.was && g.orig.kind === 'note' && g.part === 'box') startEdit(g.index)
      else redraw()
      return
    }
    if (g?.mode === 'new') {
      const n = sz.note[noteSize]
      const box = g.moved ? { bx: g.x, by: g.y } : defaultBox(g.tx, g.ty, n, size.width, size.height)
      setEditing({ index: null, note: keepInside({ kind: 'note', color, size: n, tx: g.tx, ty: g.ty, ...box, text: '' }, size.width, size.height) })
      return
    }
    const d = draft.current
    draft.current = null
    if (d && isMark(d, sz.thin * 2)) commit([...shapes, d])
    else redraw()
  }
  const dbl = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (editing) return
    const p = at(e)
    const hit = hitAt(p.x, p.y, 10 * p.k, true)
    if (hit) startEdit(hit.i)
  }

  // Keyboard: Ctrl+Z / Ctrl+Y, Delete for the chosen mark.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (editing) return
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel !== null) { e.preventDefault(); removeSel(); return }
      if (!(e.ctrlKey || e.metaKey)) return
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo() }
      else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const save = async () => {
    if (!source || !base.current || !marks.current) return
    const final = withEditing(shapes, editing ? { ...editing, note: { ...editing.note, text: editing.note.text.trim() } } : null).filter((s) => isMark(s))
    setEditing(null); setSel(null)
    setSaving(true)
    try {
      const out = document.createElement('canvas')
      out.width = size.width; out.height = size.height
      const ctx = out.getContext('2d')!
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out.width, out.height)
      ctx.drawImage(base.current, 0, 0)
      paint(ctx, final)
      const blob = await toJpeg(out)
      await onSave(new File([blob], markedName(source.name), { type: 'image/jpeg' }))
      onClose()
    } finally { setSaving(false) }
  }

  // Where the writing box and the chosen mark's toolbar sit on screen.
  const scale = 1 / k
  const typingBox = editing ? (() => {
    const b = noteLayout(editing.note)
    const c = noteColors(editing.note.color)
    return {
      left: editing.note.bx * scale, top: editing.note.by * scale,
      fontSize: editing.note.size * scale, padding: `${b.pad.y * scale}px ${b.pad.x * scale}px`,
      borderRadius: b.radius * scale, borderWidth: b.border * scale, borderColor: c.line, background: c.fill, color: c.text,
      // The same size as the note drawn under it (plus room for the cursor), so the text wraps alike.
      lineHeight: 1.4, width: Math.max(b.w, editing.note.size * 7) * scale + editing.note.size * scale * 0.6, height: (b.lines.length * b.lineH + b.pad.y * 2) * scale + 2,
      whiteSpace: 'pre-wrap',
    } as CSSProperties
  })() : null
  const chosen = sel !== null && !editing ? shapes[sel] : null
  // The toolbar sits on the note's box (not its pointer), above it, or below it near the top edge.
  const bar = chosen ? (() => {
    const b = chosen.kind === 'note' ? noteLayout(chosen) : bounds(chosen)
    const below = b.y * scale < 56
    return { left: (b.x + b.w / 2) * scale, top: (below ? b.y + b.h : b.y) * scale, below }
  })() : null

  const tip = (k: string) => ({ title: t(`markup.${k}`), 'aria-label': t(`markup.${k}`) })

  return (
    <D.Root open={open} onOpenChange={(o) => { if (!o && !saving) onClose() }}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[60] bg-black/80" />
        <D.Content onPointerDownOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => { if (editing) { e.preventDefault(); cancelEdit() } else if (sel !== null) { e.preventDefault(); setSel(null) } }}
          className="safe-x fixed inset-0 z-[61] flex flex-col bg-[#161616] pt-[var(--sat)] text-white outline-none">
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
            <button type="button" onClick={() => { if (shapes.length) { setSel(null); commit([]) } }} disabled={!shapes.length} {...tip('clear')}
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
                  <canvas ref={marks} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={dbl}
                    className={cn('absolute inset-0 size-full touch-none', tool === 'text' ? 'cursor-text' : tool === 'eraser' ? 'cursor-cell' : tool === 'move' ? 'cursor-default' : 'cursor-crosshair')} />
                  {editing && typingBox && (
                    <textarea autoFocus value={editing.note.text} dir="auto" rows={1} placeholder={t('markup.typeHere')}
                      onChange={(e) => editNote({ text: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finishEdit() }
                        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelEdit() }
                      }}
                      style={typingBox}
                      className="absolute -translate-x-1/2 -translate-y-1/2 resize-none overflow-hidden border-solid font-semibold shadow-[0_4px_14px_rgba(0,0,0,.3)] outline-none placeholder:text-current placeholder:opacity-45" />
                  )}
                  {/* The chosen mark: size (notes), write, delete. */}
                  {chosen && bar && (
                    <div style={{ left: bar.left, top: bar.top }} onPointerDown={(e) => e.stopPropagation()}
                      className={cn('absolute z-10 flex -translate-x-1/2 items-center', bar.below ? 'translate-y-[14px]' : '-translate-y-[calc(100%+14px)]', 'gap-0.5 rounded-lg bg-[#262626] p-1 text-white shadow-[0_6px_20px_rgba(0,0,0,.45)] ring-1 ring-white/10')}>
                      {chosen.kind === 'note' && (
                        <>
                          {(['s', 'm', 'l'] as const).map((n) => (
                            <button key={n} type="button" onClick={() => pickSize(n)} {...tip(`size_${n}`)}
                              className={cn('press grid h-8 min-w-8 place-items-center rounded-md px-1.5 text-xs font-semibold',
                                sizeName(chosen.size, size.width, size.height) === n ? 'bg-white text-black' : 'text-white/80 hover:bg-white/10')}>
                              <span style={{ fontSize: n === 's' ? 11 : n === 'm' ? 14 : 17 }}>A</span>
                            </button>
                          ))}
                          <span className="mx-0.5 h-5 w-px bg-white/15" />
                          <button type="button" onClick={() => startEdit(sel!)} {...tip('editText')}
                            className="press inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-white/90 hover:bg-white/10"><Type className="size-4" />{t('markup.editText')}</button>
                        </>
                      )}
                      <button type="button" onClick={removeSel} {...tip('delete')}
                        className="press grid size-8 place-items-center rounded-md text-[#FF8A8D] hover:bg-white/10"><Trash2 className="size-4" /></button>
                    </div>
                  )}
                </div>
              )}
          </div>

          {/* Bottom: tools, colours, line width. Big targets for a thumb. */}
          <footer className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-white/10 px-3 py-2.5 pb-[max(10px,var(--sab))]">
            <div className="flex items-center gap-1">
              {TOOLS.map(({ tool: k, icon: Icon }) => (
                <button key={k} type="button" onClick={() => { if (editing) finishEdit(); setSel(null); setTool(k) }} aria-pressed={tool === k} {...tip(`tool_${k}`)}
                  className={cn('press grid size-11 place-items-center rounded-lg', tool === k ? 'bg-white text-black' : 'text-white/80 hover:bg-white/10')}>
                  <Icon className="size-5" />
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              {COLORS.map((c) => (
                <button key={c} type="button" onClick={() => pickColor(c)} aria-pressed={color === c} {...tip(`color_${c.slice(1)}`)}
                  className={cn('grid size-9 place-items-center rounded-full', color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-[#161616]' : '')}>
                  <span className="size-6 rounded-full border border-white/30" style={{ background: c }} />
                </button>
              ))}
              {tool === 'text' ? (
                <span className="ms-1 flex items-center rounded-lg bg-white/5 p-0.5">
                  {(['s', 'm', 'l'] as const).map((n) => (
                    <button key={n} type="button" onClick={() => pickSize(n)} aria-pressed={noteSize === n} {...tip(`size_${n}`)}
                      className={cn('press grid size-9 place-items-center rounded-md font-semibold', noteSize === n ? 'bg-white text-black' : 'text-white/80 hover:bg-white/10')}>
                      <span style={{ fontSize: n === 's' ? 11 : n === 'm' ? 14 : 17 }}>A</span>
                    </button>
                  ))}
                </span>
              ) : (
                <button type="button" onClick={() => setThick((v) => !v)} {...tip(thick ? 'thick' : 'thin')}
                  className="press ms-1 grid h-9 w-11 place-items-center rounded-lg text-white/80 hover:bg-white/10">
                  <span className="w-6 rounded-full bg-current" style={{ height: thick ? 6 : 2 }} />
                </button>
              )}
            </div>
          </footer>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
