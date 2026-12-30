import { useEffect, useRef, useState } from 'react'
import { useSchedule } from '../../state/ScheduleContext.jsx'
import { useAuth } from '../../state/AuthContext.jsx'
import { useSettings } from '../../state/SettingsContext.jsx'
import { useToast } from '../../state/ToastContext.jsx'
import { useNow } from '../../lib/useNow.js'
import { formatDayLabel, minToTimeValue, relativeDayLabel, timeValueToMin, todayKey } from '@cadence/shared/date.js'
import { planningSlots } from '@cadence/shared/autoSchedule.js'
import {
  nextOccurrenceOnOrAfter,
  normalizeRecurrence,
  recurrenceForMove,
  recurrenceLabel,
} from '@cadence/shared/recurrence.js'
import { useModalA11y } from '../../lib/useModalA11y.js'
import { enrichEventAi } from '../../lib/aiClient.js'
import { CloseIcon, RepeatIcon } from '../icons.jsx'
import { AiSuggestionPanel } from './AiSuggestionPanel.jsx'
import { EditorKindToggle } from './EditorKindToggle.jsx'
import { RepeatPicker } from './RepeatPicker.jsx'
import { SeriesScopeField } from './SeriesScopeField.jsx'
import { TagGlyph } from './TagGlyph.jsx'
import { TagSelect } from './TagSelect.jsx'
import { VerifyNotice } from '../shell/VerifyNotice.jsx'

/* Its own component rather than a branch inside TaskEditor. TaskEditor already
   resolves three cases — an ordinary task, the rule behind a repeating one, and
   a single day of that rule — with interlocking conditions about recurrence and
   overrides. Adding a task-vs-event axis would make that a six-way matrix for
   the sake of a form that shares little field logic: an event has no duration
   preset and no done state, and it has an end date that a task does not.
   Keeping them apart also means none of this can regress detaching.

   The two do now share a Repeat control, which is a component (RepeatPicker)
   rather than a reason to merge the forms — the rule vocabulary is identical,
   everything around it is not. */
export function EventEditor({ editor, onClose, onChangeKind }) {
  const { addEvent, updateEvent, removeEvent, restoreItem, splitEventSeries, tags, events, tasksOn, eventsOn } = useSchedule()
  const { settings } = useSettings()
  const { emailVerified } = useAuth()
  const { pushError, pushUndo } = useToast()
  const now = useNow()
  const isEdit = editor.mode === 'edit'
  const source = isEdit ? editor.event : editor.draft

  /* Same three-way split TaskEditor makes: an ordinary event, the rule behind
     a repeating one, or a single day of that rule. Only the first two own a
     repeat setting — a day cannot decide how often its series comes round. */
  const isOccurrence = Boolean(source.seriesId)
  const isSeries = Boolean(source.recurrence) && !isOccurrence

  const [title, setTitle] = useState(source.title ?? '')
  const [notes, setNotes] = useState(source.notes ?? '')
  const [startDate, setStartDate] = useState(source.startDate ?? '')
  const [endDate, setEndDate] = useState(source.endDate ?? source.startDate ?? '')
  const [startTime, setStartTime] = useState(
    Number.isFinite(source.startMin) ? minToTimeValue(source.startMin) : '',
  )
  const [endTime, setEndTime] = useState(
    Number.isFinite(source.endMin) ? minToTimeValue(source.endMin) : '',
  )
  const [tagId, setTagId] = useState(source.tagId ?? '')
  const [repeat, setRepeat] = useState(isSeries ? source.recurrence : null)
  // Which part of the series a save applies to — the historical defaults
  // (one day for an occurrence, all of it for the series) until the person
  // chooses the split instead. See SeriesScopeField.
  const [scope, setScope] = useState(isSeries ? 'all' : 'this')
  const [saving, setSaving] = useState(false)

  /* AI enrichment, the TaskEditor pattern narrowed to an event's fields: one
     debounced call per title (cached for this editor's lifetime), asked only
     when something is still empty and the account may use AI, and offered in
     a review panel + a tag "Use X?" — never applied silently. The history is
     this account's own events (titles, tags, lengths — never notes), and the
     free windows are the picked day's, narrowed by working hours like every
     other planner suggestion. A single occurrence's day is fixed by its
     series, so its time counts as already spoken for, exactly as TaskEditor
     treats a task occurrence. */
  const filled = {
    time: isOccurrence || Boolean(startTime),
    tagId: Boolean(tagId),
    notes: Boolean(notes.trim()),
  }
  const wantsEnrichment = title.trim().length >= 3 && Object.values(filled).some((v) => !v)
  const shouldEnrich = wantsEnrichment && emailVerified
  const normalizedTitle = title.trim().toLowerCase()
  const [enrichCache, setEnrichCache] = useState(() => new Map())
  const [pendingTitle, setPendingTitle] = useState(null)
  const cachedEnrichment = shouldEnrich ? enrichCache.get(normalizedTitle) : undefined
  const isEnriching = shouldEnrich && pendingTitle === normalizedTitle
  // Content key, not the tags array: a fresh reference on every snapshot would
  // restart the debounce and fire overlapping requests (TaskEditor's comment
  // on the same fix has the whole story).
  const tagsKey = tags.map((t) => `${t.id}:${t.name}`).join('|')

  useEffect(() => {
    if (!shouldEnrich || enrichCache.has(normalizedTitle)) return undefined

    let cancelled = false
    const timer = setTimeout(async () => {
      setPendingTitle(normalizedTitle)
      const forDate = startDate || todayKey()
      const fromMin = forDate === now.key ? now.min : 0
      const excludeId = isEdit && !isOccurrence ? editor.event.id : null
      const dayItems = (key) => [
        ...tasksOn(key).filter((t) => t.id !== excludeId),
        ...eventsOn(key).filter(
          (e) => e.id !== excludeId && Number.isFinite(e.startMin) && e.startDate === e.endDate,
        ),
      ]
      const slots = planningSlots({ dayItems, key: forDate, workingHours: settings.workingHours, fromMin })
      const history = [...events]
        .filter((e) => e.id !== excludeId)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 15)
        .map((e) => ({ title: e.title, tagId: e.tagId, durationMin: e.durationMin, startMin: e.startMin }))

      const result = await enrichEventAi({
        title: title.trim(),
        today: todayKey(),
        tags: tags.map((t) => ({ id: t.id, name: t.name })),
        slots: slots.map((s) => ({ startMin: s.startMin, endMin: s.endMin })),
        history,
        filled,
      })
      if (!cancelled) {
        setEnrichCache((prev) => new Map(prev).set(normalizedTitle, result ? { ...result, forDate } : null))
        setPendingTitle((prev) => (prev === normalizedTitle ? null : prev))
      }
    }, 500)
    return () => {
      cancelled = true
      clearTimeout(timer)
      setPendingTitle((prev) => (prev === normalizedTitle ? null : prev))
    }
    // enrichCache deliberately excluded, as in TaskEditor: everything else is
    // read fresh inside the timer rather than tracked as a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldEnrich, normalizedTitle, title, tagsKey, startDate])

  const aiSuggestedTag =
    !tagId && cachedEnrichment?.tagId ? (tags.find((t) => t.id === cachedEnrichment.tagId) ?? null) : null
  const aiTimeSuggestion =
    !filled.time && cachedEnrichment?.startMin != null && cachedEnrichment?.durationMin
      ? { date: cachedEnrichment.forDate, startMin: cachedEnrichment.startMin, durationMin: cachedEnrichment.durationMin }
      : null
  const aiNotesSuggestion = !filled.notes && cachedEnrichment?.notes ? cachedEnrichment.notes : null
  const hasAiSuggestions = Boolean(aiTimeSuggestion || aiNotesSuggestion)
  const [dismissedTitle, setDismissedTitle] = useState(null)
  const showAiPanel = hasAiSuggestions && dismissedTitle !== normalizedTitle

  function applyAiSuggestions() {
    if (aiTimeSuggestion) {
      if (!startDate) setStartDate(aiTimeSuggestion.date)
      setStartTime(minToTimeValue(aiTimeSuggestion.startMin))
      const end = aiTimeSuggestion.startMin + aiTimeSuggestion.durationMin
      // Past the last minute of the day there is no end time to prefill; the
      // empty field's own reading (one hour) is the honest remainder.
      setEndTime(end <= 1439 ? minToTimeValue(end) : '')
    }
    if (aiNotesSuggestion) setNotes(aiNotesSuggestion)
    setDismissedTitle(normalizedTitle)
  }

  const titleRef = useRef(null)
  const panelRef = useRef(null)
  useModalA11y(panelRef, { onClose, initialFocusRef: titleRef })

  const multiDay = Boolean(endDate) && endDate > startDate

  /* What "this and following" will do, computed from the form as it stands —
     the twin of TaskEditor's preview. */
  function followingPreview() {
    const fromKey = isOccurrence ? source.occurrenceDate : todayKey()
    const rule = isOccurrence
      ? recurrenceForMove(source.recurrence, source.occurrenceDate, startDate || source.occurrenceDate)
      : repeat && !multiDay
        ? normalizeRecurrence({ ...repeat, anchor: startDate || todayKey() }, startDate || todayKey())
        : null
    if (!rule) return 'The repeat ends here; earlier days stay as they were.'
    const first = nextOccurrenceOnOrAfter(rule, fromKey)
    return first
      ? `Earlier days stay as they were. From ${formatDayLabel(first)}: ${recurrenceLabel(rule).toLowerCase()}.`
      : 'Earlier days stay as they were.'
  }

  /* One Undo for a split: take the new series down (soft-delete via
     removeEvent, recoverable from Trash) and restore the old document. */
  function offerSplitUndo(result, message) {
    pushUndo(message, async () => {
      try {
        if (result.newId) await removeEvent(result.newId)
        await updateEvent(result.id, result.previous)
      } catch (caught) {
        console.error('Could not undo the series change.', caught)
        pushError('Could not undo that series change.')
      }
    })
  }

  async function onSubmit(event) {
    event.preventDefault()
    if (saving) return
    const trimmed = title.trim()
    if (!trimmed) {
      titleRef.current?.focus()
      return
    }
    if (!startDate) return

    const startMin = startTime ? timeValueToMin(startTime) : null
    const payload = {
      title: trimmed,
      notes: notes.trim(),
      startDate,
      // An end before its start is a typo, not an intention; collapse to the
      // single day rather than refusing the save and losing the rest of it.
      endDate: endDate && endDate > startDate ? endDate : startDate,
      startMin,
      /* An end time only means something within one day. Across a range the
         bar covers whole days and a clock time could not say which day it
         belonged to, so it is dropped rather than stored to be ignored. */
      endMin: !multiDay && startMin !== null && endTime ? timeValueToMin(endTime) : null,
      tagId: tagId || null,
    }

    if (!isOccurrence) {
      // A span cannot repeat, so stretching an event across days drops the
      // rule rather than storing one that normalizeEvent would discard on read.
      payload.recurrence = multiDay || !repeat ? null : { ...repeat, anchor: startDate }
      /* Exceptions belong to a rule. Turning repeating off, or on for the first
         time, starts from none; an existing rule keeps the days already taken
         out of it. */
      if (!payload.recurrence || !isSeries) payload.overrides = {}
    }

    setSaving(true)
    try {
      if (isEdit && scope === 'following') {
        const result = isOccurrence
          ? await splitEventSeries(source.seriesId, {
              fromKey: source.occurrenceDate,
              patch: payload,
              recurrence: recurrenceForMove(source.recurrence, source.occurrenceDate, startDate || source.occurrenceDate),
            })
          : await splitEventSeries(editor.event.id, {
              fromKey: todayKey(),
              patch: payload,
              recurrence: payload.recurrence ?? null,
            })
        if (!result) throw new Error('Could not split the series.')
        offerSplitUndo(
          result,
          isOccurrence
            ? `Changed from ${formatDayLabel(source.occurrenceDate)} onward.`
            : 'Changed from today onward.',
        )
      } else if (isEdit) await updateEvent(editor.event.id, payload)
      else await addEvent(payload)
      onClose()
    } catch (caught) {
      console.error('Could not save event.', caught)
      pushError('Could not save the event. Try again.')
      setSaving(false)
    }
  }

  async function onDelete() {
    // Same reasoning as TaskEditor's onDelete: a single detached day isn't a
    // document, so only a genuine document delete (an ordinary event, or a
    // whole series) offers Undo.
    const deleted = !isOccurrence ? editor.event : null
    try {
      await removeEvent(editor.event.id)
      onClose()
      if (deleted) {
        // Undo clears the Trash stamp on the document that is still there —
        // writing the snapshot back would create a second copy of it.
        pushUndo(`Deleted "${deleted.title}".`, async () => {
          try {
            await restoreItem('event', deleted.id)
          } catch (caught) {
            console.error('Could not restore the event.', caught)
            pushError('Could not restore the event. It is still in the Trash.')
          }
        })
      }
    } catch (caught) {
      console.error('Could not delete event.', caught)
      pushError('Could not delete the event. Try again.')
    }
  }

  const heading = isEdit
    ? isOccurrence
      ? 'Edit this day'
      : isSeries
        ? 'Edit repeating event'
        : 'Edit event'
    : 'New event'

  return (
    <div
      className="modal"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div ref={panelRef} className="modal__panel" role="dialog" aria-modal="true" aria-label={heading}>
        <form onSubmit={onSubmit}>
          <div className="modal__head">
            <h2 className="modal__title">{heading}</h2>
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
              <CloseIcon />
            </button>
          </div>

          {!isEdit && <EditorKindToggle kind="event" onChangeKind={onChangeKind} />}

          {isOccurrence && (
            <p className="series-note">
              <RepeatIcon className="series-note__mark" />
              <span className="series-note__text">
                One day of a repeating event.{' '}
                {scope === 'following' ? (
                  <>
                    Saving splits <strong>{recurrenceLabel(source.recurrence).toLowerCase()}</strong> here: earlier
                    days stay, this day and later ones get your changes.
                  </>
                ) : (
                  <>
                    Saving changes this day only and leaves the rest of{' '}
                    <strong>{recurrenceLabel(source.recurrence).toLowerCase()}</strong> alone.
                  </>
                )}
              </span>
            </p>
          )}

          <div className="stack editor-stack">
            <div className="editor-section">
              <label className="field">
                <span className="field__label">Title</span>
                <input
                  ref={titleRef}
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="What is happening?"
                  maxLength={200}
                />
              </label>

              {isEnriching && !showAiPanel && <p className="ai-suggest__thinking">Checking for AI suggestions…</p>}

              {wantsEnrichment && !emailVerified && (
                <VerifyNotice compact>
                  Confirm your email address to get AI suggestions — the link is in the email we sent when you signed
                  up.
                </VerifyNotice>
              )}

              {showAiPanel && (
                <AiSuggestionPanel
                  time={aiTimeSuggestion}
                  notes={aiNotesSuggestion}
                  onApply={applyAiSuggestions}
                  onDismiss={() => setDismissedTitle(normalizedTitle)}
                />
              )}
            </div>

            <div className="editor-section">
              <span className="editor-section__label">Schedule</span>

              <div className="field-row">
                <label className="field">
                  <span className="field__label">Starts</span>
                  <input
                    type="date"
                    className="input"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value)
                      // Dragging the start past the end would leave an impossible
                      // range on screen until the user noticed; carry the end along.
                      if (endDate && e.target.value > endDate) setEndDate(e.target.value)
                    }}
                  />
                </label>

                <label className="field">
                  <span className="field__label">Ends</span>
                  <input
                    type="date"
                    className="input"
                    value={endDate}
                    min={startDate || undefined}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                  <span className="field__hint">
                    {multiDay ? 'Runs across several days' : 'Ends the same day'}
                  </span>
                </label>
              </div>

              <div className="field-row">
                <label className="field">
                  <span className="field__label">Start time</span>
                  <input
                    type="time"
                    className="input"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    step={900}
                  />
                  <span className="field__hint">{startTime ? 'Timed' : 'Empty means all day'}</span>
                </label>

                <label className="field">
                  <span className="field__label">End time</span>
                  <input
                    type="time"
                    className="input"
                    value={endTime}
                    disabled={!startTime || multiDay}
                    onChange={(e) => setEndTime(e.target.value)}
                    step={900}
                  />
                  <span className="field__hint">
                    {multiDay
                      ? 'A run of days covers them whole'
                      : startTime
                        ? 'Empty means an hour'
                        : 'Give it a start time first'}
                  </span>
                </label>
              </div>

              {!isOccurrence && (
                <RepeatPicker
                  date={startDate}
                  recurrence={multiDay ? null : repeat}
                  onChange={setRepeat}
                  disabled={multiDay}
                  hint={
                    multiDay
                      ? 'A run of days cannot repeat — it would have to say which day of which occurrence you meant. Set the end back to the start date to repeat it.'
                      : !startDate
                        ? 'Pick a start date first — a repeat needs a day to run from.'
                        : repeat
                          ? `${recurrenceLabel(repeat)}, from ${relativeDayLabel(startDate).toLowerCase()} on. Move or delete any single one without touching the rest.`
                          : 'Happens once, on the day above.'
                  }
                />
              )}

              {isEdit && (isOccurrence || isSeries) && (
                <SeriesScopeField
                  value={scope}
                  onChange={setScope}
                  options={
                    isOccurrence
                      ? [
                          { value: 'this', label: 'Only this day' },
                          { value: 'following', label: 'This and following' },
                        ]
                      : [
                          { value: 'all', label: 'All occurrences' },
                          { value: 'following', label: 'From today onward' },
                        ]
                  }
                  hint={
                    scope === 'following'
                      ? followingPreview()
                      : isOccurrence
                        ? 'The rest of the series keeps its day and time.'
                        : 'Every day this event ever had, past days included, gets these changes.'
                  }
                />
              )}
            </div>

            <div className="editor-section">
              <span className="editor-section__label">Details</span>

              <label className="field">
                <span className="field__label">Tag</span>
                <TagSelect tags={tags} value={tagId} onChange={setTagId} />
                {aiSuggestedTag && (
                  <button
                    type="button"
                    className="tag-suggest"
                    onClick={() => setTagId(aiSuggestedTag.id)}
                    title="AI suggestion — based on how you've filed similar events"
                  >
                    <TagGlyph tag={aiSuggestedTag} variant="swatch" className="tag-swatch tag-swatch--sm" />
                    Use {aiSuggestedTag.name}?
                  </button>
                )}
              </label>

              <label className="field">
                <span className="field__label">Notes</span>
                <textarea
                  className="input input--area"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  placeholder="Optional"
                />
              </label>
            </div>
          </div>

          <div className="modal__foot">
            {isEdit && (
              <button type="button" className="danger-button" onClick={onDelete}>
                Delete
              </button>
            )}
            <span className="modal__spacer" />
            <span className="modal__note">
              {startDate ? relativeDayLabel(startDate) : 'Pick a day'}
            </span>
            <button type="button" className="ghost-button" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={saving || !startDate}>
              {saving ? 'Saving…' : isEdit ? 'Save' : 'Add event'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
