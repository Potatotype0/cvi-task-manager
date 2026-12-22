/**
 * Projects in the order of their number (001, 002 … 115), up or down, and search by number, code,
 * name or client. Used by every place that lists or picks a project, so they all agree.
 */
import { useSyncExternalStore } from 'react'
import { norm } from '@/features/tasks/parseQuickAdd'

export type Dir = 'asc' | 'desc'
interface Coded { name: string; code: string | null }

/** "115-RES-TAE" is project 115. Null when the code does not start with a number. */
export function projectNumber(code: string | null | undefined): number | null {
  const m = /^\s*(\d+)/.exec(code ?? '')
  return m ? Number(m[1]) : null
}

/** By number; the same number by code, then name. Projects without a number are always last. */
export function sortProjects<T extends Coded>(list: T[], dir: Dir): T[] {
  const up = dir === 'asc' ? 1 : -1
  return [...list].sort((a, b) => {
    const x = projectNumber(a.code), y = projectNumber(b.code)
    if (x === null || y === null) return x === y ? a.name.localeCompare(b.name) : x === null ? 1 : -1
    return (x - y) * up || (a.code ?? '').localeCompare(b.code ?? '') || a.name.localeCompare(b.name)
  })
}

const latin = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))

/**
 * Every typed word must be somewhere in the code, name or client, in any order.
 * A typed number puts the project with exactly that number first ("42" → 042 before 142).
 */
export function findProjects<T extends Coded & { client_name?: string | null }>(list: T[], query: string): T[] {
  const q = norm(latin(query)).trim()
  if (!q) return list
  const words = q.split(/\s+/)
  const hits = list.filter((p) => {
    const text = norm(latin(`${p.code ?? ''} ${p.name} ${p.client_name ?? ''}`))
    return words.every((w) => text.includes(w))
  })
  if (!/^\d+$/.test(q)) return hits
  const exact = (p: T) => projectNumber(p.code) === Number(q)
  return [...hits.filter(exact), ...hits.filter((p) => !exact(p))]
}

// The chosen direction is remembered on this device and shared by every list on screen.
const KEY = 'cvi.projectDir'
const listeners = new Set<() => void>()
let dir: Dir = (() => { try { return localStorage.getItem(KEY) === 'desc' ? 'desc' : 'asc' } catch { return 'asc' } })()

export function useProjectDir(): [Dir, () => void] {
  const value = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, () => dir)
  const flip = () => {
    dir = dir === 'asc' ? 'desc' : 'asc'
    try { localStorage.setItem(KEY, dir) } catch { /* private mode */ }
    listeners.forEach((f) => f())
  }
  return [value, flip]
}
