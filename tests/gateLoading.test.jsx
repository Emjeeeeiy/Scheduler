/* The /app gate's loading state splits on the session hint: a visit that
 * started with a live session gets the skeleton while Firebase restores it,
 * while a visit with no hint (first run, signed out) waits blank — no
 * loader flashes on the way to /login, and no form is rendered here any
 * more now that sign-in is its own address. Rendered through the real App
 * at /app so the composition itself is what's proven, with Firebase and
 * auth mocked. (App freezes its route at import, so the URL is set first
 * and the module imported dynamically — see backNavigation.test.jsx.)
 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/firebase.js', () => ({
  firebaseReady: true,
  missingConfigKeys: [],
  auth: {},
  db: {},
  deleteAccount: vi.fn(),
  logout: vi.fn(),
  reauthenticate: vi.fn(),
  registerAccount: vi.fn(),
  refreshVerification: vi.fn(),
  resendVerification: vi.fn(),
  clearLocalData: vi.fn(),
  DISPLAY_NAME_MAX: 60,
  requestPasswordReset: vi.fn(),
  signInWithGoogle: vi.fn(),
  signInWithEmail: vi.fn(),
}))

let mockAuthState = { user: null, loading: true }

vi.mock('../src/state/AuthContext.jsx', () => ({
  AuthProvider: ({ children }) => <>{children}</>,
  useAuth: () => mockAuthState,
}))

let App
beforeEach(async () => {
  localStorage.clear()
  mockAuthState = { user: null, loading: true, error: null, clearError: vi.fn() }
  window.history.replaceState({}, '', '/app')
  App ??= (await import('../src/App.jsx')).default
})
afterEach(cleanup)

describe('Gate loading', () => {
  it('waits blank with no session hint — no loader, no sign-in form', () => {
    render(<App />)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('heading', { name: /log in/i })).toBeNull()
  })

  it('shows the skeleton while restoring a returning session', () => {
    localStorage.setItem('cadence-app:signed_in', 'true')
    render(<App />)
    expect(screen.getByRole('status', { name: /checking your session/i })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: /log in/i })).toBeNull()
  })
})
