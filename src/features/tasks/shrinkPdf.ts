/**
 * PDFs are shrunk on the person's device before upload (owner's call 2026-12-21: losing
 * selectable text is fine). Two steps, both lazy-loaded so they cost nothing until a PDF is picked:
 *  1. re-save clean with pdf-lib (lossless, usually a little smaller);
 *  2. if still big, draw every page as a JPEG at 150 DPI and rebuild the PDF.
 * Anything that fails, or does not come out clearly smaller, keeps the original file.
 */
export const PDF_SKIP_UNDER = 1024 * 1024
export const PDF_RASTER_OVER = 3 * 1024 * 1024
export const PDF_DPI = 150
export const PDF_JPEG_QUALITY = 0.78
/** Longest side of a drawn page in pixels: protects phones from running out of memory. */
export const PDF_MAX_PX = 2600
/** Rasterising must save at least this share, otherwise the clean copy is kept. */
export const PDF_MIN_SAVING = 0.25

export const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)

/** Pixel scale for a page of the given size in points (1/72 inch). */
export function pageScale(widthPt: number, heightPt: number) {
  const want = PDF_DPI / 72
  const cap = PDF_MAX_PX / Math.max(widthPt, heightPt)
  return Math.min(want, cap)
}

async function cleanCopy(file: File): Promise<Blob | null> {
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true, updateMetadata: false })
  const bytes = await doc.save({ useObjectStreams: true })
  return new Blob([bytes as BlobPart], { type: 'application/pdf' })
}

async function rasterCopy(file: File): Promise<Blob | null> {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const { PDFDocument } = await import('pdf-lib')
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const src = await task.promise
  const out = await PDFDocument.create()
  const canvas = document.createElement('canvas')
  try {
    for (let i = 1; i <= src.numPages; i++) {
      const page = await src.getPage(i)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: pageScale(base.width, base.height) })
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas, canvasContext: ctx, viewport }).promise
      const jpg = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', PDF_JPEG_QUALITY))
      if (!jpg) return null
      const img = await out.embedJpg(new Uint8Array(await jpg.arrayBuffer()))
      const p = out.addPage([base.width, base.height]) // keep the original paper size
      p.drawImage(img, { x: 0, y: 0, width: base.width, height: base.height })
      page.cleanup()
    }
  } finally {
    canvas.width = canvas.height = 0
    await task.destroy()
  }
  return new Blob([(await out.save({ useObjectStreams: true })) as BlobPart], { type: 'application/pdf' })
}

/** Smaller PDF, or the same file back when shrinking is not worth it or goes wrong. */
export async function shrinkPdf(file: File): Promise<File> {
  if (!isPdf(file) || file.size < PDF_SKIP_UNDER) return file
  let best: Blob = file
  try {
    const clean = await cleanCopy(file)
    if (clean && clean.size < best.size) best = clean
  } catch { /* keep the original */ }
  if (best.size > PDF_RASTER_OVER) {
    try {
      const raster = await rasterCopy(file)
      if (raster && raster.size <= best.size * (1 - PDF_MIN_SAVING)) best = raster
    } catch { /* keep what we have */ }
  }
  return best === file ? file : new File([best], file.name, { type: 'application/pdf' })
}
