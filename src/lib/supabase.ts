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
export { errorKey } from './errors'
