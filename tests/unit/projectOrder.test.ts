import { describe, expect, it } from 'vitest'
import { findProjects, projectNumber, sortProjects } from '@/features/projects/projectOrder'

const p = (code: string | null, name: string, client_name: string | null = null) => ({ code, name, client_name })
const LIST = [
  p('115-RES-TAE', 'Test App'), p('042-RES-X', '103-10 X 30'), p(null, 'Office works'), p('001-COM-KIA', 'Karbala International Airport'),
  p('069-RES-AVL', 'Alhanana Villa'), p('142-RES-BET', 'بيت أحمد', 'الحاج عباس'), p('077-RES-MGA', '420m2 Alghadeer'),
]
const codes = (l: { code: string | null }[]) => l.map((x) => x.code?.slice(0, 3) ?? '-')

describe('projects by number', () => {
  it('reads the number from the code', () => {
    expect(projectNumber('069-RES-AVL')).toBe(69)
    expect(projectNumber('RES')).toBeNull()
    expect(projectNumber(null)).toBeNull()
  })
  it('goes up or down, whatever the type, with unnumbered projects last both ways', () => {
    expect(codes(sortProjects(LIST, 'asc'))).toEqual(['001', '042', '069', '077', '115', '142', '-'])
    expect(codes(sortProjects(LIST, 'desc'))).toEqual(['142', '115', '077', '069', '042', '001', '-'])
  })
  it('compares numbers, not letters', () => {
    expect(codes(sortProjects([p('1000-X', 'a'), p('999-X', 'b')], 'asc'))).toEqual(['999', '100'])
  })
})

describe('finding a project', () => {
  const find = (q: string) => codes(findProjects(sortProjects(LIST, 'asc'), q))
  it('by part of the name, the code or the client', () => {
    expect(find('hanana')).toEqual(['069'])
    expect(find('com')).toEqual(['001'])
    expect(find('عباس')).toEqual(['142'])
  })
  it('by words in any order, and Arabic with or without hamza', () => {
    expect(find('villa alhanana')).toEqual(['069'])
    expect(find('احمد')).toEqual(['142'])
  })
  it('a number puts that exact project first, in either kind of digits', () => {
    expect(find('42')).toEqual(['042', '077', '142'])
    expect(find('٦٩')).toEqual(['069'])
  })
  it('nothing typed shows all, nonsense shows none', () => {
    expect(find('  ')).toHaveLength(7)
    expect(find('zzz')).toEqual([])
  })
})
