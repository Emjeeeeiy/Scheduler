import { CONTACT_EMAIL } from '../../lib/legalContent.js'
import { ContactForm } from './ContactForm.jsx'

/** The foot of the landing page: the contact form (which doubles as the
    feedback form — see ContactForm), then the wayfinding every footer
    owes — where to go, how to get an account, and the two legal documents,
    opened in place rather than as new pages. Hairlines only: a footer is
    page structure at rest, so it takes the app's flat vocabulary. */
export function LandingFooter({ onOpenLegal }) {
  return (
    <footer className="landing-footer" id="contact">
      <div className="landing-footer__contact">
        <div className="landing-footer__contact-copy">
          <h2 className="landing-section__title">Talk to us</h2>
          <p className="landing-footer__lead">
            A question, a rough edge, an idea — send it here and it lands in a real inbox.
            Prefer plain email?{' '}
            <a className="link-button" href={`mailto:${CONTACT_EMAIL}`}>
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </div>
        <ContactForm />
      </div>

      <div className="landing-footer__columns">
        <div className="landing-footer__brand">
          <p className="landing-footer__name">Cadence</p>
          <p className="landing-footer__tagline">
            Plan the day in blocks. See where the hours actually went.
          </p>
        </div>

        <nav className="landing-footer__col" aria-label="On this page">
          <p className="landing-footer__heading">Navigate</p>
          <a href="#features">Features</a>
          <a href="#how">How to use</a>
          <a href="#contact">Contact &amp; feedback</a>
          <a href="#top">Back to top</a>
        </nav>

        <nav className="landing-footer__col" aria-label="Your account">
          <p className="landing-footer__heading">Account</p>
          <a href="/login">Log in</a>
          <a href="/register">Create account</a>
          <a href="/app">Open the app</a>
          <a href="/install">Install the app</a>
        </nav>

        <nav className="landing-footer__col" aria-label="Legal">
          <p className="landing-footer__heading">Legal</p>
          <button type="button" className="link-button landing-footer__legal" onClick={() => onOpenLegal('terms')}>
            Terms of Service
          </button>
          <button type="button" className="link-button landing-footer__legal" onClick={() => onOpenLegal('privacy')}>
            Privacy Policy
          </button>
        </nav>
      </div>

      <p className="landing-footer__fine">
            Your schedule is private to your account — no teams, no shared calendar, no tracking
            pixels on this page.
      </p>
    </footer>
  )
}
