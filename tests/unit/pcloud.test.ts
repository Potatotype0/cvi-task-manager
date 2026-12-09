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

  it('lists only folders, sorted, from the host pCloud gave', async () => {
    store.set('cvi-pcloud', session)
    const fetchMock = vi.fn(async () => ({ json: async () => ({ result: 0, metadata: { folderid: 0, path: '/', contents: [
      { isfolder: true, folderid: 12, name: 'B 10', path: '/B 10' },
      { isfolder: false, fileid: 5, name: 'x.pdf' },
      { isfolder: true, folderid: 11, name: 'B 2' },
    ] } }) }))
    vi.stubGlobal('fetch', fetchMock)
    const { listFolders } = await load()
    const r = await listFolders(0)
    expect(r.folders.map((f) => f.name)).toEqual(['B 2', 'B 10'])
    expect(r.folders[0].path).toBe('/B 2')
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toContain('https://eapi.pcloud.com/listfolder?access_token=tok&folderid=0&nofiles=1')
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
