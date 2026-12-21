import { isPdf, shrinkPdf } from './shrinkPdf'

/**
 * Photos from phone cameras are shrunk before upload; the free plan has 1 GB of files.
 * 1600 px at 78% quality (owner's call 2026-12-15): a 12 MP phone photo goes from ~4-6 MB
 * to ~300 KB and site details stay readable when zoomed on a phone.
 */
export const MAX_SIDE = 1600
export const QUALITY = 0.78
/** Photos already this small and within MAX_SIDE are kept as they are. */
export const KEEP_UNDER_BYTES = 400 * 1024
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

export function fitWithin(width: number, height: number, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/** JPEG at most MAX_SIDE px on the longest side. Non-images and failures return the file unchanged. */
export async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file
  try {
    const bitmap = await createImageBitmap(file)
    const { width, height } = fitWithin(bitmap.width, bitmap.height)
    if (width === bitmap.width && file.size < KEEP_UNDER_BYTES) return file
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff' // a see-through PNG would turn black as JPEG
    ctx.fillRect(0, 0, width, height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', QUALITY))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

/** Shrink photos and PDFs, then refuse anything still over 10 MB (link big drawings instead). */
export async function prepareUpload(file: File): Promise<File> {
  const ready = isPdf(file) ? await shrinkPdf(file) : await shrinkImage(file)
  if (ready.size > MAX_UPLOAD_BYTES) throw new Error('FILE_TOO_BIG')
  return ready
}

/**
 * Keep the files that can be uploaded; name the others right away instead of failing later.
 * Photos and PDFs are let through (they are shrunk first); anything else over 10 MB is refused.
 */
export function keepUploadable(files: File[], onRefused: (names: string[]) => void): File[] {
  const big = files.filter((f) => !f.type.startsWith('image/') && !isPdf(f) && f.size > MAX_UPLOAD_BYTES)
  if (big.length) onRefused(big.map((f) => f.name))
  return files.filter((f) => !big.includes(f))
}
