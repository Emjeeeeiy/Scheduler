/* Which platform this browser is running on, for the install page's
   "for your device" default. Pure and UA-only: it labels, it never gates —
   every platform stays one tap away on the page whatever this returns, and
   an unrecognised browser gets the honest 'unknown' rather than a guess.

   iPadOS is the trap: modern iPads send a Macintosh user agent and report
   a Mac platform, so the one reliable tell left is touch points — a "Mac"
   with a touchscreen is an iPad. Android is checked before Linux because
   Android agents contain "Linux" too. */

/** @param {{userAgent?: string, platform?: string, maxTouchPoints?: number}} source */
export function detectPlatform({ userAgent = '', platform = '', maxTouchPoints = 0 } = {}) {
  const ua = String(userAgent)
  if (/iPad/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1)) return 'ios'
  if (/iPhone|iPod/i.test(ua)) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  if (/Windows/i.test(ua) || /^Win/i.test(platform)) return 'windows'
  if (/Macintosh|Mac OS/i.test(ua) || platform === 'MacIntel') return 'macos'
  if (/Linux/i.test(ua) || platform.startsWith('Linux')) return 'linux'
  return 'unknown'
}

export const PLATFORM_IDS = ['windows', 'macos', 'linux', 'android', 'ios', 'web']

export function isPlatformId(value) {
  return PLATFORM_IDS.includes(value)
}
