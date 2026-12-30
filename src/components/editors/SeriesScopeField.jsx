/* Which part of a repeating item a save applies to, as the filter-chip
 * group the Priority field already uses. Two questions share it: an
 * occurrence editor asks "only this day / this and following", a series
 * editor asks "all occurrences / from today onward". The hint under the
 * chips is where each editor states, in its own computed words, what the
 * chosen scope will actually do — the choice is only ever offered at save
 * time, never inferred silently. */

export function SeriesScopeField({ value, onChange, options, hint }) {
  return (
    <div className="field">
      <span className="field__label">Apply changes to</span>
      <div className="filter-row" role="group" aria-label="Apply changes to">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`filter-chip${value === option.value ? ' filter-chip--on' : ''}`}
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {hint && <span className="field__hint">{hint}</span>}
    </div>
  )
}
