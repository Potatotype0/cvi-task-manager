import { afterEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error a plain JS file without types
import tailwind from '../../tailwind.config.js'
import { NARROW, openFetched, PHONE } from '@/lib/viewport'

const browser = (touch: boolean, popup = true) => {
  const tab = { opener: {}, location: { replace: vi.fn() }, close: vi.fn() }
  const w = { matchMedia: () => ({ matches: touch }), open: vi.fn(() => (popup ? tab : null)), location: { assign: vi.fn() } }
  vi.stubGlobal('window', w)
  return { w, tab }
}
afterEach(() => vi.unstubAllGlobals())

describe('opening a file whose address is fetched first', () => {
  it('opens the tab at the tap, before the wait (Safari blocks it after)', async () => {
    const { w, tab } = browser(true)
    await openFetched(async () => { expect(w.open).toHaveBeenCalledTimes(1); return 'https://f/x.pdf' })
    expect(tab.location.replace).toHaveBeenCalledWith('https://f/x.pdf')
  })
  it('a download on a phone needs no new tab', async () => {
    const { w } = browser(true)
    await openFetched(async () => 'https://f/x.dwg', true)
    expect(w.open).not.toHaveBeenCalled()
    expect(w.location.assign).toHaveBeenCalledWith('https://f/x.dwg')
  })
  it('a blocked tab still opens the file, and a failed fetch leaves no empty tab', async () => {
    const a = browser(true, false)
    await openFetched(async () => 'https://f/y')
    expect(a.w.location.assign).toHaveBeenCalledWith('https://f/y')
    const b = browser(false)
    await expect(openFetched(async () => { throw new Error('gone') })).rejects.toThrow('gone')
    expect(b.tab.close).toHaveBeenCalled()
  })
})

it('the phone rules in code are the opposite of the md: and wide: classes', () => {
  const s = (tailwind as any).theme.screens
  expect(s.md.raw).toBe('(min-width: 768px) and (min-height: 480px)')
  expect(PHONE).toBe('(max-width: 767.98px), (max-height: 479.98px)')
  expect(s.wide.raw).toBe('(min-width: 640px) and (min-height: 480px)')
  expect(NARROW).toBe('(max-width: 639.98px), (max-height: 479.98px)')
})
