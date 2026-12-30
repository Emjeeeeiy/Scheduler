import { useInstallPrompt } from '../../lib/useInstallPrompt.js'
import { DotField } from '../shell/DotField.jsx'
import { ArrowDownIcon, ClockIcon, Icon } from '../icons.jsx'

/* A squarish "o", for the headline's "flow": a rounded square outlined in the same
   stroke grammar as the app's icons, on the same footprint as the clock mark in
   "your" so the two sit on the line alike. A letter, not an icon, so it lives here. */
function BoxO(props) {
  return (
    <Icon {...props}>
      <rect x="3" y="3" width="18" height="18" rx="5.5" />
    </Icon>
  )
}

/** The landing hero: the sign-in screen's hero, unchanged as a design —
    the dot field, the centred column, the two drawn o's, and the one coral
    action. It is a link now rather than a button that swapped the form in
    by dots (that swap retired with the combined sign-in screen), and it
    points at /register, its own address. Everything below it on the page
    scrolls; the hero is the first band, not the whole screen.

    The topbar's Install link is hidden in the installed version
    (standalone): there is nothing left to install, and /install itself
    forwards to /app from there. Everywhere else it stays — it is how a
    visitor who came to install finds the steps. */
export function LandingHero() {
  const { installed } = useInstallPrompt()
  return (
    <section className="landing-hero" aria-labelledby="landing-hero-title">
      <DotField />
      {/* The topbar lives inside the hero section so the section can be
          exactly one screen tall with the content centred in what is left:
          brand and nav at the top edge, headline column in the middle. */}
      <header className="landing-topbar">
        <a className="landing-brand" href="/" aria-label="Cadence home">
          <span className="auth-hero__name">Cadence</span>
        </a>
        <nav className="landing-topbar__nav" aria-label="Landing page">
          <a href="#features">Features</a>
          <a href="#how">How to use</a>
          <a href="#contact">Contact</a>
          {!installed && <a href="/install">Install</a>}
        </nav>
        <a className="auth-topbar__action landing-topbar__action" href="/login">
          Log in
        </a>
      </header>
      <div className="landing-hero__stage">
      <div className="landing-hero__content">
        {/* Two of the o's are drawn: the app's own mark in "your" and a squarish
            one in "flow". They are decoration, so the heading is named in words. */}
        <h1 id="landing-hero-title" className="auth-hero__title" aria-label="Plan your rhythm. Find your flow.">
          Plan{' '}
          <span className="auth-hero__word">
            y<ClockIcon className="auth-hero__glyph" />
            ur
          </span>{' '}
          rhythm. Find your{' '}
          <span className="auth-hero__word">
            fl<BoxO className="auth-hero__glyph" />w
          </span>
          .
        </h1>
        <p className="auth-hero__lead">
          Personal Time-Blocking Planner &amp; Focus Tracker
        </p>
        <div className="landing-hero__actions">
          <a className="primary-button primary-button--lg landing-hero__cta" href="/register">
            Get started
          </a>
          <a className="landing-hero__more link-button" href="#how">
            See how it works
          </a>
        </div>
      </div>
      </div>
      <a className="landing-hero__scroll" href="#features" aria-label="Scroll down to Features">
        <span className="uppercase text-[12px]">Scroll</span>
        <ArrowDownIcon className="landing-hero__scroll-arrow" aria-hidden="true" />
      </a>
    </section>
  )
}
