/* The landing page at `/`: the sign-in hero, carried over unchanged as a
 * design, over Features, How to use, and a footer with the contact form.
 * What is worth pinning:
 *
 * - the hero is the old sign-in hero — headline with its two drawn o's
 *   named in words, the one plain lead line, and the one coral action,
 *   now a link to /register rather than a button that swapped a form in;
 * - the topbar's Log in, the section anchors, and the footer navigation
 *   (including the legal documents opening in place) are real links;
 * - the contact form posts straight to Web3Forms and says so honestly on
 *   failure, offering the direct address instead of dying, and silently
 *   accepts its honeypot field without sending;
 * - the mock preview is decorative (aria-hidden) and every tag colour in
 *   it carries its text label, as the app itself requires.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/components/shell/DotField.jsx', () => ({
  DotField: () => <canvas className="dot-field" aria-hidden="true" />,
}))

const mail = vi.hoisted(() => ({ fetch: vi.fn() }))

import { Landing } from '../src/components/landing/Landing.jsx'

beforeEach(() => {
  mail.fetch.mockReset()
  vi.stubGlobal('fetch', mail.fetch)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete window.matchMedia
})

describe('the hero', () => {
  it('opens on the headline, named in words, with two drawn letters', () => {
    render(<Landing />)
    const title = screen.getByRole('heading', { level: 1, name: 'Plan your rhythm. Find your flow.' })
    expect(title.getAttribute('aria-label')).toBe('Plan your rhythm. Find your flow.')
    const words = [...title.querySelectorAll('.auth-hero__word')]
    expect(words).toHaveLength(2)
    const [yours, flow] = words
    expect(yours.firstChild.textContent).toBe('y')
    expect(yours.lastChild.textContent).toBe('ur')
    expect(flow.firstChild.textContent).toBe('fl')
    expect(flow.lastChild.textContent).toBe('w')
    expect(yours.querySelector('svg circle')).toBeTruthy()
    expect(flow.querySelector('svg rect')).toBeTruthy()
    expect(title.querySelectorAll('svg')).toHaveLength(2)
    for (const svg of title.querySelectorAll('svg')) {
      expect(svg.getAttribute('aria-hidden')).toBe('true')
    }
  })

  it('says what the app is under the headline, in one plain line', () => {
    const { container } = render(<Landing />)
    const lead = container.querySelector('.auth-hero__lead')
    expect(lead.textContent).toBe('Personal Time-Blocking Planner & Focus Tracker')
    expect(lead.querySelector('svg')).toBeNull()
  })

  it('makes Get started a link to /register, and Log in a link to /login', () => {
    render(<Landing />)
    // Hero and closing band both offer it — every one is the same link.
    for (const link of screen.getAllByRole('link', { name: 'Get started' })) {
      expect(link.getAttribute('href')).toBe('/register')
    }
    expect(screen.getAllByRole('link', { name: 'Log in' }).length).toBeGreaterThan(0)
    for (const link of screen.getAllByRole('link', { name: 'Log in' })) {
      expect(link.getAttribute('href')).toBe('/login')
    }
    expect(screen.getByRole('link', { name: 'See how it works' }).getAttribute('href')).toBe('#how')
  })

  it('pins a Scroll cue at the hero foot, words over their arrow', () => {
    render(<Landing />)
    // The accessible name keeps the fuller wording; the visible label is
    // the shorter styled "Scroll".
    const cue = screen.getByRole('link', { name: /scroll down/i })
    expect(cue.getAttribute('href')).toBe('#features')
    expect(cue.textContent).toContain('Scroll')
    expect(cue.querySelector('svg')).toBeTruthy()
  })

  it('carries Install in the topbar nav, linking to /install', () => {
    render(<Landing />)
    const nav = within(screen.getByRole('navigation', { name: 'Landing page' }))
    expect(nav.getByRole('link', { name: 'Install' }).getAttribute('href')).toBe('/install')
    expect(nav.getByRole('link', { name: 'Features' })).toBeTruthy()
  })

  it('hides the topbar Install link in the installed version', () => {
    window.matchMedia = vi.fn((query) => ({ matches: query.includes('standalone'), media: query }))
    render(<Landing />)
    const nav = within(screen.getByRole('navigation', { name: 'Landing page' }))
    expect(nav.queryByRole('link', { name: 'Install' })).toBeNull()
    expect(nav.getByRole('link', { name: 'Features' })).toBeTruthy()
  })

  it('has no floating words or calendar previews around the headline', () => {
    const { container } = render(<Landing />)
    expect(container.querySelector('[class*="auth-cal"], [class*="auth-week"], [class*="auth-chip"]')).toBeNull()
  })
})

describe('features and how to use', () => {
  it('carries both sections with the core loop and the three steps', () => {
    const { container } = render(<Landing />)
    expect(container.querySelector('#features')).toBeTruthy()
    expect(container.querySelector('#how')).toBeTruthy()
    for (const title of ['Start in the inbox', 'Block the day', 'Focus, then tick it off', 'See where hours went']) {
      expect(screen.getByRole('heading', { name: title })).toBeTruthy()
    }
    for (const numeral of ['01', '02', '03']) {
      expect(screen.getByText(numeral)).toBeTruthy()
    }
    expect(screen.getByRole('heading', { name: 'Capture' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Plan' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Run the day' })).toBeTruthy()
  })

  it('keeps the product mock decorative, with tagged labels in words', () => {
    const { container } = render(<Landing />)
    const preview = container.querySelector('.landing-preview')
    expect(preview.getAttribute('aria-hidden')).toBe('true')
    expect(preview.textContent).toContain('Writing')
    expect(preview.textContent).toContain('Focus')
    expect(preview.textContent).toContain('6.5')
  })
})

describe('the install band', () => {
  it('says Cadence installs like an app, with the details and a way to the steps', () => {
    const { container } = render(<Landing />)
    expect(container.querySelector('#install')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Installs like any other app.' })).toBeTruthy()
    for (const title of ['On your desktop', 'On your phone', 'Works offline']) {
      expect(screen.getByRole('heading', { name: title })).toBeTruthy()
    }
    // The band's one action is a link to the install page, not a prompt
    // fired over the landing: /install detects the platform and carries
    // the prompt (or the steps) there.
    expect(screen.getByRole('link', { name: /install cadence/i }).getAttribute('href')).toBe('/install')
    expect(screen.queryByRole('button', { name: /install cadence/i })).toBeNull()
  })

  it('changes its content when Cadence is installed on this device', () => {
    window.matchMedia = vi.fn((query) => ({ matches: query.includes('standalone'), media: query }))
    render(<Landing />)
    expect(screen.getByRole('heading', { name: 'Cadence is installed on this device.' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Installs like any other app.' })).toBeNull()
    expect(screen.getByText(/looking at the installed app/i)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open Cadence' }).getAttribute('href')).toBe('/app')
    expect(screen.queryByRole('link', { name: /install cadence/i })).toBeNull()
  })
})

describe('the footer', () => {
  it('navigates on the page, to the account, and to the legal documents', async () => {
    render(<Landing />)
    expect(screen.getByRole('link', { name: 'Create account' }).getAttribute('href')).toBe('/register')
    expect(screen.getByRole('link', { name: 'Open the app' }).getAttribute('href')).toBe('/app')

    fireEvent.click(screen.getByRole('button', { name: 'Terms of Service' }))
    expect(await screen.findByRole('dialog', { name: 'Terms of Service' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('posts the contact form to Web3Forms, and confirms where the reply goes', async () => {
    mail.fetch.mockResolvedValue({ ok: true, json: async () => ({ success: true }) })
    render(<Landing />)

    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'feedback' } })
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'ana@example.com' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Love the trends view.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    expect(await screen.findByText(/your message is on its way/i)).toBeTruthy()
    expect(mail.fetch).toHaveBeenCalledTimes(1)
    const [url, init] = mail.fetch.mock.calls[0]
    expect(url).toBe('https://api.web3forms.com/submit')
    const body = JSON.parse(init.body)
    expect(body.access_key).toBeTruthy()
    expect(body.email).toBe('ana@example.com')
    expect(body.subject).toContain('Feedback')
    expect(body.message).toContain('Love the trends view.')
    expect(screen.getByText('ana@example.com')).toBeTruthy()
  })

  it('offers the direct address when the send does not go through', async () => {
    mail.fetch.mockResolvedValue({ ok: false, json: async () => ({ success: false }) })
    render(<Landing />)

    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'ana@example.com' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Hello?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/Could not send just now/)
    expect(within(alert).getByRole('link', { name: 'mangamj471@gmail.com' }).getAttribute('href')).toBe(
      'mailto:mangamj471@gmail.com',
    )
  })

  it('silently accepts the honeypot field without sending', async () => {
    render(<Landing />)
    const honeypot = document.querySelector('.landing-contact__honeypot input')
    fireEvent.change(honeypot, { target: { value: 'https://spam.example' } })
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'bot@example.com' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Buy things' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    expect(await screen.findByText(/your message is on its way/i)).toBeTruthy()
    expect(mail.fetch).not.toHaveBeenCalled()
  })
})
