import { describe, expect, it } from 'vitest'
import { canAssignTo, canBeDoer, canBeReviewer, canCreateProject, canDeleteForever, canManageTask, canReview, canSeeEverything, canTagPeople, managesProject } from '@/lib/permissions'

const admin = { id: 'a', role: 'admin' as const, active: true }
const top = { id: 't', role: 'top_manager' as const, active: true }
const site = { id: 's', role: 'manager' as const, active: true }
const office = { id: 'o', role: 'manager' as const, active: true }
const member = { id: 'u1', role: 'member' as const, active: true }

const task = { created_by: 'o', given_by: 'o', reviewer_id: 'o' }

describe('screen permissions mirror the database', () => {
  it('admin, top manager and lower managers see everything (0016)', () => {
    expect(canSeeEverything(admin)).toBe(true)
    expect(canSeeEverything(top)).toBe(true)
    expect(canSeeEverything(site)).toBe(true)
    expect(canSeeEverything(member)).toBe(false)
  })
  it('lower manager can give tasks to anyone, the top manager and admin included (0016)', () => {
    expect(canAssignTo(site, { id: 't', role: 'top_manager' })).toBe(true)
    expect(canAssignTo(site, { id: 'a', role: 'admin' })).toBe(true)
    expect(canAssignTo(site, { id: 'o', role: 'manager' })).toBe(true)
    expect(canAssignTo(site, { id: 'u1', role: 'member' })).toBe(true)
    expect(canAssignTo(top, { id: 'a', role: 'admin' })).toBe(true)
  })
  it('members assign only themselves', () => {
    expect(canAssignTo(member, { id: 'u1', role: 'member' })).toBe(true)
    expect(canAssignTo(member, { id: 'u2', role: 'member' })).toBe(false)
  })
  it('only managers tag people', () => {
    expect(canTagPeople(member)).toBe(false)
    expect(canTagPeople(site)).toBe(true)
    expect(canTagPeople(top)).toBe(true)
  })
  it('the giver and every manager level manage a task, not a member', () => {
    expect(canManageTask(office, task)).toBe(true)
    expect(canManageTask(top, task)).toBe(true)
    expect(canManageTask(admin, task)).toBe(true)
    expect(canManageTask(site, task)).toBe(true)
    expect(canManageTask(member, task)).toBe(false)
  })
  it('lets the reviewer review without managing', () => {
    const t = { ...task, reviewer_id: 'u1' }
    expect(canReview(member, t)).toBe(true)
    expect(canManageTask(member, t)).toBe(false)
  })
  it('an employee never approves a task he made or does himself (0054)', () => {
    const own = { created_by: 'u1', given_by: 'u1', assignee_id: 'u1', reviewer_id: 's' }
    expect(canReview(member, own)).toBe(false)
    expect(canReview(member, { ...own, reviewer_id: 'u1' })).toBe(false)
    expect(canReview(member, { ...task, assignee_id: 'u1', reviewer_id: 'u1' })).toBe(false)
    expect(canReview(site, own)).toBe(true)
    expect(canReview(office, own)).toBe(true)
  })
  it('lets either person in charge review', () => {
    const t = { ...task, reviewer_id: 'r1', task_team: [{ user_id: 'u1', role: 'owner' as const }] }
    expect(canReview(member, t)).toBe(true)
    expect(canReview(member, { ...t, task_team: [{ user_id: 'u1', role: 'doer' as const }] })).toBe(false)
  })
  it('gives a removed account nothing', () => {
    expect(canManageTask({ ...admin, active: false }, task)).toBe(false)
    expect(canSeeEverything({ ...top, active: false })).toBe(false)
  })
  it('project lead and any manager run a project; members do not', () => {
    expect(managesProject(member, { lead_id: 'u1' })).toBe(true)
    expect(managesProject(site, { lead_id: null })).toBe(true)
    expect(managesProject(member, { lead_id: null })).toBe(false)
    expect(canCreateProject(member)).toBe(false)
    expect(canCreateProject(site)).toBe(true)
  })
})

describe('canBeReviewer', () => {
  it('lets lower managers and the top manager review, nobody else', () => {
    expect(canBeReviewer({ role: 'manager' })).toBe(true)
    expect(canBeReviewer({ role: 'top_manager' })).toBe(true)
    expect(canBeReviewer({ role: 'admin' })).toBe(false)
    expect(canBeReviewer({ role: 'member' })).toBe(false)
  })
})

describe('delete for good (0033)', () => {
  it('every manager level, not members', () => {
    expect([admin, top, site, office].every(canDeleteForever)).toBe(true)
    expect(canDeleteForever(member)).toBe(false)
  })
})

describe('who can be a doer', () => {
  it('everyone but the admin account, the head of section included', () => {
    expect(canBeDoer({ role: 'top_manager' })).toBe(true)
    expect(canBeDoer({ role: 'manager' })).toBe(true)
    expect(canBeDoer({ role: 'member' })).toBe(true)
    expect(canBeDoer({ role: 'admin' })).toBe(false)
  })
})
