import { describe, expect, it } from 'vitest'
import { errorKey } from '@/lib/errors'

const k = (message: string) => errorKey({ message })

describe('database messages become friendly keys', () => {
  it('maps the v0.1 rules', () => {
    expect(k('DEADLINE_REQUIRED')).toBe('errors.deadlineRequired')
    expect(k('ask for an extension')).toBe('errors.askExtension')
    expect(k('missing: link')).toBe('errors.missingLink')
    expect(k('missing: file')).toBe('errors.missingFile')
    expect(k('missing: answer')).toBe('errors.missingAnswer')
    expect(k('ROUND_CLOSED')).toBe('errors.roundClosed')
    expect(k('cannot assign to this person')).toBe('errors.cannotAssign')
    expect(k('members can only create tasks for themselves')).toBe('errors.cannotAssign')
    expect(k('LEAD_MUST_BE_MANAGER')).toBe('errors.leadMustBeManager')
    expect(k('only the assignee can move this task')).toBe('errors.notAllowed')
    expect(k('only managers can tag')).toBe('errors.notAllowed')
    expect(k('FILE_TOO_BIG')).toBe('errors.fileTooBig')
    expect(k('duplicate key value violates unique constraint "companies_name_idx"')).toBe('errors.companyExists')
  })
  it('keeps the old ones', () => {
    expect(k('CHECKLIST_INCOMPLETE')).toBe('errors.checklist')
    expect(k('new row violates row-level security policy')).toBe('errors.notAllowed')
    expect(k('Failed to fetch')).toBe('errors.offline')
    expect(k('???')).toBe('errors.generic')
  })
})
