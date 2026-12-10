/**
 * The drawing tool's marks, kept as shapes (not pixels) so undo, redo, moving and the eraser are exact.
 * Every number is in the picture's own pixels, whatever size it shows at on screen.
 */
export type Tool = 'move' | 'pen' | 'arrow' | 'rect' | 'ellipse' | 'text' | 'eraser'
export type NoteSize = 's' | 'm' | 'l'
/** A written note: a box with the text, and a line to the spot it is about (tx, ty). bx, by = the box's centre. */
export type Note = { kind: 'note'; color: string; size: number; tx: number; ty: number; bx: number; by: number; text: string }
export type Shape =
  | { kind: 'pen'; color: string; width: number; points: [number, number][] }
  | { kind: 'arrow' | 'rect' | 'ellipse'; color: string; width: number; x1: number; y1: number; x2: number; y2: number }
  | Note

/** Red first: it reads on drawings and photos alike. */
export const COLORS = ['#E5484D', '#F5B400', '#2F6FED', '#0A0A0A', '#FFFFFF'] as const

/** Line widths and note text sizes grow with the picture, so a mark looks the same on a phone photo or a big render. */
export function sizes(width: number, height: number) {
  const side = Math.max(width, height)
  return {
    thin: Math.max(2, Math.round(side / 320)), thick: Math.max(4, Math.round(side / 130)),
    note: { s: Math.max(13, Math.round(side / 48)), m: Math.max(16, Math.round(side / 36)), l: Math.max(20, Math.round(side / 26)) } as Record<NoteSize, number>,
  }
}

/** Which of the three sizes a note's text size is closest to. */
export const sizeName = (size: number, w: number, h: number): NoteSize => {
  const n = sizes(w, h).note
  return (['s', 'm', 'l'] as const).reduce((a, b) => (Math.abs(n[b] - size) < Math.abs(n[a] - size) ? b : a))
}

/** The two short lines of an arrow's head at (x2, y2). */
export function arrowHead(x1: number, y1: number, x2: number, y2: number, width: number): [[number, number], [number, number]] {
  const a = Math.atan2(y2 - y1, x2 - x1)
  const len = Math.max(width * 4.5, 14)
  const spread = Math.PI / 7
  return [
    [x2 - len * Math.cos(a - spread), y2 - len * Math.sin(a - spread)],
    [x2 - len * Math.cos(a + spread), y2 - len * Math.sin(a + spread)],
  ]
}

/** Distance from a point to a line segment. */
export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

export const hasArabic = (s: string) => /[؀-ۿ]/.test(s)

// ---------- Notes ----------
export const NOTE_FONT = (size: number) => `600 ${size}px "IBM Plex Sans Arabic", "Segoe UI", sans-serif`

let measurer: CanvasRenderingContext2D | null | undefined
/** Width of a line of text, measured on a canvas (an estimate where there is none, as in tests). */
function textWidth(text: string, size: number) {
  if (measurer === undefined) measurer = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  if (!measurer) return text.length * size * 0.55
  measurer.font = NOTE_FONT(size)
  return measurer.measureText(text).width
}

/** Break the note into lines: at the writer's own line breaks, and wherever a line gets too long. */
export function wrapNote(text: string, size: number, maxWidth = size * 18) {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (line && textWidth(next, size) > maxWidth) { out.push(line); line = word } else line = next
    }
    out.push(line)
  }
  return out
}

/** Where a note's box sits and how its text is laid out. */
export function noteLayout(s: Note) {
  const lines = wrapNote(s.text, s.size)
  const pad = { x: s.size * 0.6, y: s.size * 0.42 }
  const lineH = s.size * 1.4
  const w = Math.max(s.size * 2, ...lines.map((l) => textWidth(l, s.size))) + pad.x * 2
  const h = lines.length * lineH + pad.y * 2 - (lineH - s.size * 1.15)
  return { lines, pad, lineH, w, h, x: s.bx - w / 2, y: s.by - h / 2, radius: s.size * 0.38, border: Math.max(2, s.size / 8) }
}

/** The point on the box's edge nearest the spot, where the pointer line meets the box; null when the spot is under the box. */
export function leaderStart(s: Note) {
  const b = noteLayout(s)
  const inside = s.tx > b.x - s.size * 0.4 && s.tx < b.x + b.w + s.size * 0.4 && s.ty > b.y - s.size * 0.4 && s.ty < b.y + b.h + s.size * 0.4
  if (inside) return null
  return [Math.max(b.x, Math.min(b.x + b.w, s.tx)), Math.max(b.y, Math.min(b.y + b.h, s.ty))] as [number, number]
}

/** Box, border and text colours for a note. White notes turn dark so they show on light drawings. */
export function noteColors(color: string) {
  switch (color.toUpperCase()) {
    case '#FFFFFF': return { fill: '#0A0A0A', line: '#FFFFFF', text: '#FFFFFF' }
    case '#F5B400': return { fill: '#FFFFFF', line: '#F5B400', text: '#6B4E00' }
    case '#E5484D': return { fill: '#FFFFFF', line: '#E5484D', text: '#B4232A' }
    case '#2F6FED': return { fill: '#FFFFFF', line: '#2F6FED', text: '#1A4FBF' }
    default: return { fill: '#FFFFFF', line: color, text: color }
  }
}

/** A note placed by a tap that did not drag: its box goes up and toward the middle of the picture. */
export function defaultBox(tx: number, ty: number, size: number, width: number, height: number) {
  return { bx: tx + (tx < width / 2 ? 1 : -1) * size * 5, by: ty - size * 3 + (ty < height * 0.2 ? size * 6 : 0) }
}

/** The note with its box pulled fully inside the picture (its spot stays where it is). */
export function keepInside(s: Note, width: number, height: number): Note {
  const b = noteLayout(s)
  const m = s.size * 0.4
  const dx = b.x < m ? m - b.x : b.x + b.w > width - m ? width - m - (b.x + b.w) : 0
  const dy = b.y < m ? m - b.y : b.y + b.h > height - m ? height - m - (b.y + b.h) : 0
  return dx || dy ? { ...s, bx: s.bx + dx, by: s.by + dy } : s
}

// ---------- Hitting and moving ----------
export type Grip = 'tip' | 'box' | 'shape'

/** What part of a mark is under (x, y): a note's spot or box, or the whole mark; null if none. `tol` is how close counts. */
export function grip(s: Shape, x: number, y: number, tol: number): Grip | null {
  switch (s.kind) {
    case 'note': {
      const b = noteLayout(s)
      if (x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol) return 'box'
      const from = leaderStart(s)
      if (from && Math.hypot(x - s.tx, y - s.ty) <= tol + s.size * 0.5) return 'tip'
      if (from && distToSegment(x, y, from[0], from[1], s.tx, s.ty) <= tol + b.border) return 'box'
      return null
    }
    case 'pen':
      if (s.points.length === 1) return Math.hypot(x - s.points[0][0], y - s.points[0][1]) <= tol + s.width ? 'shape' : null
      return s.points.some((p, i) => i > 0 && distToSegment(x, y, s.points[i - 1][0], s.points[i - 1][1], p[0], p[1]) <= tol + s.width / 2) ? 'shape' : null
    case 'arrow':
      return distToSegment(x, y, s.x1, s.y1, s.x2, s.y2) <= tol + s.width / 2 ? 'shape' : null
    case 'rect': {
      const l = Math.min(s.x1, s.x2) - tol, r = Math.max(s.x1, s.x2) + tol
      const t = Math.min(s.y1, s.y2) - tol, b = Math.max(s.y1, s.y2) + tol
      return x >= l && x <= r && y >= t && y <= b ? 'shape' : null
    }
    case 'ellipse': {
      const cx = (s.x1 + s.x2) / 2, cy = (s.y1 + s.y2) / 2
      const rx = Math.abs(s.x2 - s.x1) / 2 + tol, ry = Math.abs(s.y2 - s.y1) / 2 + tol
      return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1 ? 'shape' : null
    }
  }
}

/** Is (x, y) on this mark? */
export const hits = (s: Shape, x: number, y: number, tol: number) => grip(s, x, y, tol) !== null

/** The top-most mark under (x, y), or -1. */
export function topHit(shapes: Shape[], x: number, y: number, tol: number) {
  for (let i = shapes.length - 1; i >= 0; i--) if (hits(shapes[i], x, y, tol)) return i
  return -1
}

/** The mark moved by (dx, dy). A note's box moves alone (it keeps pointing at its spot); its spot moves alone too. */
export function moved(s: Shape, part: Grip, dx: number, dy: number): Shape {
  if (s.kind === 'note') return part === 'tip' ? { ...s, tx: s.tx + dx, ty: s.ty + dy } : { ...s, bx: s.bx + dx, by: s.by + dy }
  if (s.kind === 'pen') return { ...s, points: s.points.map(([x, y]) => [x + dx, y + dy] as [number, number]) }
  return { ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy }
}

/** The rectangle around a mark, for the selection outline and its little toolbar. */
export function bounds(s: Shape) {
  let xs: number[], ys: number[], pad: number
  if (s.kind === 'note') {
    const b = noteLayout(s)
    xs = [b.x, b.x + b.w]; ys = [b.y, b.y + b.h]; pad = 0
    if (leaderStart(s)) { xs.push(s.tx); ys.push(s.ty) }
  } else if (s.kind === 'pen') { xs = s.points.map((p) => p[0]); ys = s.points.map((p) => p[1]); pad = s.width }
  else { xs = [s.x1, s.x2]; ys = [s.y1, s.y2]; pad = s.width }
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y }
}

/** A shape dragged out is worth keeping only if it is bigger than a tap. */
export function isMark(s: Shape, min = 3) {
  if (s.kind === 'pen') return s.points.length > 0
  if (s.kind === 'note') return s.text.trim().length > 0
  return Math.hypot(s.x2 - s.x1, s.y2 - s.y1) >= min
}

// ---------- Painting ----------
function paintNote(ctx: CanvasRenderingContext2D, s: Note) {
  const b = noteLayout(s)
  const c = noteColors(s.color)
  const from = leaderStart(s)
  ctx.save()
  // Pointer: a line with a pale edge (reads on dark and light), and a dot on the spot.
  if (from) {
    ctx.lineCap = 'round'
    ctx.strokeStyle = c.line === '#FFFFFF' ? 'rgba(0,0,0,.55)' : 'rgba(255,255,255,.85)'
    ctx.lineWidth = b.border + Math.max(2, s.size / 9)
    ctx.beginPath(); ctx.moveTo(from[0], from[1]); ctx.lineTo(s.tx, s.ty); ctx.stroke()
    ctx.strokeStyle = c.line
    ctx.lineWidth = b.border
    ctx.beginPath(); ctx.moveTo(from[0], from[1]); ctx.lineTo(s.tx, s.ty); ctx.stroke()
    const r = Math.max(4, s.size * 0.3)
    ctx.beginPath(); ctx.arc(s.tx, s.ty, r, 0, Math.PI * 2)
    ctx.fillStyle = c.line; ctx.fill()
    ctx.lineWidth = Math.max(1.5, r * 0.35); ctx.strokeStyle = c.line === '#FFFFFF' ? '#0A0A0A' : '#FFFFFF'; ctx.stroke()
  }
  // Box with a soft shadow, so it lifts off busy photos.
  ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = s.size * 0.5; ctx.shadowOffsetY = s.size * 0.12
  ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, b.radius)
  ctx.fillStyle = c.fill; ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.lineWidth = b.border; ctx.strokeStyle = c.line; ctx.stroke()
  // Text: each line right-aligned if Arabic, left-aligned if not.
  ctx.font = NOTE_FONT(s.size)
  ctx.fillStyle = c.text
  ctx.textBaseline = 'top'
  b.lines.forEach((line, i) => {
    const rtl = hasArabic(line) || (!/[A-Za-z]/.test(line) && hasArabic(s.text))
    ctx.direction = rtl ? 'rtl' : 'ltr'
    ctx.textAlign = rtl ? 'right' : 'left'
    ctx.fillText(line, rtl ? b.x + b.w - b.pad.x : b.x + b.pad.x, b.y + b.pad.y + i * b.lineH)
  })
  ctx.restore()
}

/** Paint the marks. */
export function paint(ctx: CanvasRenderingContext2D, shapes: Shape[]) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const s of shapes) {
    if (s.kind === 'note') { paintNote(ctx, s); continue }
    ctx.strokeStyle = s.color
    ctx.fillStyle = s.color
    ctx.lineWidth = s.width
    ctx.beginPath()
    if (s.kind === 'pen') {
      const [first, ...rest] = s.points
      ctx.moveTo(first[0], first[1])
      if (!rest.length) ctx.lineTo(first[0] + 0.01, first[1])
      for (const p of rest) ctx.lineTo(p[0], p[1])
    } else if (s.kind === 'arrow') {
      ctx.moveTo(s.x1, s.y1)
      ctx.lineTo(s.x2, s.y2)
      const [a, b] = arrowHead(s.x1, s.y1, s.x2, s.y2, s.width)
      ctx.moveTo(a[0], a[1]); ctx.lineTo(s.x2, s.y2); ctx.lineTo(b[0], b[1])
    } else if (s.kind === 'rect') {
      ctx.rect(Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1))
    } else {
      ctx.ellipse((s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2, Math.abs(s.x2 - s.x1) / 2, Math.abs(s.y2 - s.y1) / 2, 0, 0, Math.PI * 2)
    }
    ctx.stroke()
  }
}

/** The dashed outline around the chosen mark (on screen only, never in the saved picture). */
export function paintSelection(ctx: CanvasRenderingContext2D, s: Shape, k: number) {
  const b = bounds(s)
  const m = 6 * k
  ctx.save()
  ctx.setLineDash([6 * k, 4 * k])
  ctx.lineWidth = 1.5 * k
  ctx.strokeStyle = '#FFFFFF'
  ctx.strokeRect(b.x - m, b.y - m, b.w + m * 2, b.h + m * 2)
  ctx.lineDashOffset = 5 * k
  ctx.strokeStyle = '#0A0A0A'
  ctx.strokeRect(b.x - m, b.y - m, b.w + m * 2, b.h + m * 2)
  ctx.restore()
}

/** JPEG small enough for the app's storage (~400 KB), trying lower quality until it fits. */
export async function toJpeg(canvas: HTMLCanvasElement, maxBytes = 400 * 1024): Promise<Blob> {
  let last: Blob | null = null
  for (const q of [0.86, 0.78, 0.7, 0.6, 0.5, 0.42]) {
    last = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', q))
    if (last && last.size <= maxBytes) return last
  }
  if (!last) throw new Error('export-failed')
  return last
}

/** "Facade view.png" → "Facade view - marked.jpg". */
export const markedName = (name: string) => `${name.replace(/\.[^.]+$/, '').replace(/ - marked$/, '')} - marked.jpg`
