import { useSyncExternalStore } from 'react'

/**
 * The current minute (ms), re-rendering when it changes, so a task turns late on an open
 * page the moment its deadline passes. One shared timer for the whole app.
 */
const MINUTE = 60_000
const minuteNow = () => Math.floor(Date.now() / MINUTE) * MINUTE
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined

function subscribe(fn: () => void) {
  listeners.add(fn)
  timer ??= setInterval(() => listeners.forEach((l) => l()), 10_000)
  return () => {
    listeners.delete(fn)
    if (!listeners.size && timer) { clearInterval(timer); timer = undefined }
  }
}

export const useNow = () => useSyncExternalStore(subscribe, minuteNow)
