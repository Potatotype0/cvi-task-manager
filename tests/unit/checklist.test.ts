import { describe, expect, it } from 'vitest'
import { addPlaces, groupSteps, placesPatch, stepPlaces, stepsToSave, type Step } from '@/features/tasks/checklistLogic'

const s = (id: string, member_id: string | null = null): Step => ({ id, text: id, member_id })

describe('checklist per member', () => {
  it('gives each doer a list, then the shared one with steps of people who left', () => {
    const g = groupSteps([s('1', 'a'), s('2', 'b'), s('3'), s('4', 'gone')], ['a', 'b', 'c'])
    expect(g.map((x) => [x.member, x.items.map((i) => i.id)])).toEqual([['a', ['1']], ['b', ['2']], ['c', []], [null, ['3', '4']]])
  })
  it('is one list when one person does the task', () => {
    expect(groupSteps([s('1'), s('2', 'a'), s('3', 'gone')], ['a'])).toEqual([{ member: 'a', items: [s('1'), s('2', 'a'), s('3', 'gone')] }])
  })
  it('saves new-task steps for the right person', () => {
    expect(stepsToSave([s('1'), s('2', 'gone')], ['a']).map((x) => x.member_id)).toEqual(['a', 'a'])
    expect(stepsToSave([s('1', 'b'), s('2', 'gone'), s('3')], ['a', 'b']).map((x) => x.member_id)).toEqual(['b', null, null])
    expect(stepsToSave([{ id: 'x', text: '  ' }], ['a'])).toEqual([])
  })
})

describe('several files on one step', () => {
  const p = (n: string, id: number | null = null) => ({ path: `P:\\${n}`, pcloud_id: id, pcloud_is_folder: false })
  const none = { path: null, pcloud_id: null, pcloud_is_folder: false }
  it('keeps the first in its own columns and the rest in more_places, and reads them back', () => {
    const patch = placesPatch({}, [p('a', 1), p('b', 2), p('c', 3)])
    expect(patch).toEqual({ ...p('a', 1), more_places: [p('b', 2), p('c', 3)] })
    expect(stepPlaces(patch)).toEqual([p('a', 1), p('b', 2), p('c', 3)])
  })
  it('taking the first off moves the next one up; taking the last off empties the step', () => {
    expect(placesPatch({ more_places: [p('b')] }, [p('b')])).toEqual({ ...p('b'), more_places: [] })
    expect(placesPatch({ more_places: [] }, [])).toEqual({ ...none, more_places: [] })
  })
  it('one file saves as before when the database has no more_places yet', () => {
    expect(placesPatch({}, [p('a')])).toEqual(p('a'))
  })
  it('adds the same path once', () => {
    expect(addPlaces([p('A')], [p('a', 1), p('b'), p('b')])).toEqual([p('A'), p('b')])
  })
  it('new-task steps carry more_places on every row or on none', () => {
    expect(stepsToSave([s('1')], ['a'])[0]).not.toHaveProperty('more_places')
    expect(stepsToSave([{ ...s('1'), ...p('a'), more_places: [p('b')] }, s('2')], ['a']).map((x) => x.more_places)).toEqual([[p('b')], []])
  })
})
