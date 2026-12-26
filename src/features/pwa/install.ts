/**
 * Installing the app on a phone. Android offers it once, early, as an event: it is kept here until someone
 * taps our button, and can be used only once. iPhone never offers it to a site, so there it is steps to follow.
 */
import { useSyncExternalStore } from 'react'
import { installWay } from './installGuide'
import { isInstalled, isIOS } from './push'

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

export const isAndroid = () => /Android/i.test(navigator.userAgent)

let offer: InstallEvent | null = null
let installed = false
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((f) => f())

/** Must run before the app draws: the offer can come while it is still loading. */
export function watchInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    // On a computer the browser's own button in the address bar stays as it is.
    if (!isAndroid()) return
    e.preventDefault()
    offer = e as InstallEvent
    changed()
  })
  window.addEventListener('appinstalled', () => { offer = null; installed = true; changed() })
}

const now = () => (installed ? null : installWay({ standalone: isInstalled(), ios: isIOS(), android: isAndroid(), canAsk: !!offer }))

/** How this phone can install the app, or null when there is nothing to offer. */
export const useInstallWay = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, now, () => null)

/** Must run from a tap. True when the person said yes. */
export async function askInstall() {
  const e = offer
  if (!e) return false
  offer = null
  await e.prompt()
  const { outcome } = await e.userChoice
  changed()
  return outcome === 'accepted'
}
