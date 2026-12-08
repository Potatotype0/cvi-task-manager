import { useSyncExternalStore } from 'react'
import { isManagerRole } from '@/lib/permissions'
import type { Profile, Project } from '@/lib/types'

/** Projects a person starred for the sidebar. Kept on this device only. */
const KEY = 'cvi-pinned-projects'
const listeners = new Set<() => void>()

function read(): string[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[] } catch { return [] }
}
let cache = read()

export function togglePin(id: string) {
  cache = cache.includes(id) ? cache.filter((x) => x !== id) : [...cache, id]
  try { localStorage.setItem(KEY, JSON.stringify(cache)) } catch { /* private mode */ }
  listeners.forEach((l) => l())
}

export function usePins() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => cache)
}

/** "Mine" for a manager: projects they run, plus ones they pinned. Members see only theirs anyway. */
export function isMine(me: Profile, p: Project, pins: string[]) {
  return !isManagerRole(me) || p.lead_id === me.id || pins.includes(p.id)
}
