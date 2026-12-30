/* What a calendar drop of one repeating occurrence needs to ask.
 *
 * Dropping an occurrence on another weekday has always detached just the
 * dragged day — the right default, but now also a choice: "this and
 * following" splits the series at the dragged occurrence (the shared
 * recurrenceForMove rule), leaving everything before it untouched. This
 * helper is the pure half — given the dragged id, a series lookup and the
 * drop day, say whether the drop even crosses a weekday (same-weekday drops
 * keep the old silent detach: nothing about the pattern changed) and what
 * the split would look like, in words for the dialog. The asking itself is
 * SeriesScopeDialog's promise; the writing is ScheduleContext's split. */

import { formatDayLabel, weekdayOf } from '@cadence/shared/date.js'
import {
  nextOccurrenceOnOrAfter,
  parseOccurrenceId,
  recurrenceForMove,
  recurrenceLabel,
} from '@cadence/shared/recurrence.js'

export function occurrenceMoveSplit({ id, getSeries, toKey }) {
  const parsed = parseOccurrenceId(id)
  if (!parsed || !getSeries || !toKey) return null
  const series = getSeries(parsed.seriesId)
  if (!series?.recurrence) return null
  if (weekdayOf(toKey) === weekdayOf(parsed.dateKey)) return null
  const recurrence = recurrenceForMove(series.recurrence, parsed.dateKey, toKey)
  if (!recurrence) return null
  return { seriesId: parsed.seriesId, fromKey: parsed.dateKey, recurrence, series }
}

/** The dialog's question for a split target: what each answer does, with the
    new pattern named and dated, so the choice is informed before it writes. */
export function seriesMoveQuestion(target, kindWord) {
  const first = nextOccurrenceOnOrAfter(target.recurrence, target.fromKey)
  return {
    title: `Move “${target.series.title}”?`,
    message:
      `This ${kindWord} repeats as ${recurrenceLabel(target.series.recurrence).toLowerCase()}. ` +
      `Only this one moves just the dragged day. This and following starts a new pattern ` +
      `from ${first ? formatDayLabel(first) : 'here'}: ${recurrenceLabel(target.recurrence).toLowerCase()} — ` +
      `everything before it stays as it was.`,
  }
}
