import type { NewTaskDefaults } from './NewTaskDialog'

/** Open the app-wide New task form from anywhere, with things already filled in. */
const EVENT = 'cvi:new-task'

export function openNewTask(defaults: NewTaskDefaults = {}) {
  window.dispatchEvent(new CustomEvent<NewTaskDefaults>(EVENT, { detail: defaults }))
}

export function onOpenNewTask(cb: (d: NewTaskDefaults) => void) {
  const h = (e: Event) => cb((e as CustomEvent<NewTaskDefaults>).detail ?? {})
  window.addEventListener(EVENT, h)
  return () => window.removeEventListener(EVENT, h)
}
