import { describe, expect, it } from 'vitest'
import { canManageTask, canReview, managesProject } from '@/lib/permissions'

const ARCH = 'dept-arch'
const MEP = 'dept-mep'
const admin = { id: 'a', role: 'admin' as const, department_id: null, active: true }
const mgrArch = { id: 'm1', role: 'manager' as const, department_id: ARCH, active: true }
const mgrMep = { id: 'm2', role: 'manager' as const, department_id: MEP, active: true }
const member = { id: 'u1', role: 'member' as const, department_id: ARCH, active: true }

const project = { lead_id: null, department_id: ARCH }
const task = { created_by: 'm1', department_id: ARCH, reviewer_id: 'm1' }

describe('screen permissions mirror the database', () => {
  it('lets admins and department managers manage', () => {
    expect(canManageTask(admin, task, project)).toBe(true)
    expect(canManageTask(mgrArch, task, project)).toBe(true)
    expect(canManageTask(mgrMep, task, project)).toBe(false)
    expect(canManageTask(member, task, project)).toBe(false)
  })
  it('lets a project lead from another department manage', () => {
    expect(managesProject(mgrMep, { ...project, lead_id: 'm2' })).toBe(true)
    expect(canManageTask(mgrMep, task, { ...project, lead_id: 'm2' })).toBe(true)
  })
  it('lets the reviewer review without managing', () => {
    const t = { ...task, reviewer_id: 'u1' }
    expect(canReview(member, t, project)).toBe(true)
    expect(canManageTask(member, t, project)).toBe(false)
  })
  it('gives a removed account nothing', () => {
    expect(canManageTask({ ...admin, active: false }, task, project)).toBe(false)
  })
  it('lets a member manage their own personal task', () => {
    expect(canManageTask(member, { created_by: 'u1', department_id: ARCH }, null)).toBe(true)
  })
})
