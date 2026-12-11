import { useEffect, useState } from 'react'
import { LegalModal } from '../auth/LegalModal.jsx'
import { BulbIcon, ClockIcon, FocusIcon, InboxIcon, JournalIcon, TrendIcon } from '../icons.jsx'
import { LandingHero } from './LandingHero.jsx'
import { LandingPreview } from './LandingPreview.jsx'
import { LandingFooter } from './LandingFooter.jsx'
import { LandingInstall } from './LandingInstall.jsx'

const FEATURES = [
  {
    Icon: InboxIcon,
    title: 'Start in the inbox',
    body: 'A task can wait with no time at all. Planning means giving it a real slot on a real day — not a due date that quietly slips by.',
  },
  {
    Icon: ClockIcon,
    title: 'Block the day',
    body: 'Day, Week, and Month grids you drag on directly. “Lunch tomorrow 1pm” pre-fills the form; repeats expand from one rule, and editing a single day detaches just that day.',
  },
  {
    Icon: FocusIcon,
    title: 'Focus, then tick it off',
    body: 'A built-in focus timer for the block you are working on, so the hour you planned is the hour you spend.',
  },
  {
    Icon: TrendIcon,
    title: 'See where hours went',
    body: 'Dashboard’s Trends compare planned against completed over 7 or 30 days. Most planners stop at scheduling; this one shows the gap.',
  },
]

const SECONDARY = [
  {
    Icon: JournalIcon,
    title: 'A journal, tied to the day',
    body: 'Notes with paper, tables, images, and drawing — one per day if you want it, with “Plan it” turning checklist lines into schedule proposals.',
  },
  {
    Icon: BulbIcon,
    title: 'Ask AI in plain language',
    body: 'Describe the day in a sentence and review what it proposes — nothing is created until you tap Add. Needs a verified email.',
  },
]

const STEPS = [
  {
    numeral: '01',
    title: 'Capture',
    body: 'Dump it in the inbox. No date, no time, no guilt — quick-add already understands “tomorrow 1pm” on the device.',
  },
  {
    numeral: '02',
    title: 'Plan',
    body: 'Drag it onto a day, let Plan my day fit it around what is already there, or describe the day in a sentence.',
  },
  {
    numeral: '03',
    title: 'Run the day',
    body: 'Work the blocks with the focus timer, tick them off as they happen, and check Trends in the evening.',
  },
]

/** The public landing page at `/`: the current sign-in hero, the core loop
    as Features, three steps as How to use, a mock of the product, and a
    footer carrying the contact/feedback form. Signed-out visitors only —
    App forwards a signed-in visitor to /app before this renders, so the
    page never has to argue with a session. Private per-account scheduling
    is the whole pitch: no teams, no shared workspace, no invented proof —
    there are no testimonials to quote, so none are quoted. */
export function Landing() {
  const [legalOpen, setLegalOpen] = useState(null)

  useEffect(() => {
    const previous = document.title
    document.title = 'Cadence — Plan your rhythm. Find your flow.'
    return () => {
      document.title = previous
    }
  }, [])

  return (
    <div className="landing" id="top">
      {/* The topbar is inside the hero (see LandingHero): one screen tall,
          content centred, at any zoom. */}
      <LandingHero />

      <main className="landing-main">
        <section className="landing-section" id="features" aria-labelledby="landing-features-title">
          <p className="landing-section__eyebrow">Features</p>
          <h2 className="landing-section__title" id="landing-features-title">
            A deadline is not a plan.
          </h2>
          <p className="landing-section__lead">
            Cadence is built around one loop: capture everything, give it a real block of
            time, then look honestly at whether the day happened the way you planned it.
          </p>

          <div className="landing-features divided-row">
            {FEATURES.map(({ Icon, title, body }) => (
              <div className="landing-feature" key={title}>
                <Icon className="landing-feature__icon" aria-hidden="true" />
                <h3 className="landing-feature__title">{title}</h3>
                <p className="landing-feature__body">{body}</p>
              </div>
            ))}
          </div>

          <div className="landing-secondary divided-row">
            {SECONDARY.map(({ Icon, title, body }) => (
              <div className="landing-feature" key={title}>
                <Icon className="landing-feature__icon" aria-hidden="true" />
                <h3 className="landing-feature__title">{title}</h3>
                <p className="landing-feature__body">{body}</p>
              </div>
            ))}
          </div>

          <LandingPreview />
        </section>

        <section className="landing-section" id="how" aria-labelledby="landing-how-title">
          <p className="landing-section__eyebrow">How to use</p>
          <h2 className="landing-section__title" id="landing-how-title">
            Inbox to evening review, in three moves.
          </h2>
          <ol className="landing-steps divided-row">
            {STEPS.map((step) => (
              <li className="landing-step" key={step.numeral}>
                <span className="landing-step__numeral" aria-hidden="true">
                  {step.numeral}
                </span>
                <h3 className="landing-feature__title">{step.title}</h3>
                <p className="landing-feature__body">{step.body}</p>
              </li>
            ))}
          </ol>

          <div className="landing-final">
            <p className="landing-final__line">Your next task can wait in the inbox. Your day cannot.</p>
            <div className="landing-final__actions">
              <a className="primary-button primary-button--lg landing-hero__cta" href="/register">
                Get started
              </a>
              <a className="ghost-button landing-final__login" href="/login">
                Log in
              </a>
            </div>
          </div>
        </section>

        <LandingInstall />
      </main>

      <LandingFooter onOpenLegal={setLegalOpen} />

      {legalOpen && (
        <LegalModal kind={legalOpen} onClose={() => setLegalOpen(null)} onNavigate={setLegalOpen} />
      )}
    </div>
  )
}
