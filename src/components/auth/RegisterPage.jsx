import { AuthPage } from './AuthPage.jsx'

/** `/register` — where the landing's Get started lands. Its own address so
    the hero's one action is a link a visitor can copy, middle-click, or
    land on from a shared invitation. */
export function RegisterPage() {
  return <AuthPage mode="register" />
}
