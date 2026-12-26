/**
 * New versions reach phones by themselves. A phone keeps the app in memory for days, and coming back to it
 * does not load the page again, so it went on showing an old version. Whenever the app comes to the front it
 * asks which version the site has now, and reloads if it differs: at once when nothing is being written,
 * sent or read in a window, or else with a button to do it when ready.
 */
import type { QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import i18n from '@/i18n'

/** The main file named in a page: its name changes with every version. */
export const bundleOf = (html: string) => /assets\/index-[\w-]+\.js/.exec(html)?.[0] ?? null

const GAP = 60_000
const EVERY = 15 * 60_000
const RETRY = 20_000
const TRIED = 'cvi-update-tried'

/** Is someone in the middle of something a reload would lose? */
function busy(qc: QueryClient) {
  const el = document.activeElement as HTMLElement | null
  return qc.isMutating() > 0 || !!document.querySelector('[role="dialog"]')
    || !!el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)
    || [...document.querySelectorAll('textarea')].some((x) => x.value.trim() !== '')
}

export function watchForUpdates(qc: QueryClient) {
  const mine = bundleOf([...document.scripts].map((s) => s.src).join(' '))
  if (!mine) return // the development server
  let last = 0
  const reload = (next: string) => {
    // Once per version: if the site still hands out the old page, do not reload round and round.
    try {
      if (sessionStorage.getItem(TRIED) === next) return
      sessionStorage.setItem(TRIED, next)
    } catch { return }
    window.location.reload()
  }
  const check = async () => {
    if (document.visibilityState !== 'visible' || !navigator.onLine || Date.now() - last < GAP) return
    last = Date.now()
    const next = await fetch('./', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then(bundleOf).catch(() => null)
    if (!next || next === mine) return
    // While a version is being put on the site, its page can arrive some seconds before its files (seen
    // 2026-12-26): reloading then would show an empty screen. Wait until the main file itself is there.
    const there = await fetch(`./${next}`, { method: 'HEAD', cache: 'no-store' }).then((r) => r.ok && /javascript/.test(r.headers.get('content-type') ?? '')).catch(() => false)
    if (!there) { setTimeout(() => { last = 0; void check() }, RETRY); return }
    if (!busy(qc)) { reload(next); return }
    toast(i18n.t('update.ready'), { id: 'update', duration: Infinity, action: { label: i18n.t('update.now'), onClick: () => window.location.reload() } })
  }
  document.addEventListener('visibilitychange', () => void check())
  window.addEventListener('focus', () => void check())
  window.addEventListener('online', () => void check())
  setInterval(() => void check(), EVERY)
}

/** When this version was built, e.g. "26 Dec, 14:05": tells two phones apart. */
declare const __BUILT__: string | undefined
export const builtAt = typeof __BUILT__ === 'string' ? __BUILT__ : null
