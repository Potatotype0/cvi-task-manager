/**
 * The drawing tool's marks, kept as shapes (not pixels) so undo, redo and the eraser are exact.
 * Every number is in the picture's own pixels, whatever size it shows at on screen.
 */
export type Tool = 'pen' | 'arrow' | 'rect' | 'ellipse' | 'text' | 'eraser'
export type Shape =
  | { kind: 'pen'; color: string; width: number; points: [number, number][] }
  | { kind: 'arrow' | 'rect' | 'ellipse'; color: string; width: number; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'text'; color: string; size: number; x: number; y: number; text: string }

/** Red first: it reads on drawings and photos alike. */
export const COLORS = ['#E5484D', '#F5B400', '#2F6FED', '#0A0A0A', '#FFFFFF'] as const

/** Line widths and text size grow with the picture, so a mark looks the same on a phone photo or a big render. */
export function sizes(width: number, height: number) {
  const side = Math.max(width, height)
  return { thin: Math.max(2, Math.round(side / 320)), thick: Math.max(4, Math.round(side / 130)), text: Math.max(16, Math.round(side / 28)) }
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

/** A rough box around a text mark (for the eraser). */
export function textBox(s: Extract<Shape, { kind: 'text' }>) {
  const w = Math.max(...s.text.split('\n').map((l) => l.length)) * s.size * 0.6
  const h = s.text.split('\n').length * s.size * 1.25
  return hasArabic(s.text) ? { x: s.x - w, y: s.y, w, h } : { x: s.x, y: s.y, w, h }
}

/** Is (x, y) on this mark? `tol` is how close counts, in picture pixels. */
export function hits(s: Shape, x: number, y: number, tol: number): boolean {
  switch (s.kind) {
    case 'pen':
      if (s.points.length === 1) return Math.hypot(x - s.points[0][0], y - s.points[0][1]) <= tol + s.width
      return s.points.some((p, i) => i > 0 && distToSegment(x, y, s.points[i - 1][0], s.points[i - 1][1], p[0], p[1]) <= tol + s.width / 2)
    case 'arrow':
      return distToSegment(x, y, s.x1, s.y1, s.x2, s.y2) <= tol + s.width / 2
    case 'rect': {
      const l = Math.min(s.x1, s.x2) - tol, r = Math.max(s.x1, s.x2) + tol
      const t = Math.min(s.y1, s.y2) - tol, b = Math.max(s.y1, s.y2) + tol
      return x >= l && x <= r && y >= t && y <= b
    }
    case 'ellipse': {
      const cx = (s.x1 + s.x2) / 2, cy = (s.y1 + s.y2) / 2
      const rx = Math.abs(s.x2 - s.x1) / 2 + tol, ry = Math.abs(s.y2 - s.y1) / 2 + tol
      return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
    }
    case 'text': {
      const b = textBox(s)
      return x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol
    }
  }
}

/** The top-most mark under (x, y), or -1. */
export function topHit(shapes: Shape[], x: number, y: number, tol: number) {
  for (let i = shapes.length - 1; i >= 0; i--) if (hits(shapes[i], x, y, tol)) return i
  return -1
}

/** A shape dragged out is worth keeping only if it is bigger than a tap. */
export function isMark(s: Shape, min = 3) {
  if (s.kind === 'pen') return s.points.length > 0
  if (s.kind === 'text') return s.text.trim().length > 0
  return Math.hypot(s.x2 - s.x1, s.y2 - s.y1) >= min
}

/** Paint the marks. A thin dark or light edge keeps them readable on any background. */
export function paint(ctx: CanvasRenderingContext2D, shapes: Shape[]) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const s of shapes) {
    ctx.strokeStyle = s.color
    ctx.fillStyle = s.color
    if (s.kind === 'text') {
      ctx.font = `700 ${s.size}px "IBM Plex Sans Arabic", "Segoe UI", sans-serif`
      ctx.textBaseline = 'top'
      ctx.direction = hasArabic(s.text) ? 'rtl' : 'ltr'
      ctx.textAlign = 'start'
      ctx.lineWidth = Math.max(2, s.size / 7)
      ctx.strokeStyle = s.color === '#FFFFFF' || s.color === '#F5B400' ? 'rgba(0,0,0,.75)' : 'rgba(255,255,255,.9)'
      s.text.split('\n').forEach((line, i) => {
        ctx.strokeText(line, s.x, s.y + i * s.size * 1.25)
        ctx.fillText(line, s.x, s.y + i * s.size * 1.25)
      })
      continue
    }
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
