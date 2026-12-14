/** Photos from phone cameras are shrunk before upload; the free plan has 1 GB of files. */
export const MAX_SIDE = 2000
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

export function fitWithin(width: number, height: number, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/** JPEG at most 2000 px on the longest side. Non-images and failures return the file unchanged. */
export async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file
  try {
    const bitmap = await createImageBitmap(file)
    const { width, height } = fitWithin(bitmap.width, bitmap.height)
    if (width === bitmap.width && file.size < 1.5 * 1024 * 1024) return file
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

/** Shrink photos, then refuse anything still over 10 MB (link big drawings instead). */
export async function prepareUpload(file: File): Promise<File> {
  const ready = await shrinkImage(file)
  if (ready.size > MAX_UPLOAD_BYTES) throw new Error('FILE_TOO_BIG')
  return ready
}

/**
 * Keep the files that can be uploaded; name the others right away instead of failing later.
 * Photos are let through (they are shrunk first); anything else over 10 MB is refused.
 */
export function keepUploadable(files: File[], onRefused: (names: string[]) => void): File[] {
  const big = files.filter((f) => !f.type.startsWith('image/') && f.size > MAX_UPLOAD_BYTES)
  if (big.length) onRefused(big.map((f) => f.name))
  return files.filter((f) => !big.includes(f))
}
