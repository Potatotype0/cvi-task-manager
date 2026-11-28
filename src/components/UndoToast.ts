/** How long the Undo bar stays after a big action. */
export const UNDO_MS = 10_000

export interface UndoNotice { label: string; duration: number; onUndo: () => Promise<void> }

// Loaded lazily so this module stays testable without a browser.
const sonnerNotice = (n: UndoNotice) => {
  void Promise.all([import('sonner'), import('@/i18n')]).then(([{ toast }, { default: i18n }]) => {
    toast(n.label, { duration: n.duration, action: { label: i18n.t('common.undo'), onClick: () => { void n.onUndo() } } })
  })
}

/**
 * Run a big action (close, pause, done, delete, approve…), then show an
 * Undo bar for 10 seconds. A failed action shows no Undo.
 */
export async function undoable(label: string, run: () => Promise<void>, undo: () => Promise<void>, show: (n: UndoNotice) => void = sonnerNotice) {
  await run()
  let used = false
  show({
    label,
    duration: UNDO_MS,
    onUndo: async () => {
      if (used) return
      used = true
      await undo()
    },
  })
}
