import { useCallback, useRef, useState } from 'react'
import { useModalA11y } from '../../lib/useModalA11y.js'
import { CloseIcon } from '../icons.jsx'
import { SeriesScopeContext } from './seriesScope.js'

/* The "change a repeating item" question, asked by calendar drags: dropping
 * one occurrence of a series on a new day used to detach that day silently,
 * with no way to say "and every one after it". This is the promise-shaped
 * version of that choice — a drop handler awaits `ask(...)` and gets back
 * 'this' (detach just the dragged day, the historical behaviour),
 * 'following' (split the series at the dragged occurrence) or 'cancel'
 * (write nothing; the block never moved). Escape and the backdrop are the
 * cancel button, through the one modal contract every dialog uses.
 *
 * Without a provider (tests, the SSR smoke render) `useSeriesScope` is null
 * and callers fall back to 'this' — a drag there has no dialog to answer it,
 * and the old detach behaviour is the safe reading. */

function ScopeDialog({ title, message, onAnswer }) {
  const panelRef = useRef(null)
  useModalA11y(panelRef, { onClose: () => onAnswer('cancel') })

  return (
    <div
      className="modal modal--sheet"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onAnswer('cancel')}
    >
      <div ref={panelRef} className="modal__panel" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal__head">
          <h2 className="modal__title">{title}</h2>
          <button type="button" className="icon-button" onClick={() => onAnswer('cancel')} aria-label="Close">
            <CloseIcon />
          </button>
        </div>
        <div className="stack editor-stack">
          <p>{message}</p>
          <div className="modal__foot">
            <button type="button" className="ghost-button" onClick={() => onAnswer('cancel')}>
              Cancel
            </button>
            <button type="button" className="ghost-button" onClick={() => onAnswer('this')}>
              Only this one
            </button>
            <button type="button" className="primary-button" onClick={() => onAnswer('following')}>
              This and following
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function SeriesScopeProvider({ children }) {
  const [pending, setPending] = useState(null)
  const pendingRef = useRef(null)

  const ask = useCallback(
    (detail) =>
      new Promise((resolve) => {
        // A second ask while one is open answers the first as cancelled —
        // two scope questions at once can only confuse, and drops are serial.
        if (pendingRef.current) pendingRef.current.resolve('cancel')
        const entry = { ...detail, resolve }
        pendingRef.current = entry
        setPending(entry)
      }),
    [],
  )

  const answer = useCallback((value) => {
    const entry = pendingRef.current
    if (!entry) return
    pendingRef.current = null
    setPending(null)
    entry.resolve(value)
  }, [])

  return (
    <SeriesScopeContext.Provider value={ask}>
      {children}
      {pending && (
        <ScopeDialog title={pending.title} message={pending.message} onAnswer={answer} />
      )}
    </SeriesScopeContext.Provider>
  )
}
