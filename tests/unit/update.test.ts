import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const said = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: said }))
vi.mock('@/i18n', () => ({ default: { t: (k: string) => k } }))
import { bundleOf, watchForUpdates } from '@/features/pwa/update'

const page = (v: string) => `<script type="module" crossorigin src="./assets/index-${v}.js"></script>`
let on: Record<string, () => void>, reload: ReturnType<typeof vi.fn>, dialog: object | null, site: string, clock: number
const store = new Map<string, string>()
const comeBack = async () => { clock += 120_000; on.visibilitychange(); await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0)) }

beforeEach(() => {
  on = {}; reload = vi.fn(); dialog = null; site = 'old1'; clock = 1e12; store.clear(); said.mockClear()
  vi.spyOn(Date, 'now').mockImplementation(() => clock)
  vi.stubGlobal('document', { scripts: [{ src: 'https://x/assets/index-old1.js' }], visibilityState: 'visible', activeElement: null,
    querySelector: () => dialog, querySelectorAll: () => [], addEventListener: (k: string, f: () => void) => { on[k] = f } })
  vi.stubGlobal('window', { addEventListener: () => {}, location: { reload } })
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) })
  vi.stubGlobal('setInterval', () => 0)
  vi.stubGlobal('fetch', async () => new Response(page(site)))
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('reads the version from the page', () => {
  expect(bundleOf(page('B2Ld_x-j'))).toBe('assets/index-B2Ld_x-j.js')
  expect(bundleOf('<html></html>')).toBeNull()
})
it('coming back to the app loads a new version, and leaves the same one alone', async () => {
  watchForUpdates(new QueryClient())
  await comeBack(); expect(reload).not.toHaveBeenCalled()
  site = 'new2'; await comeBack(); expect(reload).toHaveBeenCalledTimes(1)
})
it('never reloads round and round for the same version', async () => {
  watchForUpdates(new QueryClient()); site = 'new2'
  await comeBack(); await comeBack(); await comeBack()
  expect(reload).toHaveBeenCalledTimes(1)
})
it('with a window open it asks instead, so nothing typed is lost', async () => {
  watchForUpdates(new QueryClient()); site = 'new2'; dialog = {}
  await comeBack()
  expect(reload).not.toHaveBeenCalled()
  expect(said).toHaveBeenCalledWith('update.ready', expect.objectContaining({ duration: Infinity }))
  dialog = null; await comeBack(); expect(reload).toHaveBeenCalledTimes(1)
})
it('a failed check changes nothing', async () => {
  watchForUpdates(new QueryClient())
  vi.stubGlobal('fetch', async () => { throw new Error('offline') })
  await comeBack(); expect(reload).not.toHaveBeenCalled()
})
