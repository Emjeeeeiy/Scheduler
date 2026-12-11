import { useInstallPrompt } from '../../lib/useInstallPrompt.js'
import { DownloadIcon, LaptopIcon, SmartphoneIcon } from '../icons.jsx'

const POINTS = [
  {
    Icon: LaptopIcon,
    title: 'On your desktop',
    body: 'Installs from Chrome, Edge, or Safari to your taskbar, Dock, or Launchpad — its own window, no browser chrome around your day.',
  },
  {
    Icon: SmartphoneIcon,
    title: 'On your phone',
    body: 'Onto your Android home screen or iPhone/iPad home screen, full-screen — long-press its icon for New task, Focus, and Journal.',
  },
  {
    Icon: DownloadIcon,
    title: 'Works offline',
    body: 'After the first visit online, your schedule opens and edits with no connection, then syncs when you are back. One account, every device.',
  },
]

/** The landing's install band: Cadence is a web app the browser installs
    like a native one, and this says so where a visitor deciding whether to
    stay will look for it. The band's one action — Install Cadence — goes
    to `/install`, where the visitor's platform is detected and its steps
    (or Chromium's own prompt) live; the landing itself never fires a
    browser prompt over its hero content. There is no installer file or
    store listing to point at, and the copy does not invent one.

    In the installed version the band's content changes with its audience:
    the visitor already has the app, so the heading and lead say so, and
    the action becomes Open Cadence instead of an install link that would
    only forward back to /app (the install page is unavailable there). */
export function LandingInstall() {
  const { installed } = useInstallPrompt()

  return (
    <section className="landing-section" id="install" aria-labelledby="landing-install-title">
      <p className="landing-section__eyebrow">Install the app</p>
      <h2 className="landing-section__title" id="landing-install-title">
        {installed ? 'Cadence is installed on this device.' : 'Installs like any other app.'}
      </h2>
      {installed ? (
        <p className="landing-section__lead">
          You are looking at the installed app — its own window, its own icon, working
          offline. Nothing to set up: open it and your schedule is where you left it.
        </p>
      ) : (
        <p className="landing-section__lead">
          No store, no installer file to download — your browser adds Cadence itself, to
          your desktop and your home screen, in about two taps. Steps for every platform
          are on the <a className="link-button" href="/install">install page</a>.
        </p>
      )}

      <div className="landing-install__grid divided-row">
        {POINTS.map(({ Icon, title, body }) => (
          <div className="landing-feature" key={title}>
            <Icon className="landing-feature__icon" aria-hidden="true" />
            <h3 className="landing-feature__title">{title}</h3>
            <p className="landing-feature__body">{body}</p>
          </div>
        ))}
      </div>

      <div className="landing-install__actions">
        {installed ? (
          <a className="primary-button primary-button--lg" href="/app">
            Open Cadence
          </a>
        ) : (
          <a className="primary-button primary-button--lg button--icon-label" href="/install">
            <DownloadIcon className="button-icon" aria-hidden="true" />
            Install Cadence
          </a>
        )}
      </div>
    </section>
  )
}
