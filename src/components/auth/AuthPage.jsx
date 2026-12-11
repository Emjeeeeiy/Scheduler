import { useEffect, useState } from 'react'
import { useAuth } from '../../state/AuthContext.jsx'
import { usePushNotifications } from '../../lib/usePushNotifications.js'
import { rememberMeChoice } from '../../lib/sessionHint.js'
import { LoginForm } from './LoginForm.jsx'
import { RegisterForm } from './RegisterForm.jsx'
import { ForgotPasswordForm } from './ForgotPasswordForm.jsx'
import { LegalModal } from './LegalModal.jsx'
import { DotField } from '../shell/DotField.jsx'
import { GoogleIcon, WarningIcon } from '../icons.jsx'

/* The two auth pages, `/login` and `/register`, share this shell: the
   wordmark topbar (now a link home to the landing, with the other page as
   its action), the dot field stepped back behind the form, and the same
   centred, unboxed panel the sign-in screen always had. What changed when
   the hero became the landing page is only that hero and form are no
   longer two states of one screen swapped by dots — each form has its own
   address, and switching between them is a real navigation (plain anchors,
   so Back, middle-click and a shared link all work), drawn as the phone's
   Log in | Sign up row at the top of the panel.

   Password reset stays a sub-state of the login page rather than a third
   address: nothing links to it from outside, and it has its own way back.

   A signed-in visitor never sees this screen: App's gate forwards /login
   and /register to /app before rendering, and the effect below covers a
   sign-in that completes while the page is up (the Google popup returns
   here), which is the one arrival the gate cannot catch. */
export function AuthPage({ mode }) {
  const { user, signIn, error, clearError } = useAuth()
  const [forgot, setForgot] = useState(false)
  const [legalOpen, setLegalOpen] = useState(null)
  const [remindersOff, setRemindersOff] = useState(false)
  const push = usePushNotifications()

  const isRegister = mode === 'register'
  const showingForgot = !isRegister && forgot

  /* Signing in while standing on this page (Google's popup lands back
     here). A full replace, so Back does not return to a form the person
     has already submitted. */
  useEffect(() => {
    if (user) window.location.replace('/app')
  }, [user])

  /* One index.html serves every route, so the tab title is set here (the
     404 page does the same) and put back on the way out. */
  useEffect(() => {
    const previous = document.title
    document.title = isRegister ? 'Create account · Cadence' : 'Log in · Cadence'
    return () => {
      document.title = previous
    }
  }, [isRegister])

  async function turnOffReminders() {
    if (await push.disable()) setRemindersOff(true)
  }

  function switchToForgot() {
    clearError?.()
    setForgot(true)
  }

  function switchToLogin() {
    clearError?.()
    setForgot(false)
  }

  return (
    <div className="auth-shell auth-shell--page">
      <header className="auth-topbar">
        <a className="auth-topbar__brand landing-brand" href="/" aria-label="Cadence home">
          <span className="auth-hero__name">Cadence</span>
        </a>
        <a
          className="auth-topbar__action landing-topbar__action"
          href={isRegister ? '/login' : '/register'}
        >
          {isRegister ? 'Log in' : 'Sign up'}
        </a>
      </header>

      <main className="auth-body auth-body--page">
        <DotField />
        <div className="auth-panel auth-panel--page">
          <div className="auth-panel__inner">
            {!showingForgot && (
              <nav className="pane-tabs-band auth-tabs" aria-label="Account">
                <div className="view-tabs pane-tabs">
                  <a
                    className={`view-tabs__tab pane-tabs__tab${!isRegister ? ' view-tabs__tab--active' : ''}`}
                    href="/login"
                    aria-current={!isRegister ? 'page' : undefined}
                  >
                    Log in
                  </a>
                  <a
                    className={`view-tabs__tab pane-tabs__tab${isRegister ? ' view-tabs__tab--active' : ''}`}
                    href="/register"
                    aria-current={isRegister ? 'page' : undefined}
                  >
                    Sign up
                  </a>
                </div>
              </nav>
            )}

            <div className="auth-panel__head">
              <h1 className="auth-panel__title">
                {showingForgot ? 'Reset your password' : isRegister ? 'Sign up' : 'Log in'}
              </h1>
              <p className="auth-panel__lead">
                {showingForgot
                  ? 'Enter the email on your account.'
                  : isRegister
                    ? 'Enter your details to create your account.'
                    : 'Enter your details to access your account.'}
              </p>
            </div>

            {/* A password reset has nothing to do with Google sign-in, which
                never has a password to reset — so this and the divider only
                belong on the two forms that do use one. */}
            {!showingForgot && (
              <>
                <button
                  type="button"
                  className="google-button"
                  onClick={() => signIn({ rememberMe: rememberMeChoice() })}
                >
                  <GoogleIcon /> Sign in with Google
                </button>

                <div className="auth-divider" role="presentation">
                  <span>or</span>
                </div>
              </>
            )}

            {isRegister ? (
              <RegisterForm onOpenLegal={setLegalOpen} />
            ) : showingForgot ? (
              <ForgotPasswordForm onSwitchToLogin={switchToLogin} />
            ) : (
              <LoginForm onForgotPassword={switchToForgot} />
            )}

            {error && (
              <p className="banner banner--error" role="alert">
                <WarningIcon className="banner__icon" /> {error}
              </p>
            )}

            {!isRegister && !showingForgot && (
              <p className="auth-panel__note">
                Your schedule is private to your account.{' '}
                <button type="button" className="link-button" onClick={() => setLegalOpen('privacy')}>
                  Privacy Policy
                </button>
              </p>
            )}
          </div>
        </div>
      </main>

      {legalOpen && (
        <LegalModal kind={legalOpen} onClose={() => setLegalOpen(null)} onNavigate={setLegalOpen} />
      )}

      {/* Outside the panel on purpose, and on the login page only: signing
          out deliberately leaves this device's push subscription alone, so
          "stop my reminders" has to be on the screen you land on after
          signing out — not behind a login you may not want to do. */}
      {!isRegister && (push.subscribed || (remindersOff && !push.subscribed)) && (
        <div className="auth-notice">
          {push.subscribed && (
            <p role="status">
              Reminders are still on for this device.{' '}
              <button type="button" className="link-button" onClick={turnOffReminders} disabled={push.busy}>
                Turn off
              </button>
            </p>
          )}
          {remindersOff && !push.subscribed && (
            <p role="status">Reminders are off for this device.</p>
          )}
        </div>
      )}
    </div>
  )
}
