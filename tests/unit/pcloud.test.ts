import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A tiny localStorage / location so the module can run without a browser.
const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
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

describe('listing folders', () => {
  const session = JSON.stringify({ token: 'tok', host: 'eapi.pcloud.com' })

  it('lists folders then files, sorted, from the host pCloud gave', async () => {
    store.set('cvi-pcloud', session)
    const fetchMock = vi.fn(async () => ({ json: async () => ({ result: 0, metadata: { folderid: 0, path: '/', contents: [
      { isfolder: true, folderid: 12, name: 'B 10', path: '/B 10' },
      { isfolder: false, fileid: 5, name: 'Plan.RVT', size: 52428800, modified: 'Wed, 09 Dec 2026 10:00:00 +0000' },
      { isfolder: false, fileid: 6, name: 'A.dwg', size: 2048 },
      { isfolder: true, folderid: 11, name: 'B 2' },
    ] } }) }))
    vi.stubGlobal('fetch', fetchMock)
    const { listFolders } = await load()
    const r = await listFolders(0)
    expect(r.folders.map((f) => f.name)).toEqual(['B 2', 'B 10'])
    expect(r.folders[0].path).toBe('/B 2')
    expect(r.files.map((f) => [f.name, f.ext])).toEqual([['A.dwg', 'dwg'], ['Plan.RVT', 'rvt']])
    expect(r.files[1].modified).toBe('2026-12-09T10:00:00.000Z')
    const url = (fetchMock.mock.calls[0] as unknown as [string])[0]
    expect(url).toContain('https://eapi.pcloud.com/listfolder?access_token=tok&folderid=0')
    expect(url).not.toContain('nofiles')
  })
  it('an expired token signs the person out', async () => {
    store.set('cvi-pcloud', session)
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ result: 2094, error: 'Invalid access_token' }) })))
    const { listFolders, getSession } = await load()
    await expect(listFolders(0)).rejects.toThrow('not-connected')
    expect(getSession()).toBeNull()
  })
  it('asks to connect when there is no token', async () => {
    const { listFolders } = await load()
    await expect(listFolders(0)).rejects.toThrow('not-connected')
  })
})

describe('file details', () => {
  it('reads the type and a short size', async () => {
    const { fileExt, fileSize } = await load()
    expect(fileExt('Tower.RVT')).toBe('rvt')
    expect(fileExt('README')).toBe('')
    expect(fileSize(500)).toBe('500 B')
    expect(fileSize(1536)).toBe('1.5 KB')
    expect(fileSize(52428800)).toBe('50 MB')
  })
})
