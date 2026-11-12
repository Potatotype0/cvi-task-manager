import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string
const key = import.meta.env.VITE_SUPABASE_KEY as string

export const supabaseConfigured = Boolean(url && key)

export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  auth: { storageKey: 'cvi-tasks-v3' },
})

// Second client so the admin can create an account without being signed out.
export const signupClient = createClient(url || 'http://localhost', key || 'missing', {
  auth: { persistSession: false, autoRefreshToken: false, storageKey: 'cvi-tasks-signup' },
})

export const FILES_BUCKET = 'task-files'

export const emailOf = (username: string) =>
  `${username.trim().toLowerCase().split('@')[0]}@cvi-tasks.local`

export const cleanUsername = (s: string) =>
  s.trim().toLowerCase().replace(/\s+/g, '.').replace(/[^a-z0-9._-]/g, '')

/** Readable company-issued password, e.g. "gold-4821". */
export function makePassword() {
  const words = ['gold', 'plan', 'site', 'grid', 'arch', 'beam', 'line', 'roof', 'wall', 'door', 'axis', 'tile']
  const w = words[Math.floor(Math.random() * words.length)]
  const n = String(Math.floor(1000 + Math.random() * 9000))
  return `${w}-${n}`
}

/** Database error codes raised by our rules, mapped to translation keys. */
export function errorKey(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e)
  if (msg.includes('CHECKLIST_INCOMPLETE')) return 'errors.checklist'
  if (msg.includes('NEEDS_APPROVAL')) return 'errors.needsApproval'
  if (msg.includes('COMMENT_REQUIRED')) return 'errors.commentRequired'
  if (msg.includes('not invited')) return 'errors.notInvited'
  if (msg.includes('Invalid login')) return 'errors.badLogin'
  if (msg.includes('row-level security') || msg.includes('Only the')) return 'errors.notAllowed'
  if (msg.includes('Failed to fetch')) return 'errors.offline'
  return 'errors.generic'
}
