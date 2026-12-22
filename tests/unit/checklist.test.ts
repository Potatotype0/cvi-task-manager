import { describe, expect, it } from 'vitest'
import { groupSteps, stepsToSave, type Step } from '@/features/tasks/checklistLogic'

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
