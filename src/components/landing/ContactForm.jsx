import { useState } from 'react'
import { sendContactMessage } from '../../lib/contactMessage.js'
import { CONTACT_EMAIL } from '../../lib/legalContent.js'
import { WarningIcon } from '../icons.jsx'

const TYPES = [
  { value: 'contact', label: 'Contact' },
  { value: 'feedback', label: 'Feedback' },
  { value: 'bug', label: 'Bug report' },
]

/** The footer contact form: one form for a question, an impression, or
    something broken, told apart by its Type rather than by three forms
    doing the same thing. It posts straight to Web3Forms (lib/contactMessage
    .js), which emails the owner — deliberately not through /api or callApi:
    a visitor on the landing page has no account and no token, there is no
    server of ours in this path to rate-limit or log anything, and
    Web3Forms' own bot checks (plus the honeypot below) are the spam
    surface. A send that fails (offline, the endpoint refusing the key) says
    so and offers the direct address instead of a dead end. */
export function ContactForm() {
  const [type, setType] = useState('contact')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [website, setWebsite] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [sent, setSent] = useState(false)
  const [failed, setFailed] = useState(false)

  async function onSubmit(event) {
    event.preventDefault()
    if (submitting) return
    setFailed(false)
    // Honeypot: no person ever sees the field, so anything in it is a bot —
    // accept silently and send nothing, as the server route it replaced did.
    if (website.trim()) {
      setSent(true)
      return
    }
    setSubmitting(true)
    try {
      const typeLabel = TYPES.find((option) => option.value === type)?.label ?? 'Contact'
      const sentOk = await sendContactMessage({ typeLabel, name, email, message })
      if (sentOk) {
        setSent(true)
      } else {
        console.error('Could not send the contact message.')
        setFailed(true)
      }
    } catch (caught) {
      console.error('Could not send the contact message.', caught)
      setFailed(true)
    } finally {
      setSubmitting(false)
    }
  }

  function reset() {
    setSent(false)
    setFailed(false)
    setName('')
    setEmail('')
    setMessage('')
    setWebsite('')
    setType('contact')
  }

  if (sent) {
    return (
      <div className="landing-contact__done">
        <p role="status">
          Thanks — your message is on its way. We’ll reply to{' '}
          <span className="landing-contact__address">{email}</span> if a reply is needed.
        </p>
        <button type="button" className="ghost-button" onClick={reset}>
          Send another
        </button>
      </div>
    )
  }

  return (
    <form className="landing-contact__form" onSubmit={onSubmit}>
      <div className="field-row">
        <label className="field">
          <span className="field__label">Type</span>
          <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
            {TYPES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">Name <span className="field__hint">(optional)</span></span>
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            placeholder="Your name"
            maxLength={100}
          />
        </label>
      </div>

      <label className="field">
        <span className="field__label">Email</span>
        <input
          type="email"
          className="input"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          placeholder="you@example.com"
          required
        />
        <span className="field__hint">Only used to reply to this message.</span>
      </label>

      <label className="field">
        <span className="field__label">Message</span>
        <textarea
          className="input input--area landing-contact__message"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="What’s on your mind?"
          maxLength={2000}
          rows={5}
          required
        />
      </label>

      {/* Honeypot: a field no person sees or tabs to. A bot that fills every
          field in the form files it; the route accepts and discards it. */}
      <div className="landing-contact__honeypot" aria-hidden="true">
        <label>
          Website
          <input
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
          />
        </label>
      </div>

      {failed && (
        <p className="banner banner--error" role="alert">
          <WarningIcon className="banner__icon" />
          <span>
            Could not send just now. Write directly to{' '}
            <a className="link-button" href={`mailto:${CONTACT_EMAIL}`}>
              {CONTACT_EMAIL}
            </a>
            .
          </span>
        </p>
      )}

      <button type="submit" className="primary-button primary-button--lg landing-contact__submit" disabled={submitting}>
        {submitting ? 'Sending…' : 'Send message'}
      </button>
    </form>
  )
}
