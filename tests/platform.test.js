import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { detectPlatform, isPlatformId } from '../src/lib/platform.js'

const WIN_CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'
const MAC_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
const IPAD_DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
const ANDROID =
  'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36'
const LINUX_FIREFOX =
  'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'

describe('detectPlatform', () => {
  it('names the desktop platforms', () => {
    assert.equal(detectPlatform({ userAgent: WIN_CHROME, platform: 'Win32' }), 'windows')
    assert.equal(detectPlatform({ userAgent: MAC_SAFARI, platform: 'MacIntel', maxTouchPoints: 0 }), 'macos')
    assert.equal(detectPlatform({ userAgent: LINUX_FIREFOX, platform: 'Linux x86_64' }), 'linux')
  })

  it('reads an iPad hiding behind a Macintosh user agent by its touch points', () => {
    // Regression guard: iPadOS sends the desktop Safari agent, so UA alone
    // calls it a Mac. Touch points are the tell it cannot hide.
    assert.equal(detectPlatform({ userAgent: IPAD_DESKTOP_UA, platform: 'MacIntel', maxTouchPoints: 5 }), 'ios')
    assert.equal(detectPlatform({ userAgent: IPHONE, platform: 'iPhone' }), 'ios')
  })

  it('calls Android Android, not Linux (its agent contains both)', () => {
    assert.equal(detectPlatform({ userAgent: ANDROID, platform: 'Linux armv8l' }), 'android')
  })

  it('admits when it cannot tell', () => {
    assert.equal(detectPlatform({}), 'unknown')
    assert.equal(detectPlatform({ userAgent: 'SomeOddBrowser/1.0' }), 'unknown')
    assert.equal(detectPlatform({ userAgent: undefined, platform: undefined }), 'unknown')
  })
})

describe('isPlatformId', () => {
  it('accepts the install page tile ids', () => {
    for (const id of ['windows', 'macos', 'linux', 'android', 'ios', 'web']) {
      assert.equal(isPlatformId(id), true, id)
    }
    assert.equal(isPlatformId('dos'), false)
    assert.equal(isPlatformId(''), false)
  })
})
