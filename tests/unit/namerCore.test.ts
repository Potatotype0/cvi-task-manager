import { describe, expect, it } from 'vitest'
import { cleanFolderName, componentFolderName, likeness, listedName, lowestFree, namerWarnings, parseComponent, parseProject, projectFolderName, suggestCode } from '../../supabase/functions/_shared/namerCore'

// Expected values come from running the same input through project_namer.py.
describe('names and codes, as ProjectNamer makes them', () => {
  it('suggests a code', () => {
    expect(['Kufa Residential Complex', 'Al Hilla', 'Villa', 'Al-Hilla Pedestrian Bridge', '1001 Nights', '1001', 'مشروع', 'A'].map(suggestCode))
      .toEqual(['KRC', 'AHL', 'VIL', 'AHP', 'NIG', '100', '', 'A'])
  })
  it('folder names', () => {
    expect(projectFolderName(7, 'RES', 'krc', ' Kufa: Complex? . ')).toBe('007-RES-KRC-KUFA COMPLEX')
    expect(componentFolderName(3, 'COM', 'Main Market')).toBe('03-COM-MAIN MARKET')
    expect(cleanFolderName('a/b\\c. .')).toBe('abc')
  })
  it('reads folders back; one with a wrong shape still uses up its number', () => {
    expect(parseProject('115-COM-RAC-RESTURANT AND CAFA')).toEqual({ number: 115, code: 'RAC', name: 'RESTURANT AND CAFA', folder: '115-COM-RAC-RESTURANT AND CAFA' })
    expect(parseProject('097-NIC-NAJAF INDUSTRIAL CITY')).toMatchObject({ number: 97, code: '' })
    expect(parseProject('Villas')).toBeNull()
    expect(parseComponent('02-RES-VP')).toMatchObject({ number: 2, name: 'VP' })
    expect(parseComponent('002-RES-VP')).toBeNull()
  })
  it('the name in the app', () => {
    expect(['AL ZAREEF RC', 'house of the sun', 'AL-HILLA BRIDGE', 'NAJAF HOUSE B2'].map(listedName)).toEqual(['Al Zareef RC', 'House of the Sun', 'Al-Hilla Bridge', 'Najaf House B2'])
  })
  it('the lowest free number', () => {
    expect([lowestFree([]), lowestFree([1, 2, 4]), lowestFree([1, 2, 3])]).toEqual([1, 3, 4])
  })
})

describe('warnings before creating', () => {
  const known = ['003-RES-KSH-KAFEEL STUDENT HOUSING', '005-COM-MHN-MALL & HOTEL ALNAJAF', '097-NIC-NAJAF INDUSTRIAL CITY'].map((f) => parseProject(f)!)
  it('same name, similar name, used code', () => {
    expect(namerWarnings('kafeel  student housing', 'KSH', known)).toEqual([{ kind: 'same-name', folder: known[0].folder }])
    expect(namerWarnings('Kafeel Students Housing', 'KSX', known)).toEqual([{ kind: 'similar', folder: known[0].folder, pct: 97 }])
    expect(namerWarnings('New Hospital', 'mhn', known)).toEqual([{ kind: 'code', folder: known[1].folder }])
    expect(namerWarnings('Something Else', 'SEL', known)).toEqual([])
  })
  it('likeness is what Python difflib says', () => {
    expect(likeness('ABCD', 'BCDE')).toBeCloseTo(0.75)
    expect(likeness('', '')).toBe(1)
    expect(likeness('NAJAF HOUSE 1', 'NAJAF HOUSE 2')).toBeCloseTo(0.923, 3)
  })
})
