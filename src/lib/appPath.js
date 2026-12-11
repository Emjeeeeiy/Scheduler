/* Which surface an address names. There is still no router — the page is
   chosen once, at load, from the pathname, and in-app navigation below
   `/app` remains remembered state (`view` in App.jsx). The four addresses
   are real URLs now because the landing page, the install page, and the
   two auth pages are things a visitor can be sent, bookmark, or have a
   search engine index:
   `/` is the landing, `/login` and `/register` are the auth pages,
   `/install` is how the app gets onto a device, and
   `/app` is the signed-in shell the app used to serve at `/`.
   `?view=` and `?new=` are launch parameters on `/app` (and are forwarded
   there from `/` for links minted before the move); a hash is an in-page
   anchor on the landing and never part of the route.

   Vercel rewrites every unknown path without a dot to index.html
   (vercel.json), so without this check a mistyped address would quietly
   open the landing instead of saying it was wrong. A path with a dot
   (`/x.php`) never reaches the app at all and gets Vercel's own 404. */

/** The surfaces `App.jsx` can render, keyed by the address that names them. */
export const ROUTES = {
  LANDING: 'landing',
  LOGIN: 'login',
  REGISTER: 'register',
  APP: 'app',
  INSTALL: 'install',
  NOT_FOUND: 'not-found',
}

const BY_PATH = new Map([
  ['', ROUTES.LANDING],
  ['/', ROUTES.LANDING],
  ['/index.html', ROUTES.LANDING],
  ['/login', ROUTES.LOGIN],
  ['/register', ROUTES.REGISTER],
  ['/app', ROUTES.APP],
  ['/install', ROUTES.INSTALL],
])

/** Which surface `pathname` names. One trailing slash is forgiven
    (`/login/` is the login page — a copied link should not 404 for it),
    and the query and hash are never part of the pathname the caller
    passes (`location.pathname` already excludes both). */
export function routeFromPath(pathname) {
  if (typeof pathname !== 'string') return ROUTES.NOT_FOUND
  const path =
    pathname.length > 1 && pathname.endsWith('/') && !pathname.endsWith('//')
      ? pathname.slice(0, -1)
      : pathname
  return BY_PATH.get(path) ?? ROUTES.NOT_FOUND
}

/** Whether `pathname` is the signed-in app's address. Kept for callers
    that only care about that one question (the launch-parameter reader
    in App.jsx runs only there). */
export function isAppPath(pathname) {
  return routeFromPath(pathname) === ROUTES.APP
}
