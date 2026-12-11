/* `/install`, modelled on a download page: detect the visitor's platform,
 * lead with it, and let every other platform be one tap away. What is
 * worth pinning:
 *
 * - the detected platform is selected by default (and marked "This
 *   device"), with its steps in the detail panel;
 * - choosing another platform swaps the steps, with the pressed tile
 *   saying which one that is;
 * - Chromium's deferred install prompt becomes the page's Install button,
 *   and accepting it (or already running standalone) makes the page
 *   unavailable — it forwards to /app and renders nothing, because in the
 *   installed version there is nothing left to install;
 * - a signed-in visitor gets Open app, not Log in — and is not forwarded
 *   away, which App.jsx guarantees by keeping this page outside its
 *   signed-in gate (asserted there by the route, here by rendering).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ user: null }))

vi.mock('../src/state/AuthContext.jsx', () => ({
  useAuth: () => ({ user: auth.user }),
}))

import { InstallPage } from '../src/components/landing/InstallPage.jsx'

const WIN_CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'
const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'

function setNavigator({ userAgent = WIN_CHROME, platform = 'Win32', maxTouchPoints = 0 } = {}) {
  Object.defineProperty(window.navigator, 'userAgent', { value: userAgent, configurable: true })
  Object.defineProperty(window.navigator, 'platform', { value: platform, configurable: true })
  Object.defineProperty(window.navigator, 'maxTouchPoints', { value: maxTouchPoints, configurable: true })
}

function beforeInstallPrompt() {
  const event = new Event('beforeinstallprompt')
  event.prompt = vi.fn()
  event.userChoice = Promise.resolve({ outcome: 'accepted' })
  return event
}

beforeEach(() => {
  auth.user = null
  setNavigator()
})
afterEach(() => {
  cleanup()
  delete window.matchMedia
})

describe('/install', () => {
  it('leads with the detected platform, marked as this device', () => {
    render(<InstallPage />)
    expect(screen.getByRole('heading', { name: 'For Windows' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /windows/i }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('This device')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Install on Windows' })).toBeTruthy()
  })

  it('swaps the steps when another platform is chosen', () => {
    render(<InstallPage />)
    fireEvent.click(screen.getByRole('button', { name: /iphone & ipad/i }))
    expect(screen.getByRole('button', { name: /iphone & ipad/i }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('heading', { name: 'Install on iPhone & iPad' })).toBeTruthy()
    expect(screen.getByText(/Add to Home Screen/)).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Install on Windows' })).toBeNull()
  })

  it('offers Chromium\'s own prompt as Install Cadence, and spends it on click', async () => {
    render(<InstallPage />)
    const event = beforeInstallPrompt()
    fireEvent(window, event)

    // Lead panel and the selected platform's detail panel both offer it.
    const buttons = await screen.findAllByRole('button', { name: /install cadence/i })
    expect(buttons.length).toBeGreaterThan(0)
    fireEvent.click(buttons[0])
    await waitFor(() => expect(event.prompt).toHaveBeenCalledTimes(1))

    // Accepting the prompt installs the app — from here the install page
    // has done its job, so it forwards to /app and renders nothing.
    fireEvent(window, new Event('appinstalled'))
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: /install on windows/i })).toBeNull(),
    )
    expect(screen.queryByRole('button', { name: /install cadence/i })).toBeNull()
  })

  it('is not available in the installed version (standalone display mode)', () => {
    window.matchMedia = vi.fn((query) => ({ matches: query.includes('standalone'), media: query }))
    const { container } = render(<InstallPage />)
    // Forwarding to /app is the effect's job; what the visitor must never
    // be shown is the install page itself.
    expect(container.textContent).toBe('')
    expect(screen.queryByRole('heading', { name: /every device you own/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /install cadence/i })).toBeNull()
  })

  // Regression guard: on iPhone there is no install prompt to offer, and
  // the lead panel used to carry a coral Open Cadence button instead —
  // which sent a signed-out visitor to sign-in, reading exactly like the
  // install button had failed. The steps are the action there.
  it('on iPhone shows the Safari steps inline, with no app button to bounce to sign-in', () => {
    setNavigator({ userAgent: IPHONE_SAFARI, platform: 'iPhone', maxTouchPoints: 5 })
    const { container } = render(<InstallPage />)
    expect(screen.getByRole('heading', { name: 'For iPhone & iPad' })).toBeTruthy()
    expect(screen.getAllByText(/only Safari can add Cadence/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /iphone & ipad/i }).getAttribute('aria-pressed')).toBe('true')

    const lead = container.querySelector('.install-detected')
    expect(within(lead).queryByRole('link', { name: 'Open Cadence' })).toBeNull()
    expect(within(lead).getByRole('link', { name: 'Open the web app instead' }).getAttribute('href')).toBe('/app')
  })

  it('labels the topbar for a signed-in visitor, and stays put', () => {
    auth.user = { uid: 'user-1' }
    render(<InstallPage />)
    expect(screen.getByRole('link', { name: 'Open app' }).getAttribute('href')).toBe('/app')
    expect(screen.queryByRole('link', { name: 'Log in' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Install on Windows' })).toBeTruthy()
  })
})
