import { describe, expect, it } from 'vitest'
import { isIOSAgent, shouldShowGuide } from '@/features/pwa/installGuide'

describe('iPhone Add to Home Screen guide', () => {
  it('shows on an iPhone that has not added the app', () => {
    expect(shouldShowGuide({ isIOS: true, standalone: false, skippedThisSession: false })).toBe(true)
  })
  it('hides once the app runs from the Home Screen', () => {
    expect(shouldShowGuide({ isIOS: true, standalone: true, skippedThisSession: false })).toBe(false)
  })
  it('can be skipped, and comes back next login', () => {
    expect(shouldShowGuide({ isIOS: true, standalone: false, skippedThisSession: true })).toBe(false)
  })
  it('never shows on Android or PC', () => {
    expect(shouldShowGuide({ isIOS: false, standalone: false, skippedThisSession: false })).toBe(false)
  })
  it('recognises iPhones and iPads', () => {
    expect(isIOSAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X)', 'iPhone', 5)).toBe(true)
    expect(isIOSAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5)).toBe(true) // iPad
    expect(isIOSAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0)).toBe(false)
    expect(isIOSAgent('Mozilla/5.0 (Linux; Android 14)', 'Linux armv8l', 5)).toBe(false)
  })
})
