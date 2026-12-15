import { describe, expect, it } from 'vitest'
import { editableTeams, groupPeople } from '@/features/people/teamGroups'

const people = [
  { id: 'top', role: 'top_manager' as const },
  { id: 'adel', role: 'manager' as const },
  { id: 'reda', role: 'manager' as const },
  { id: 'zaid', role: 'member' as const },
  { id: 'hiba', role: 'member' as const },
]
const labels = [
  { id: 'office', kind: 'team' as const, manager_id: 'adel' },
  { id: 'site', kind: 'team' as const, manager_id: 'reda' },
]
const links = [{ profile_id: 'zaid', label_id: 'office' }, { profile_id: 'hiba', label_id: 'site' }]
const ids = (g: ReturnType<typeof groupPeople>) => g.map((x) => [x.key, x.people.map((p) => p.id)])

describe('grouping people', () => {
  it('the top manager sees the managers (himself included) apart from the staff', () => {
    expect(ids(groupPeople(people[0], people, labels, links))).toEqual([['managers', ['top', 'adel', 'reda']], ['others', ['zaid', 'hiba']]])
  })
  it('a team manager sees their own team first', () => {
    expect(ids(groupPeople(people[1], people, labels, links))).toEqual([['myTeam', ['zaid']], ['others', ['top', 'adel', 'reda', 'hiba']]])
    expect(ids(groupPeople(people[2], people, labels, links))[0]).toEqual(['myTeam', ['hiba']])
  })
  it('a manager with an empty team gets one list; a member gets one list', () => {
    expect(ids(groupPeople(people[1], people, labels, []))).toEqual([['others', ['top', 'adel', 'reda', 'zaid', 'hiba']]])
    expect(ids(groupPeople(people[3], people, labels, links))).toEqual([['all', ['top', 'adel', 'reda', 'zaid', 'hiba']]])
  })
})

describe('teams a person may edit (0033)', () => {
  it('the top manager edits every team, a team manager only their own, a member none', () => {
    expect(editableTeams(people[0], labels).map((l) => l.id)).toEqual(['office', 'site'])
    expect(editableTeams(people[1], labels).map((l) => l.id)).toEqual(['office'])
    expect(editableTeams(people[3], labels)).toEqual([])
  })
})
