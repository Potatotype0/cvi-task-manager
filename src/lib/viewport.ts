/** Phones and folding phones: screen shape, the on-screen keyboard, and opening files the way iPhone allows. */
import { useSyncExternalStore } from 'react'

/** The opposite of the `md:` classes (tailwind.config.js): narrow, or a phone turned sideways. */
export const PHONE = '(max-width: 767.98px), (max-height: 479.98px)'
/** Too narrow for a table (an open Fold is wide enough). */
export const NARROW = '(max-width: 639.98px), (max-height: 479.98px)'

const matches = (q: string) => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches

/** Follows the screen live, so folding, unfolding and turning the phone switch the layout at once. */
export function useMedia(query: string) {
  return useSyncExternalStore((changed) => {
    const m = window.matchMedia(query)
    m.addEventListener('change', changed)
    return () => m.removeEventListener('change', changed)
  }, () => matches(query), () => false)
}
/** An open folding phone held upright: room for a list beside the open task. */
export const FOLD = '(min-width: 640px) and (max-width: 767.98px) and (min-height: 480px)'
export const useNarrow = () => useMedia(NARROW)
export const usePhone = () => useMedia(PHONE)
export const useFold = () => useMedia(FOLD)
export const isTouch = () => matches('(pointer: coarse)')

/**
 * The part of the screen the keyboard leaves free, as --vvh (height) and --vvt (top), and what it covers at the bottom, --kb.
 * iPhone and Android lay the keyboard over the page without telling CSS, so windows
 * sized with these keep their buttons above it.
 */
export function screenVars({ inner, height, top }: { inner: number; height: number; top: number }): Record<string, string | null> {
  const open = inner - height > 60
  // After the keyboard closes, iPhone (iOS 26) can keep reporting a small offset: only trust it while something covers the page.
  const offset = open ? Math.max(0, Math.round(top)) : 0
  return {
    '--vvh': `${Math.round(height)}px`, '--vvt': `${offset}px`, '--kb': `${open ? Math.max(0, Math.round(inner - height - offset)) : 0}px`,
    '--sab': open ? '0px' : null, // the keyboard covers the home bar; null: back to the stylesheet
  }
}

export function followKeyboard() {
  const v = window.visualViewport
  if (!v) return
  const set = () => {
    // Zoomed in with two fingers: the visible part is small, but nothing is covered.
    if (v.scale > 1.05) return
    const s = document.documentElement.style
    const vars = screenVars({ inner: window.innerHeight, height: v.height, top: v.offsetTop })
    for (const [k, x] of Object.entries(vars)) { if (x === null) s.removeProperty(k); else s.setProperty(k, x) }
    // The app fills the screen exactly; Safari can leave it pushed up after typing.
    if (vars['--kb'] === '0px' && window.scrollY > 0 && document.documentElement.scrollHeight <= window.innerHeight + 1) window.scrollTo(0, 0)
  }
  set()
  v.addEventListener('resize', set)
  v.addEventListener('scroll', set)
}

/** Safari keeps an ⓘ line open after a tap elsewhere (it never takes the focus away), and shows :active only when someone listens for touches. */
export function followTouch() {
  document.addEventListener('touchstart', (e) => {
    const on = document.activeElement
    if (on instanceof HTMLElement && on.dataset.tip !== undefined && !on.contains(e.target as Node)) on.blur()
  }, { passive: true })
}

/**
 * Open a file whose address must be fetched first. Safari blocks a new tab opened after a wait, so the
 * tab is opened at the tap and sent to the file when the address comes. A file sent as a download needs
 * no tab on a phone: the page stays where it is.
 */
export async function openFetched(getUrl: () => Promise<string>, download = false) {
  if (download) {
    const url = await getUrl()
    if (isTouch()) window.location.assign(url)
    else window.open(url, '_blank', 'noopener')
    return
  }
  const tab = window.open('', '_blank')
  try {
    const url = await getUrl()
    if (tab) { tab.opener = null; tab.location.replace(url) } else window.location.assign(url)
  } catch (e) { tab?.close(); throw e }
}
