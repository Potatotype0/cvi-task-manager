import { describe, expect, it, vi } from 'vitest'
import { undoable, UNDO_MS, type UndoNotice } from '@/components/UndoToast'

const capture = () => {
  const shown: UndoNotice[] = []
  return { shown, show: (n: UndoNotice) => { shown.push(n) } }
}

describe('undo bar', () => {
  it('runs the action, then offers undo for 10 seconds', async () => {
    const run = vi.fn(async () => {})
    const undo = vi.fn(async () => {})
    const { shown, show } = capture()
    await undoable('Moved to trash', run, undo, show)
    expect(run).toHaveBeenCalledOnce()
    expect(shown).toHaveLength(1)
    expect(shown[0].label).toBe('Moved to trash')
    expect(shown[0].duration).toBe(10_000)
    expect(UNDO_MS).toBe(10_000)
    expect(undo).not.toHaveBeenCalled()
  })
  it('runs undo when clicked within 10s', async () => {
    const undo = vi.fn(async () => {})
    const { shown, show } = capture()
    await undoable('Closed', async () => {}, undo, show)
    await shown[0].onUndo()
    expect(undo).toHaveBeenCalledOnce()
  })
  it('undo runs at most once', async () => {
    const undo = vi.fn(async () => {})
    const { shown, show } = capture()
    await undoable('Done', async () => {}, undo, show)
    await shown[0].onUndo()
    await shown[0].onUndo()
    expect(undo).toHaveBeenCalledOnce()
  })
  it('shows no undo when the action fails', async () => {
    const { shown, show } = capture()
    await expect(undoable('x', async () => { throw new Error('nope') }, async () => {}, show)).rejects.toThrow('nope')
    expect(shown).toHaveLength(0)
  })
})
