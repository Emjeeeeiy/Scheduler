/* /login and /register are two addresses now, sharing one shell. What is
 * worth pinning is the navigation contract that replaces the old in-page
 * swap:
 *
 * - each page is its own form (login with recovery, register with the
 *   agreement), titled as an h1, with the other page as real links — the
 *   topbar action, the phone row at the panel's top, and the foot link;
 * - the phone row marks the page it names (aria-current), and password
 *   reset — a sub-state of the login page, not a third address — has no
 *   row and keeps its own way back;
 * - a shared AuthContext error is shown on whichever page it arrives on.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ error: null, clearError: vi.fn(), user: null }))

vi.mock('../src/lib/usePushNotifications.js', () => ({
  usePushNotifications: () => ({ supported: false, subscribed: false, busy: false, disable: vi.fn() }),
}))
vi.mock('../src/state/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: auth.user,
    signIn: vi.fn(),
    signInWithPassword: vi.fn(),
    register: vi.fn(),
    requestPasswordReset: vi.fn(),
    error: auth.error,
    clearError: auth.clearError,
  }),
}))
vi.mock('../src/components/shell/DotField.jsx', () => ({
  DotField: () => <canvas className="dot-field" aria-hidden="true" />,
}))

import { LoginPage } from '../src/components/auth/LoginPage.jsx'
import { RegisterPage } from '../src/components/auth/RegisterPage.jsx'

beforeEach(() => {
  auth.error = null
  auth.user = null
  auth.clearError.mockClear()
})
afterEach(cleanup)

const accountNav = () => within(screen.getByRole('navigation', { name: 'Account' }))

describe('/login', () => {
  it('is the login form, with Google, recovery, and its own links', () => {
    render(<LoginPage />)
    expect(screen.getByRole('heading', { level: 1, name: 'Log in' }).tagName).toBe('H1')
    expect(screen.getByRole('button', { name: /sign in with google/i })).toBeTruthy()
    expect(screen.getByText('Forgot password?')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Create one' }).getAttribute('href')).toBe('/register')
    // The topbar action names the other page.
    expect(
      screen.getAllByRole('link', { name: 'Sign up' }).some((a) => a.getAttribute('href') === '/register'),
    ).toBe(true)
  })

  it('marks Log in current in the phone row, with real page links', () => {
    render(<LoginPage />)
    const login = accountNav().getByRole('link', { name: 'Log in' })
    const register = accountNav().getByRole('link', { name: 'Sign up' })
    expect(login.getAttribute('href')).toBe('/login')
    expect(login.getAttribute('aria-current')).toBe('page')
    expect(register.getAttribute('href')).toBe('/register')
    expect(register.getAttribute('aria-current')).toBeNull()
    // Navigation, not tabs: no tab semantics pretending panes exist.
    expect(screen.queryByRole('tablist')).toBeNull()
  })

  it('shows a shared auth error where it arrives', () => {
    auth.error = 'Incorrect email or password.'
    render(<LoginPage />)
    expect(screen.getByRole('alert').textContent).toContain('Incorrect email or password.')
  })
})

describe('/register', () => {
  it('is the sign-up form, marking Sign up current, linking back to /login', () => {
    const { container } = render(<RegisterPage />)
    expect(screen.getByRole('heading', { level: 1, name: 'Sign up' })).toBeTruthy()
    expect(screen.getByLabelText('Confirm password')).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: /i agree to the terms of service/i })).toBeTruthy()

    const register = accountNav().getByRole('link', { name: 'Sign up' })
    expect(register.getAttribute('aria-current')).toBe('page')
    expect(accountNav().getByRole('link', { name: 'Log in' }).getAttribute('href')).toBe('/login')

    const foot = container.querySelector('.auth-form__switch')
    expect(within(foot).getByRole('link', { name: 'Log in' }).getAttribute('href')).toBe('/login')
    expect(screen.queryByText('Forgot password?')).toBeNull()
  })
})

describe('password reset, on the login page', () => {
  it('drops the account row, and its own link takes you back to Log in', () => {
    render(<LoginPage />)
    fireEvent.click(screen.getByText('Forgot password?'))

    expect(screen.getByRole('heading', { name: 'Reset your password' })).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'Account' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Back to log in' }))
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeTruthy()
    expect(accountNav().getByRole('link', { name: 'Log in' })).toBeTruthy()
  })
})
