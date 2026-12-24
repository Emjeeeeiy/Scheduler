/* The Settings page's own structure — the side navigation of categories, which
 * panel each one shows — and the one behaviour that depended on Settings being a
 * modal. As a dialog, App's window key listener was switched off while it was
 * open (`modalOpen`), so pressing a key to rebind a shortcut could not also *run*
 * that shortcut. As a page nothing switches it off, so the rebinding control has
 * to keep the key to itself — that is the last describe.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  updateSetting: vi.fn(),
  setTheme: vi.fn(),
  templates: [],
  install: { canInstall: false, installed: false },
}))

vi.mock('../src/lib/usePushNotifications.js', () => ({
  usePushNotifications: () => ({
    supported: false,
    permission: 'default',
    denied: false,
    subscribed: false,
    checking: false,
    busy: false,
    enable: vi.fn(),
    disable: vi.fn(),
  }),
}))
vi.mock('../src/state/ToastContext.jsx', () => ({
  useToast: () => ({ pushSuccess: vi.fn(), pushError: vi.fn(), pushWarning: vi.fn(), pushUndo: vi.fn() }),
}))
vi.mock('../src/state/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: { displayName: 'Sam', email: 'sam@example.com', providerData: [{ providerId: 'google.com' }] },
    emailVerified: true,
    reauthenticate: vi.fn(),
    deleteAccount: vi.fn(),
  }),
}))
vi.mock('../src/state/ScheduleContext.jsx', async (importOriginal) => {
  const mod = await importOriginal().catch(() => ({}))
  return {
    ...mod,
    TAG_SLOTS: ['blue', 'orange', 'aqua'],
    TAG_ICONS: [],
    useSchedule: () => ({
      loading: false,
      tasks: [],
      events: [],
      tags: [],
      templates: h.templates,
      importData: vi.fn(),
      exportJournal: vi.fn(),
      removeTemplate: vi.fn(),
      addTag: vi.fn(),
      updateTag: vi.fn(),
      removeTag: vi.fn(),
      profile: {},
      updateDigestPreference: vi.fn(),
      updateProfilePhoto: vi.fn(),
      removeProfilePhoto: vi.fn(),
      deleteAllData: vi.fn(),
    }),
  }
})
vi.mock('../src/state/SettingsContext.jsx', async (importOriginal) => {
  const mod = await importOriginal()
  return {
    ...mod,
    useSettings: () => ({
      settings: {
        weekStartsOn: 1,
        askAiButton: true,
        landingView: 'dashboard',
        notificationLeadMin: 60,
        workingHours: null,
        shortcuts: { newTask: 'n', newEvent: 'e', jumpToday: 't', prevDate: 'ArrowLeft', nextDate: 'ArrowRight' },
      },
      updateSetting: h.updateSetting,
    }),
  }
})
vi.mock('../src/lib/useInstallPrompt.js', () => ({
  useInstallPrompt: () => ({ ...h.install, promptInstall: vi.fn() }),
}))
vi.mock('../src/state/ThemeContext.jsx', () => ({
  useTheme: () => ({ theme: 'dark', setTheme: h.setTheme }),
}))

import { SettingsView } from '../src/components/views/SettingsView.jsx'
import { SETTINGS_SECTIONS } from '../src/components/settings/sections.js'

beforeEach(() => {
  h.updateSetting.mockClear()
  h.setTheme.mockClear()
  h.templates = []
  h.install = { canInstall: false, installed: false }
})
afterEach(() => vi.restoreAllMocks())

const rowTitles = () => screen.getAllByRole('heading', { level: 4 }).map((el) => el.textContent)
/** A nav button's name is its category; the line under it on a phone is its description. */
const navNames = (nav) => within(nav).getAllByRole('button').map((el) => el.getAttribute('aria-label'))
const currentNav = (nav) => within(nav).getByRole('button', { current: true }).getAttribute('aria-label')

describe('the page', () => {
  it('is titled, in a frame, and not a dialog', () => {
    const { container } = render(<SettingsView />)
    expect(screen.getByRole('heading', { level: 2, name: 'Settings' })).toBeTruthy()
    expect(container.querySelector('.frame.stack')).toBeTruthy()
    // No corner marks: a frame is not drawn at all, only its content is.
    expect(container.querySelector('.frame-tick, [class*="frame-tick"]')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('lists the categories in a side navigation, in order', () => {
    render(<SettingsView />)
    const nav = screen.getByRole('navigation', { name: 'Settings sections' })
    const labels = navNames(nav)
    expect(labels).toEqual(['General', 'Appearance', 'Account', 'Tags', 'Notifications', 'Keyboard', 'Your data'])
    expect(labels).toEqual(SETTINGS_SECTIONS.map((section) => section.label))
  })

  it('opens on General and marks it as the current category', () => {
    render(<SettingsView />)
    const nav = screen.getByRole('navigation', { name: 'Settings sections' })
    expect(currentNav(nav)).toBe('General')
    expect(screen.getByRole('heading', { level: 3, name: 'General' })).toBeTruthy()
  })

  it('says what each category holds once, where you choose it, and not again beside its panel', () => {
    render(<SettingsView />)
    const nav = screen.getByRole('navigation', { name: 'Settings sections' })
    // The blurb is the nav item's description (drawn under its name on a phone)...
    expect(within(nav).getByRole('button', { name: 'General', description: /Where Cadence opens/ })).toBeTruthy()
    expect(screen.getAllByText(/Where Cadence opens/)).toHaveLength(1)
    // ...and the page has no sub line restating the navigation.
    expect(screen.queryByText(/How Cadence looks and behaves/)).toBeNull()
  })

  it('shows one category at a time, titled', () => {
    render(<SettingsView />)
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1)
    // Another category's controls are not on the page.
    expect(screen.queryByRole('group', { name: 'Theme' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Delete account/ })).toBeNull()
  })

  it('switches category from the navigation', () => {
    render(<SettingsView />)
    fireEvent.click(screen.getByRole('button', { name: 'Appearance' }))
    expect(screen.getByRole('heading', { level: 3, name: 'Appearance' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Theme' })).toBeTruthy()
    expect(screen.queryByRole('combobox', { name: 'Landing view' })).toBeNull()
    expect(currentNav(screen.getByRole('navigation', { name: 'Settings sections' }))).toBe('Appearance')
  })

  it('can be controlled from outside, which is how the avatar menu and the palette land on a category', () => {
    const onSectionChange = vi.fn()
    const { rerender } = render(<SettingsView section="tags" onSectionChange={onSectionChange} />)
    expect(screen.getByRole('heading', { level: 3, name: 'Tags' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Keyboard' }))
    expect(onSectionChange).toHaveBeenCalledWith('keyboard')
    rerender(<SettingsView section="account" onSectionChange={onSectionChange} />)
    expect(screen.getByRole('heading', { level: 3, name: 'Account' })).toBeTruthy()
  })

  it('falls back to General for a section it does not know', () => {
    render(<SettingsView section="nonsense" />)
    expect(screen.getByRole('heading', { level: 3, name: 'General' })).toBeTruthy()
  })
})

describe('what each category holds', () => {
  it.each([
    ['general', ['Landing view', 'Week starts on', 'Ask AI button', 'Working hours']],
    ['appearance', ['Theme']],
    ['account', ['Photo', 'Sign-in', 'Delete account']],
    ['tags', ['Your tags', 'New tag']],
    ['notifications', ['Notify ahead of time', 'Push notifications', 'Daily digest email']],
    ['keyboard', ['Shortcuts']],
    ['data', ['Backup and restore', 'Export for other tools', 'Where your data goes']],
  ])('%s', (section, titles) => {
    render(<SettingsView section={section} />)
    expect(rowTitles()).toEqual(titles)
  })

  it('shows Templates and Install under General only when there is something to show', () => {
    const { unmount } = render(<SettingsView section="general" />)
    expect(rowTitles()).not.toContain('Templates')
    expect(rowTitles()).not.toContain('Install')
    unmount()

    h.install = { canInstall: true, installed: false }
    h.templates = [{ id: 't1', title: 'Weekly review', durationMin: 30 }]
    render(<SettingsView section="general" />)
    expect(rowTitles()).toEqual(['Landing view', 'Week starts on', 'Ask AI button', 'Working hours', 'Templates', 'Install'])
    expect(screen.getByText(/Weekly review/)).toBeTruthy()
  })

  it('does not say a row\'s name twice: the digest row\'s checkbox is named, not captioned', () => {
    render(<SettingsView section="notifications" />)
    expect(screen.getByRole('checkbox', { name: 'Email me a daily digest' })).toBeTruthy()
    expect(screen.queryByText('Email me a daily digest')).toBeNull()
    // And the developer's note about deploying the backend is not shown to the person using the app.
    expect(screen.queryByText(/functions\//)).toBeNull()
    expect(screen.queryByText(/README-functions/)).toBeNull()
  })

  it('sets what a control reports or caveats under its row, not inside the control column', () => {
    const { container } = render(<SettingsView section="data" />)
    const rows = [...container.querySelectorAll('.settings-row')]
    expect(rows).toHaveLength(3)
    for (const row of rows) {
      expect(row.querySelector(':scope > .settings-row__below .field__hint')).toBeTruthy()
      expect(row.querySelector('.settings-row__control .field__hint')).toBeNull()
    }
  })

  it('says where data goes, AI included, before anyone has to ask', () => {
    render(<SettingsView section="data" />)
    expect(screen.getByText(/to Google Gemini/)).toBeTruthy()
    expect(screen.getByText(/up to 16 days/)).toBeTruthy()
  })

  it('keeps the panel heading in the outline, and draws the page title alone', () => {
    const { container } = render(<SettingsView section="tags" />)
    expect(screen.getByRole('heading', { level: 3, name: 'Tags' }).classList.contains('settings-panel__title')).toBe(true)
    expect(container.querySelector('.settings-panel__head')).toBeNull()
    expect(container.querySelector('.section-head__sub')).toBeNull()
  })

  it('still changes the settings it always did', () => {
    const { rerender } = render(<SettingsView section="general" />)
    fireEvent.click(screen.getByRole('button', { name: 'Sunday' }))
    expect(h.updateSetting).toHaveBeenCalledWith('weekStartsOn', 0)
    fireEvent.change(screen.getByRole('combobox', { name: 'Landing view' }), { target: { value: 'week' } })
    expect(h.updateSetting).toHaveBeenCalledWith('landingView', 'week')
    expect(screen.getByRole('button', { name: 'Show' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(h.updateSetting).toHaveBeenCalledWith('askAiButton', false)

    rerender(<SettingsView section="appearance" />)
    fireEvent.click(screen.getByRole('button', { name: 'Light' }))
    expect(h.setTheme).toHaveBeenCalledWith('light')

    rerender(<SettingsView section="notifications" />)
    fireEvent.click(screen.getByRole('button', { name: '30m' }))
    expect(h.updateSetting).toHaveBeenCalledWith('notificationLeadMin', 30)
  })

  it('draws the Ask AI button row only at phone widths', () => {
    const css = readFileSync(resolve('src/styles/settings.css'), 'utf8')
    const general = readFileSync(resolve('src/components/settings/GeneralSection.jsx'), 'utf8')
    expect(general).toContain('phoneOnly')
    expect(css).toMatch(/\.settings-row--phone-only \{\s*display: none/)
    expect(css).toMatch(/@media \(max-width: 900px\) \{[\s\S]*?\.settings-row--phone-only \{\s*display: grid/)
  })
})

describe('rebinding a shortcut', () => {
  /* App.jsx listens on `window`; a React handler's stopPropagation stops the
     native event on its way up, which is what keeps the key from running. */
  function withWindowListener() {
    const seen = vi.fn()
    window.addEventListener('keydown', seen)
    return { seen, stop: () => window.removeEventListener('keydown', seen) }
  }

  it('binds the pressed key without the app also treating it as a shortcut', () => {
    const { seen, stop } = withWindowListener()
    render(<SettingsView section="keyboard" />)
    const button = screen.getByRole('button', { name: /^New task shortcut: n/ })
    fireEvent.click(button)
    fireEvent.keyDown(button, { key: 'x' })
    stop()
    expect(h.updateSetting).toHaveBeenCalledWith('shortcuts', expect.objectContaining({ newTask: 'x' }))
    expect(seen).not.toHaveBeenCalled()
  })

  it('leaves a key alone when no rebinding is under way', () => {
    const { seen, stop } = withWindowListener()
    render(<SettingsView section="keyboard" />)
    const button = screen.getByRole('button', { name: /^New task shortcut: n/ })
    fireEvent.keyDown(button, { key: 'x' })
    stop()
    expect(h.updateSetting).not.toHaveBeenCalled()
    expect(seen).toHaveBeenCalled()
  })

  it('treats Escape as "stop capturing", not as a command, and binds nothing', () => {
    const { seen, stop } = withWindowListener()
    render(<SettingsView section="keyboard" />)
    const button = screen.getByRole('button', { name: /^New task shortcut: n/ })
    fireEvent.click(button)
    expect(button.textContent).toBe('Press a key…')
    fireEvent.keyDown(button, { key: 'Escape' })
    stop()
    expect(button.textContent).toBe('n')
    expect(h.updateSetting).not.toHaveBeenCalled()
    expect(seen).not.toHaveBeenCalled()
  })

  it('swaps two actions when the key is already taken', () => {
    render(<SettingsView section="keyboard" />)
    const button = screen.getByRole('button', { name: /^New task shortcut: n/ })
    fireEvent.click(button)
    fireEvent.keyDown(button, { key: 'e' })
    expect(h.updateSetting).toHaveBeenCalledWith(
      'shortcuts',
      expect.objectContaining({ newTask: 'e', newEvent: 'n' }),
    )
  })
})

/* On a phone the page is two screens — the list of categories, then the chosen
   one's panel with a Back button. Both are always in the DOM and the stylesheet
   shows one (`data-mobile-screen`), so what can be tested here is the state that
   drives it and the controls that change it. */
describe('on a phone: a list, then a screen', () => {
  const screenOf = (container) => container.querySelector('.settings-page').dataset.mobileScreen

  it('opens on the list of categories', () => {
    const { container } = render(<SettingsView />)
    expect(screenOf(container)).toBe('list')
  })

  it('opens the chosen category as its own screen, and goes back to the list', () => {
    const { container } = render(<SettingsView />)
    fireEvent.click(screen.getByRole('button', { name: 'Tags' }))
    expect(screenOf(container)).toBe('detail')
    expect(screen.getByRole('heading', { level: 3, name: 'Tags' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(screenOf(container)).toBe('list')
  })

  // The way out of a long category (Tags, Your data) is pinned under the top bar
  // while its rows scroll, so it is one bar holding the back button and the
  // screen's name — not a button above a title above the rows.
  it('keeps the way back and the screen’s name together in one bar, ahead of the rows', () => {
    const { container } = render(<SettingsView />)
    fireEvent.click(screen.getByRole('button', { name: 'Tags' }))
    const panel = container.querySelector('.settings-panel')
    const bar = panel.querySelector('.settings-panel__bar')
    expect(bar).toBeTruthy()
    expect(within(bar).getByRole('button', { name: 'Settings' })).toBeTruthy()
    expect(within(bar).getByRole('heading', { level: 3, name: 'Tags' })).toBeTruthy()
    expect([...panel.children].map((el) => el.className)).toEqual(['settings-panel__bar', 'settings-panel__rows'])
  })

  it('keeps the category you were on when you go back', () => {
    render(<SettingsView />)
    fireEvent.click(screen.getByRole('button', { name: 'Keyboard' }))
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const nav = screen.getByRole('navigation', { name: 'Settings sections' })
    expect(currentNav(nav)).toBe('Keyboard')
  })

  it('has every category as a row and a Back button, whichever screen shows', () => {
    const { container } = render(<SettingsView />)
    expect(container.querySelectorAll('.settings-nav__item')).toHaveLength(7)
    expect(container.querySelectorAll('.settings-nav__chevron')).toHaveLength(7)
    expect(container.querySelector('.settings-back').textContent).toBe('Settings')
  })

  it('can be controlled from outside, which is how "Settings" opens the list and "Account" opens a screen', () => {
    const onSectionChange = vi.fn()
    const onDetailChange = vi.fn()
    const { container, rerender } = render(
      <SettingsView section="account" detail onSectionChange={onSectionChange} onDetailChange={onDetailChange} />,
    )
    expect(screenOf(container)).toBe('detail')
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(onDetailChange).toHaveBeenLastCalledWith(false)
    expect(onSectionChange).not.toHaveBeenCalled()
    rerender(<SettingsView section="account" detail={false} onSectionChange={onSectionChange} onDetailChange={onDetailChange} />)
    expect(screenOf(container)).toBe('list')
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }))
    expect(onSectionChange).toHaveBeenCalledWith('notifications')
    expect(onDetailChange).toHaveBeenLastCalledWith(true)
  })

  describe('scrolling to the top of the new screen', () => {
    const narrow = (matches) => {
      const original = window.matchMedia
      window.matchMedia = (query) => ({ matches, media: query, addEventListener() {}, removeEventListener() {} })
      return () => {
        window.matchMedia = original
      }
    }

    it('does, on a phone, when the screen changes — and not on first showing', () => {
      const restore = narrow(true)
      const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
      render(<SettingsView />)
      expect(scrollTo).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Tags' }))
      expect(scrollTo).toHaveBeenCalledWith(0, 0)
      restore()
    })

    it('does not beside a desktop panel, where nothing changes screen', () => {
      const restore = narrow(false)
      const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
      render(<SettingsView />)
      fireEvent.click(screen.getByRole('button', { name: 'Tags' }))
      expect(scrollTo).not.toHaveBeenCalled()
      restore()
    })
  })
})

/* The phone's Back button is the screen's own "Settings" back button: from a
   category it returns to the list, and only from the list does it leave. Beside a
   desktop's panel there is no second screen to step out of, so no history entry
   is taken at all (backStack.js). */
describe('the phone’s Back button on a Settings category', () => {
  const backDepth = () => window.history.state?.cadenceBack ?? 0
  const screenOf = (container) => container.querySelector('.settings-page').dataset.mobileScreen
  const viewport = (matches) => {
    window.matchMedia = (query) => ({ matches, media: query, addEventListener() {}, removeEventListener() {} })
  }

  /* The screen's history entry is handed back asynchronously once it unmounts, so
     both ends wait for it: the tests above this block open screens too, and one
     of their entries can still be unwinding when this block's first test starts. */
  beforeEach(async () => {
    await waitFor(() => expect(backDepth()).toBe(0))
  })
  afterEach(async () => {
    cleanup()
    delete window.matchMedia
    await waitFor(() => expect(backDepth()).toBe(0))
  })

  it('returns from a category to the list, and gives the entry back', async () => {
    viewport(true)
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { container } = render(<SettingsView />)
    fireEvent.click(screen.getByRole('button', { name: 'Tags' }))
    expect(screenOf(container)).toBe('detail')
    await waitFor(() => expect(backDepth()).toBe(1))

    window.history.back()
    await waitFor(() => expect(screenOf(container)).toBe('list'))
    await waitFor(() => expect(backDepth()).toBe(0))
  })

  it('takes no history entry beside a desktop panel, where there is no second screen', async () => {
    viewport(false)
    render(<SettingsView />)
    fireEvent.click(screen.getByRole('button', { name: 'Tags' }))
    // Let any (wrongly) queued history change land before asserting there was none.
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(backDepth()).toBe(0)
  })
})
