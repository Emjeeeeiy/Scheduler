import { useEffect, useState } from 'react'
import { useAuth } from '../../state/AuthContext.jsx'
import { useInstallPrompt } from '../../lib/useInstallPrompt.js'
import { detectPlatform, isPlatformId } from '../../lib/platform.js'
import { CONTACT_EMAIL } from '../../lib/legalContent.js'
import {
  AndroidIcon,
  AppleIcon,
  DownloadIcon,
  GlobeIcon,
  LinuxIcon,
  SmartphoneIcon,
  WindowsIcon,
} from '../icons.jsx'

/* The platforms, in grid order. `steps` are written for the browser people
   actually have on that platform; where a browser can install on its own
   (Chromium's prompt, captured by useInstallPrompt) the Install button
   does the work and the steps are the fallback for everyone else. */
const PLATFORMS = [
  {
    id: 'windows',
    label: 'Windows',
    Icon: WindowsIcon,
    blurb: 'Its own window on the desktop and taskbar.',
    steps: [
      'Open Cadence in Chrome or Edge, then click the install icon at the right end of the address bar — or the Install button here when your browser offers it.',
      'Confirm Install. Cadence opens in its own window, with New task, Focus, and Journal a right-click away.',
      'Right-click its taskbar icon and choose Pin to taskbar to keep it there.',
    ],
  },
  {
    id: 'macos',
    label: 'macOS',
    Icon: AppleIcon,
    blurb: 'Its own window in the Dock and Launchpad.',
    steps: [
      'In Chrome or Edge, click the install icon at the right end of the address bar — or the Install button here when your browser offers it.',
      'In Safari, use the File menu’s Add to Dock (in recent Safari versions), then confirm.',
      'Launch it from the Dock or Launchpad. After the first visit online it opens and works offline.',
    ],
  },
  {
    id: 'linux',
    label: 'Linux',
    Icon: LinuxIcon,
    blurb: 'Its own window from your applications menu.',
    steps: [
      'In Chrome or Edge, click the install icon at the right end of the address bar, or find Install in the ⋮ menu.',
      'Launch it from your applications menu — it runs in its own window, separate from the browser.',
      'In Firefox, use the install icon in the address bar where offered; otherwise Cadence in a tab behaves the same.',
    ],
  },
  {
    id: 'android',
    label: 'Android',
    Icon: AndroidIcon,
    blurb: 'Full-screen from your app drawer, shortcuts included.',
    steps: [
      'Tap Install Cadence below, or open the ⋮ menu in Chrome and choose Install app (or Add to Home screen).',
      'Confirm Install.',
      'Open it from your app drawer. Long-press its icon for New task, Focus, and Journal shortcuts.',
    ],
  },
  {
    id: 'ios',
    label: 'iPhone & iPad',
    Icon: SmartphoneIcon,
    blurb: 'Full-screen from your home screen.',
    steps: [
      'Open this page in Safari first — on iPhone and iPad, only Safari can add Cadence to your home screen as an app. (In Chrome or another browser there, copy the address and open it in Safari.)',
      'Tap Share — the square with an upward arrow.',
      'Choose Add to Home Screen, then Add.',
      'Open Cadence from your home screen. It runs full-screen, and your schedule is available offline after the first visit.',
    ],
  },
  {
    id: 'web',
    label: 'Web browser',
    Icon: GlobeIcon,
    blurb: 'Nothing to install — it already runs here.',
    steps: [
      'Open Cadence in any modern browser and sign in (or create an account).',
      'Bookmark it, or install it from the platform steps above to give it its own window.',
    ],
  },
]

const detectedLabel = (id) => PLATFORMS.find((platform) => platform.id === id)?.label ?? 'your device'

/** `/install` — how Cadence gets onto a device, modelled on the download
    pages that detect your platform and lead with it. Cadence has no native
    desktop or store app to hand over: installing is the browser adding the
    web app (manifest + service worker), so the honest version of the
    download button is Chromium's own install prompt, with per-platform
    steps for the browsers that install from their menus instead. Where
    there is no prompt (Safari above all — iPhone installs only from
    Safari's Share menu), the lead panel shows the detected platform's
    steps inline and offers no app button at all: a coral "Open Cadence"
    there only bounced a signed-out visitor to sign-in, which reads as
    the install button failing. Nothing here is a file to download, and
    nothing pretends otherwise.

    Unlike the landing and auth pages this one does not forward a
    signed-in visitor to /app: installing on a new device is something a
    signed-in person does too, often on purpose. The one visit it does
    forward is an installed one: seen from the installed app itself
    (standalone display mode — or the moment right after this page's own
    prompt is accepted), there is nothing left to install, so the page
    renders nothing and replaces to /app rather than offering an install
    the device already has. */
export function InstallPage() {
  const { user } = useAuth()
  const { canInstall, installed, promptInstall } = useInstallPrompt()
  const [detected] = useState(() =>
    typeof window === 'undefined'
      ? 'unknown'
      : detectPlatform({
          userAgent: window.navigator.userAgent,
          platform: window.navigator.platform,
          maxTouchPoints: window.navigator.maxTouchPoints,
        }),
  )
  const [selected, setSelected] = useState(() => (isPlatformId(detected) ? detected : 'web'))
  const platform = PLATFORMS.find((entry) => entry.id === selected) ?? PLATFORMS[5]
  const detectedPlatform = PLATFORMS.find((entry) => entry.id === detected)

  useEffect(() => {
    const previous = document.title
    document.title = 'Install Cadence · Cadence'
    return () => {
      document.title = previous
    }
  }, [])

  /* Not available in the installed version (above): forward to the app and
     render nothing meanwhile, so a standalone visit — a deep link opened
     in the installed window, say — never flashes install steps at a
     device that has already installed. A replace, so Back does not return
     here to be forwarded again. */
  useEffect(() => {
    if (installed) window.location.replace('/app')
  }, [installed])

  if (installed) return null

  return (
    <div className="landing install-page">
      <header className="landing-topbar">
        <a className="landing-brand" href="/" aria-label="Cadence home">
          <span className="auth-hero__name">Cadence</span>
        </a>
        <nav className="landing-topbar__nav" aria-label="Landing page">
          <a href="/#features">Features</a>
          <a href="/#how">How to use</a>
          <a href="/#contact">Contact</a>
        </nav>
        <a className="auth-topbar__action landing-topbar__action" href={user ? '/app' : '/login'}>
          {user ? 'Open app' : 'Log in'}
        </a>
      </header>

      <main className="install-main">
        <p className="landing-section__eyebrow">Install Cadence</p>
        <h1 className="install__title">Cadence, on every device you own.</h1>
        <p className="install__lead">
          Cadence is a web app that installs like a native one — no store, no installer
          file. Your browser adds it to your desktop, dock, or home screen, with its own
          window and shortcuts, and it keeps working offline.
        </p>

        <section className="install-detected" aria-labelledby="install-detected-title">
          {canInstall ? (
            <>
              <h2 className="install-detected__title" id="install-detected-title">
                For {detectedLabel(detected)}
              </h2>
              <p className="install-detected__body">
                Your browser can install Cadence right now — its own window, its own icon,
                no browser chrome around your day.
              </p>
              <button
                type="button"
                className="primary-button primary-button--lg button--icon-label install-detected__action"
                onClick={promptInstall}
              >
                <DownloadIcon className="button-icon" />
                Install Cadence
              </button>
            </>
          ) : (
            <>
              <h2 className="install-detected__title" id="install-detected-title">
                For {detectedLabel(detected)}
              </h2>
              <p className="install-detected__body">
                This browser has no install prompt — installing is done from its own
                menu, in these steps:
              </p>
              {detectedPlatform && detectedPlatform.id !== 'web' ? (
                <ol className="install-detail__steps install-detected__steps">
                  {detectedPlatform.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              ) : (
                <p className="install-detected__body">
                  Pick your platform below for the exact steps.
                </p>
              )}
              <div className="install-detected__actions">
                <a className="ghost-button install-detail__open" href="/app">
                  Open the web app instead
                </a>
              </div>
            </>
          )}
        </section>

        <section className="install-platforms" id="platforms" aria-labelledby="install-platforms-title">
          <h2 className="install-platforms__title" id="install-platforms-title">
            Choose your platform
          </h2>
          <div className="install-platforms__grid divided-row" role="group" aria-label="Platform">
            {PLATFORMS.map(({ id, label, Icon, blurb }) => (
              <button
                key={id}
                type="button"
                className={`install-platform${id === selected ? ' install-platform--active' : ''}`}
                aria-pressed={id === selected}
                onClick={() => setSelected(id)}
              >
                <Icon className="install-platform__icon" aria-hidden="true" />
                <span className="install-platform__label">{label}</span>
                <span className="install-platform__blurb">{blurb}</span>
                {id === detected && <span className="install-platform__here">This device</span>}
              </button>
            ))}
          </div>

          <div className="install-detail" aria-live="polite">
            <h3 className="install-detail__title">
              Install on {platform.label}
            </h3>
            <ol className="install-detail__steps">
              {platform.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <div className="install-detail__actions">
              {canInstall && platform.id !== 'web' && (
                <button
                  type="button"
                  className="primary-button primary-button--lg button--icon-label"
                  onClick={promptInstall}
                >
                  <DownloadIcon className="button-icon" />
                  Install Cadence
                </button>
              )}
              <a className="ghost-button install-detail__open" href="/app">
                Open the web app
              </a>
            </div>
          </div>
        </section>

        <section className="install-why" aria-labelledby="install-why-title">
          <h2 className="install-why__title" id="install-why-title">
            Why install it at all
          </h2>
          <div className="install-why__grid divided-row">
            <div>
              <h3 className="landing-feature__title">It opens like an app</h3>
              <p className="landing-feature__body">
                Its own window, no tabs or address bar, and shortcuts — New task, Focus,
                Journal — from the icon itself.
              </p>
            </div>
            <div>
              <h3 className="landing-feature__title">It works offline</h3>
              <p className="landing-feature__body">
                After the first visit online, your schedule opens and edits with no
                connection. Changes sync when you are back.
              </p>
            </div>
            <div>
              <h3 className="landing-feature__title">One account, every device</h3>
              <p className="landing-feature__body">
                Desktop, tablet, phone — sign in once per device and the same private
                schedule is there.
              </p>
            </div>
          </div>
          <p className="install-why__note">
            There is no installer file to download because there is nothing extra to
            install: your browser adds Cadence itself, from this site. Questions?{' '}
            <a className="link-button" href={`mailto:${CONTACT_EMAIL}`}>
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </section>
      </main>

      <footer className="install-footer">
        <a className="landing-brand" href="/">
          Cadence
        </a>
        <nav className="install-footer__nav" aria-label="Footer">
          <a href="/#features">Features</a>
          <a href="/#how">How to use</a>
          <a href={user ? '/app' : '/register'}>{user ? 'Open the app' : 'Create account'}</a>
        </nav>
        <p className="install-footer__fine">Plan the day in blocks. See where the hours actually went.</p>
      </footer>
    </div>
  )
}
