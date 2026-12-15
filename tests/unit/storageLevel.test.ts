import { describe, expect, it } from 'vitest'
import { storageLevel } from '@/features/tasks/storageUsage'

const GB = 1024 ** 3

describe('storage meter level', () => {
  it('is ok below 80 %', () => {
    expect(storageLevel(0, GB)).toBe('ok')
    expect(storageLevel(0.79 * GB, GB)).toBe('ok')
  })
  it('warns from 80 %', () => {
    expect(storageLevel(0.8 * GB, GB)).toBe('warn')
    expect(storageLevel(0.94 * GB, GB)).toBe('warn')
  })
  it('is full from 95 %', () => {
    expect(storageLevel(0.95 * GB, GB)).toBe('full')
    expect(storageLevel(2 * GB, GB)).toBe('full')
  })
  it('treats an unknown limit as empty', () => {
    expect(storageLevel(5, 0)).toBe('ok')
  })
})
