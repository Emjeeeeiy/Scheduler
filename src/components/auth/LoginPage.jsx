import { AuthPage } from './AuthPage.jsx'

/** `/login` — the login page. Its own address (shared, bookmarked, linked
    from notifications and the landing's Log in) rather than a state the
    sign-in screen could be left in. */
export function LoginPage() {
  return <AuthPage mode="login" />
}
