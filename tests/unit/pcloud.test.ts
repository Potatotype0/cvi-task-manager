import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The server calls go through Supabase; these tests only cover the parts that run in the page.
const invoke = vi.fn()
const rpc = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke }, rpc } }))

// A tiny localStorage / location so the module can run without a browser.
const store = new Map<string, string>()
beforeEach(() => {
  store.clear(); invoke.mockReset(); rpc.mockReset()
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) })
  vi.stubGlobal('location', { origin: 'https://app.example' })
})
afterEach(() => vi.unstubAllGlobals())

const load = () => import('@/lib/pcloud')

describe('pCloud paths', () => {
  it('turns a pCloud path into the P: drive path', async () => {
    const { toWinPath } = await load()
    expect(toWinPath('/Meow City/03 Design', 'P:')).toBe('P:\\Meow City\\03 Design')
    expect(toWinPath('/', 'P:')).toBe('P:\\')
  })
  it('builds the path from the top folder and the folders opened', async () => {
    const { joinWin } = await load()
    expect(joinWin('P:', [])).toBe('P:\\')
    expect(joinWin('P:', ['Meow City', '03 Design'])).toBe('P:\\Meow City\\03 Design')
    expect(joinWin('P:\\Projects\\', ['Meow City', 'Plan.rvt'])).toBe('P:\\Projects\\Meow City\\Plan.rvt')
    expect(joinWin('P:\\Projects', [])).toBe('P:\\Projects')
  })
  it('the drive letter can be changed and is tidied', async () => {
    const { getDrive, setDrive, toWinPath } = await load()
    expect(getDrive()).toBe('P:')
    setDrive('d')
    expect(toWinPath('/A')).toBe('D:\\A')
  })
  it('links a folder id to pCloud on the web', async () => {
    const { webUrl } = await load()
    expect(webUrl(123)).toBe('https://my.pcloud.com/#page=filemanager&folder=123')
  })
})

describe('file types', () => {
  it('knows the office formats', async () => {
    const { fileKind, isDrawing } = await load()
    expect(fileKind('RVT')).toBe('revit')
    expect(fileKind('dwg')).toBe('cad')
    expect(fileKind('blend')).toBe('3d')
    expect(fileKind('psd')).toBe('design')
    expect(fileKind('pptx')).toBe('slides')
    expect(fileKind('xlsx')).toBe('sheet')
    expect(fileKind('pdf')).toBe('pdf')
    expect(fileKind('zip')).toBe('archive')
    expect(fileKind('xyz')).toBe('other')
    expect(isDrawing('revit') && isDrawing('cad') && isDrawing('3d')).toBe(true)
    expect(isDrawing('pdf')).toBe(false)
  })
  it('reads the type and a short size', async () => {
    const { fileExt, fileSize } = await load()
    expect(fileExt('Tower.RVT')).toBe('rvt')
    expect(fileExt('README')).toBe('')
    expect(fileSize(500)).toBe('500 B')
    expect(fileSize(1536)).toBe('1.5 KB')
    expect(fileSize(52428800)).toBe('50 MB')
  })
})

describe('talking to the server', () => {
  it('browses through the pcloud function, never with a key of its own', async () => {
    invoke.mockResolvedValue({ data: { id: 5, folders: [], files: [] }, error: null })
    const { browse } = await load()
    await browse(5)
    expect(invoke).toHaveBeenCalledWith('swift-api', { body: { action: 'list', folderid: 5, fromRoot: false } })
    expect(store.size).toBe(0)
  })
  it('passes on the server word for an error', async () => {
    invoke.mockResolvedValue({ data: null, error: { context: { json: async () => ({ error: 'not-connected' }) } } })
    const { browse } = await load()
    await expect(browse()).rejects.toThrow('not-connected')
  })
  it('reads whether pCloud is connected', async () => {
    rpc.mockResolvedValue({ data: [{ connected: true, top_folder_id: '55', top_path: 'P:\\Projects', connected_at: null }], error: null })
    const { pcloudStatus } = await load()
    expect(await pcloudStatus()).toMatchObject({ connected: true, top_folder_id: 55, top_path: 'P:\\Projects' })
  })
})

describe('sorting files in the picker', () => {
  const files = [
    { name: 'b 10.dwg', size: 5, modified: '2026-12-01T00:00:00Z' },
    { name: 'b 2.rvt', size: 90, modified: '2026-12-09T00:00:00Z' },
    { name: 'a.pdf', size: 30, modified: null },
  ]
  it('by name, size and date, and flipped', async () => {
    const { sortFiles } = await load()
    expect(sortFiles(files, 'name').map((f) => f.name)).toEqual(['a.pdf', 'b 2.rvt', 'b 10.dwg'])
    expect(sortFiles(files, 'size').map((f) => f.size)).toEqual([90, 30, 5])
    expect(sortFiles(files, 'date').map((f) => f.name)).toEqual(['b 2.rvt', 'b 10.dwg', 'a.pdf'])
    expect(sortFiles(files, 'size', true).map((f) => f.size)).toEqual([5, 30, 90])
  })
})
