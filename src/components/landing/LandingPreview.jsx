/* A still-life of the product, drawn from the app's own tokens rather than
   captured from it: a Day column beside the Dashboard's "Planned today"
   figure. Screenshots would need a seeded account and recapturing on every
   UI change — and would carry somebody's real tasks — while this mock is
   two dozen lines of the same markup shapes the app renders, with invented
   titles that belong to no one. Decorative, so aria-hidden; the Features
   copy above it already says everything it shows.
   Tag colour always travels with its text label, as it does in the app. */
const BLOCKS = [
  { title: 'Writing', time: '9:00', length: '60m', tag: 'Focus', color: 'var(--color-tag-blue)' },
  { title: 'Walk', time: '10:15', length: '30m', tag: 'Health', color: 'var(--color-tag-aqua)' },
  { title: 'Invoices', time: '11:00', length: '45m', tag: 'Admin', color: 'var(--color-tag-orange)' },
]

export function LandingPreview() {
  return (
    <div className="landing-preview" aria-hidden="true">
      <div className="landing-preview__day">
        <p className="landing-preview__label">Today</p>
        <ul className="landing-preview__blocks">
          {BLOCKS.map((block) => (
            <li key={block.title} className="landing-preview__block">
              <span className="landing-preview__dot" style={{ '--tag': block.color }} />
              <span className="landing-preview__name">{block.title}</span>
              <span className="landing-preview__tag">{block.tag}</span>
              <span className="landing-preview__time">
                {block.time} · {block.length}
              </span>
            </li>
          ))}
        </ul>
        <p className="landing-preview__inbox">
          <span className="landing-preview__inbox-name">Ideas for the weekend</span>
          <span className="landing-preview__inbox-note">in the inbox — no time yet</span>
        </p>
      </div>

      <div className="landing-preview__today">
        <p className="landing-preview__label">Planned today</p>
        <p className="landing-preview__figure">
          6.5<span className="landing-preview__unit">h</span>
        </p>
        <div className="landing-preview__facts">
          <span>
            <span className="landing-preview__fact-label">Open</span>
            <span className="landing-preview__fact-value">4</span>
          </span>
          <span>
            <span className="landing-preview__fact-label">Done</span>
            <span className="landing-preview__fact-value">2</span>
          </span>
          <span>
            <span className="landing-preview__fact-label">Left</span>
            <span className="landing-preview__fact-value">2</span>
          </span>
        </div>
        <p className="landing-preview__note">Planned vs. done, every evening.</p>
      </div>
    </div>
  )
}
