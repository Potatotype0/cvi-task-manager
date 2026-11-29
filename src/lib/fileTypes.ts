import type { FileType } from './types'

/** File endings for each hand-in type (Revit, PDF, PowerPoint, Excel). */
const ENDINGS: Record<FileType, string[]> = {
  revit: ['.rvt', '.rfa', '.rte'],
  autocad: ['.dwg', '.dxf'],
  pdf: ['.pdf'],
  pptx: ['.ppt', '.pptx'],
  excel: ['.xls', '.xlsx', '.csv'],
  image: ['.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp'],
  video: ['.mp4', '.mov', '.m4v', '.avi', '.3gp'],
}
const EXTRA: Partial<Record<FileType, string[]>> = { pdf: ['application/pdf'], image: ['image/*'], video: ['video/*'] }

/** The `accept` filter for the file chooser; undefined = any file. */
export const acceptFor = (types: FileType[]) =>
  types.length ? types.flatMap((t) => [...ENDINGS[t], ...(EXTRA[t] ?? [])]).join(',') : undefined

export const fileMatches = (name: string, type: FileType) =>
  ENDINGS[type].some((e) => name.toLowerCase().endsWith(e))
