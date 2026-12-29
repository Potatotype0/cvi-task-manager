/**
 * The part of the new-task window a draft has no column for, kept in task_drafts.form (0055), so a draft
 * opens in the normal window as it was left. Pure, so tests can load it.
 */
import type { Step } from '@/features/tasks/checklistLogic'
import type { PickedFile } from '@/features/tasks/pcloudFilesApi'
import type { FileType, TaskDraft } from '@/lib/types'

export interface FormExtras {
  subject: string; start: string | null
  folder: string; folderId: number | null; folderTyped: boolean
  files: PickedFile[]; split: boolean; parts: Record<string, string>; steps: Step[]; fileTypes: FileType[]
  /** A note the draft came with (from a list): it becomes the task's description. */
  note: string | null
}
export type DraftForm = Partial<FormExtras>

const EMPTY: FormExtras = { subject: '', start: null, folder: '', folderId: null, folderTyped: false, files: [], split: false, parts: {}, steps: [], fileTypes: [], note: null }

/** Only what was filled in. A folder that is just the project's is left out: it is read again on opening. */
export function packForm(f: FormExtras): DraftForm {
  const kept = f.folderTyped ? f : { ...f, folder: '', folderId: null }
  return Object.fromEntries(Object.entries(kept).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(EMPTY[k as keyof FormExtras])))
}

/** What to fill the window with. A draft without a form came from a list, or is from before 0055. */
export const formOf = (d: Pick<TaskDraft, 'notes' | 'form'>): FormExtras =>
  d.form ? { ...EMPTY, ...d.form } : { ...EMPTY, note: d.notes?.trim() || null }

/** Holds something that only creating it from its window carries to the task (publishing from the list does not). */
export const needsWindow = (d: Pick<TaskDraft, 'form'>) => Object.keys(d.form ?? {}).some((k) => k !== 'note')

/** "Ground Floor · Walls": the same title publish_drafts gives (0036). */
export const draftTitle = (d: Pick<TaskDraft, 'section' | 'sub_section'>, title: string) =>
  [d.sub_section?.trim() || d.section?.trim(), title].filter(Boolean).join(' · ')

/** The note as a task description, as publish_drafts writes it. */
export const noteDoc = (note: string | null) =>
  note ? { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: note }] }] } : null
