import { describe, expect, it } from 'vitest'
import { insideTop, toListing } from '../../supabase/functions/_shared/pcloudCore'

describe('pCloud listing for the app', () => {
  it('folders then files, sorted, with type and date', () => {
    const l = toListing({ isfolder: true, folderid: 10, name: 'Meow City', parentfolderid: 0, contents: [
      { isfolder: false, fileid: 5, name: 'Plan.RVT', size: 900, modified: 'Wed, 09 Dec 2026 10:00:00 +0000' },
      { isfolder: true, folderid: 12, name: 'B 10' },
      { isfolder: true, folderid: 11, name: 'B 2' },
      { isfolder: false, fileid: 6, name: 'a.blend' },
    ] })
    expect(l.folders.map((f) => f.name)).toEqual(['B 2', 'B 10'])
    expect(l.files.map((f) => [f.name, f.ext])).toEqual([['a.blend', 'blend'], ['Plan.RVT', 'rvt']])
    expect(l.files[1].modified).toBe('2026-12-09T10:00:00.000Z')
    expect(l.parentId).toBe(0)
  })
})

describe('staying inside the top folder', () => {
  // 0 ─ 1 (Projects) ─ 2 (Meow) ─ 3 (Design);  0 ─ 9 (Accounts)
  const parent: Record<number, number | null> = { 1: 0, 2: 1, 3: 2, 9: 0, 0: null }
  const parentOf = async (id: number) => parent[id] ?? null

  it('the whole pCloud allows everything', async () => {
    expect(await insideTop(9, 0, parentOf)).toBe(true)
  })
  it('the top itself and anything under it', async () => {
    expect(await insideTop(1, 1, parentOf)).toBe(true)
    expect(await insideTop(3, 1, parentOf)).toBe(true)
  })
  it('a folder beside or above the top is refused', async () => {
    expect(await insideTop(9, 1, parentOf)).toBe(false)
    expect(await insideTop(0, 1, parentOf)).toBe(false)
  })
})

describe('the Edge Function carries the same core', () => {
  it('index.ts has an exact copy of _shared/pcloudCore.ts (one file to paste in the dashboard)', async () => {
    const { readFileSync } = await import('node:fs')
    const norm = (s: string) => s.replace(/\r\n/g, '\n')
    const core = norm(readFileSync('supabase/functions/_shared/pcloudCore.ts', 'utf8')).split('\n')
      .filter((l) => !l.startsWith('// pCloud helpers shared')).join('\n').trim()
    const fn = norm(readFileSync('supabase/functions/pcloud/index.ts', 'utf8'))
    const copy = fn.split('kept in step by\n')[1]?.split('\n').slice(1).join('\n').split('// ── end of core ──')[0].trim()
    expect(copy).toBe(core)
  })
})


describe('the copy of the tree', () => {
  it('flattens a recursive listing with paths from the given folder', async () => {
    const { flattenTree } = await import('../../supabase/functions/_shared/pcloudCore')
    const rows = flattenTree({ isfolder: true, folderid: 1, name: 'Projects', contents: [
      { isfolder: true, folderid: 2, name: 'Meow City', contents: [
        { isfolder: false, fileid: 100, name: 'Plan.RVT', size: 5, modified: 'Wed, 09 Dec 2026 10:00:00 +0000' },
      ] } as never,
      { isfolder: false, fileid: 101, name: 'Brief.pdf' },
    ] }, '/Projects')
    expect(rows.map((r) => [r.kind, r.item_id, r.parent_id, r.path, r.ext])).toEqual([
      ['folder', 2, 1, '/Projects/Meow City', ''],
      ['file', 100, 2, '/Projects/Meow City/Plan.RVT', 'rvt'],
      ['file', 101, 1, '/Projects/Brief.pdf', 'pdf'],
    ])
    expect(rows[1].modified).toBe('2026-12-09T10:00:00.000Z')
  })
  it('from the root the paths start with a single slash', async () => {
    const { childPath, flattenTree } = await import('../../supabase/functions/_shared/pcloudCore')
    expect(childPath('/', 'A')).toBe('/A')
    expect(flattenTree({ isfolder: true, folderid: 0, name: '/', contents: [{ isfolder: true, folderid: 5, name: 'A' }] }, '/')[0].path).toBe('/A')
  })
  it('inside the top folder, and not a folder that merely starts the same', async () => {
    const { withinTop } = await import('../../supabase/functions/_shared/pcloudCore')
    expect(withinTop('/Projects', '/Projects')).toBe(true)
    expect(withinTop('/Projects/Meow', '/Projects')).toBe(true)
    expect(withinTop('/Projects-old', '/Projects')).toBe(false)
    expect(withinTop('/Accounts', '/')).toBe(true)
  })
})
