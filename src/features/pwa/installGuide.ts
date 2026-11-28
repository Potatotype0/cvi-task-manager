/** iPhone and iPad (iPadOS reports itself as a Mac with a touch screen). */
export const isIOSAgent = (userAgent: string, platform: string, maxTouchPoints: number) =>
  /iPad|iPhone|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)

/**
 * iPhones only deliver notifications to an app added to the Home Screen, so
 * the guide shows at every login until that is done. Skip hides it for the session.
 */
export const shouldShowGuide = (s: { isIOS: boolean; standalone: boolean; skippedThisSession: boolean }) =>
  s.isIOS && !s.standalone && !s.skippedThisSession
