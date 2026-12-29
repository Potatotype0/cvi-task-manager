/**
 * A task that was written but never given goes to المسودات (owner's call, 2026-12-29).
 *
 * What is typed is kept on the device while it is typed, because a page that is closed (above all on a
 * phone) gets no chance to send anything. Leaving the form moves it to the drafts at once; after a closed
 * page it moves the next time the app opens. Each row carries its draft's id from the start, so sending
 * it twice never makes two drafts.
 */
import type { TaskDraft } from '@/lib/types'

export type UnsentRow = Partial<Omit<TaskDraft, 'created_by' | 'created_at'>> & { id: string; title: string }
/** files: the form also held files from the device, which a draft cannot keep. edit: the rows are drafts that were opened, to change in place. */
export interface Unsent { rows: UnsentRow[]; files: boolean; edit?: boolean }
type Save = (rows: UnsentRow[], edit: boolean) => Promise<unknown>

const PREFIX = 'cvi-unsent:'
const keyOf = (user: string, form: string) => `${PREFIX}${user}:${form}`

export function put(user: string, form: string, work: Unsent) {
  try { localStorage.setItem(keyOf(user, form), JSON.stringify(work)) } catch { /* full or private mode */ }
}
export function drop(user: string, form: string) {
  try { localStorage.removeItem(keyOf(user, form)) } catch { /* private mode */ }
}
export function list(user: string) {
  const out: { form: string; work: Unsent }[] = []
  try {
    const start = keyOf(user, '')
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith(start)) continue
      try {
        const work = JSON.parse(localStorage.getItem(key) ?? '') as Unsent
        if (Array.isArray(work?.rows) && work.rows.length) out.push({ form: key.slice(start.length), work })
      } catch { /* not ours to read */ }
    }
  } catch { /* private mode */ }
  return out
}

// ---------- A form that is still open, here or in another tab ----------
const open = new Set<string>()
const locks = () => (typeof navigator === 'undefined' ? undefined : navigator.locks)

/** The browser frees the lock by itself when the tab closes, however it closes. */
export function hold(form: string) {
  open.add(form)
  let free = () => {}
  const until = new Promise<void>((r) => { free = r })
  void locks()?.request(PREFIX + form, () => until).catch(() => {})
  return () => { open.delete(form); free() }
}
async function ifClosed(form: string, run: () => Promise<boolean>) {
  if (open.has(form)) return false
  const l = locks()
  return l ? l.request(PREFIX + form, { ifAvailable: true }, async (got) => (got ? run() : false)) : run()
}

// ---------- To the drafts ----------
const moving = new Set<string>()

/** True once it is in the drafts. False: it stays on the device for the next try. */
export async function moveToDrafts(user: string, form: string, work: Unsent, save: Save) {
  if (moving.has(form)) return false
  moving.add(form)
  put(user, form, work)
  try {
    try { await save(work.rows, !!work.edit) } catch (e) {
      // Its project or company was deleted meanwhile: the task itself is still wanted.
      if ((e as { code?: string } | null)?.code !== '23503') return false
      await save(work.rows.map((r) => ({ ...r, project_id: null, company_id: null })), !!work.edit)
    }
    drop(user, form)
    return true
  } catch { return false } finally { moving.delete(form) }
}

/** Everything left behind by a page that was closed, or written with no signal. */
export async function recover(user: string, save: Save) {
  let moved = 0
  let files = false
  for (const { form, work } of list(user)) {
    if (await ifClosed(form, () => moveToDrafts(user, form, work, save))) { moved += work.rows.length; files ||= work.files }
  }
  return { moved, files }
}

/** A draft has no subject and no checklist: they go to its note, so nothing typed is lost. */
export function unsentNotes(names: { subject: string; steps: string }, subject: string, steps: string[]) {
  const list = [...new Set(steps.map((s) => s.trim()).filter(Boolean))]
  return [subject.trim() && `${names.subject}: ${subject.trim()}`, list.length && `${names.steps}: ${list.join('، ')}`].filter(Boolean).join(' · ') || null
}
