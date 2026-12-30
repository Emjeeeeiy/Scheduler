import { createContext, useContext } from 'react'

/* The promise-shaped scope question (see SeriesScopeDialog.jsx): the context
 * lives here, apart from the dialog component, so the file that renders it
 * exports components only. `useSeriesScope` is the ask function itself —
 * `(detail) => Promise<'this' | 'following' | 'cancel'>` — or null where no
 * provider is mounted (tests, the SSR smoke render), which callers read as
 * the historical 'this' detach. */
const SeriesScopeContext = createContext(null)

export function useSeriesScope() {
  return useContext(SeriesScopeContext)
}

export { SeriesScopeContext }
