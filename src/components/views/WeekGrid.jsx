import { useMemo, useRef, useState } from 'react'
import { useSchedule } from '../../state/ScheduleContext.jsx'
import { useToast } from '../../state/ToastContext.jsx'
import { useSettings } from '../../state/SettingsContext.jsx'
import { useDayNotes } from '../../state/DayNotesContext.jsx'
import { useNow } from '../../lib/useNow.js'
import { FULL_DAY_END, FULL_DAY_START, hourMarks, visibleWindow } from '@cadence/shared/layout.js'
import { HEAVY_DAY_MIN, dayStats } from '@cadence/shared/stats.js'
import { packSpans } from '@cadence/shared/spans.js'
import { DRAG_EVENT, DRAG_TASK, hasDrag, readDrag } from '../../lib/dnd.js'
import { occurrenceMoveSplit, seriesMoveQuestion } from '../../lib/seriesDragScope.js'
import { useSeriesScope } from '../shell/seriesScope.js'
import { useCoarsePointer } from '../../lib/useCoarsePointer.js'
import { gridOpenMinute, useGridScroll } from '../../lib/useGridScroll.js'
import {
  dayOfMonth,
  daysBetween,
  durationLabel,
  formatWeekLabel,
  minToShortLabel,
  weekKeys,
  weekdayHeaders,
} from '@cadence/shared/date.js'
import { DayColumn } from '../calendar/DayColumn.jsx'
import { DAY_NOTE_WORDS, DayNoteMark } from '../calendar/DayNoteMark.jsx'
import { ChevronLeftIcon, ChevronRightIcon } from '../icons.jsx'
import { TagGlyph } from '../editors/TagGlyph.jsx'

const HOUR_HEIGHT = 52

/* The line a day tips from "full" to "heavy" — the same number TodayView
   already warns on ("that is a heavy day"), reused here rather than a second
   threshold, so a day reads the same way regardless of which view shows it. */

/* The all-day strip is wider than a month cell, so it can afford more lanes
   before folding anything away. */
const ALLDAY_BUDGET = 4

export function WeekGrid({ focusKey, onEdit, onCreate, onEditEvent, onCreateEvent, onFocusDay }) {
  const { tasksOn, eventsInRange, eventsOn, getTag, scheduleTask, splitTaskSeries, splitEventSeries, getSeries, getEventSeries, moveEvent } =
    useSchedule()
  const askScope = useSeriesScope()
  const { pushError } = useToast()
  const { settings } = useSettings()
  const { byDay: dayNotes } = useDayNotes()
  const now = useNow()
  const coarse = useCoarsePointer()
  const [dropKey, setDropKey] = useState(null)

  // Memoized on `focusKey`/`weekStartsOn` so this array's identity survives a
  // dropKey-only re-render (the pointer crossing cells during a drag) — that
  // stability is what lets rowEvents/spans below skip real recomputation
  // rather than just moving the freshly-allocated-array problem downstream.
  const keys = useMemo(
    () => weekKeys(focusKey, settings.weekStartsOn),
    [focusKey, settings.weekStartsOn],
  )
  const headers = useMemo(
    () => weekdayHeaders(settings.weekStartsOn),
    [settings.weekStartsOn],
  )
  const byDay = keys.map((key) => tasksOn(key))
  const eventsByDay = keys.map((key) => eventsOn(key))
  const dayTotals = byDay.map(dayStats)

  const weekPlannedMin = dayTotals.reduce((sum, stats) => sum + stats.plannedMin, 0)
  const heavyDays = dayTotals.filter((stats) => stats.plannedMin > HEAVY_DAY_MIN).length
  /* The how-to line under the grid is for a week with nothing on it — the moment
     someone is looking at an empty grid wondering what it wants. Once there is
     anything to look at it is chrome, and the cursor already says it. */
  const weekIsEmpty = byDay.every((list) => list.length === 0) && eventsByDay.every((list) => list.length === 0)

  /* One window across all seven days so the rows line up; widened to fit the
     earliest and latest thing scheduled anywhere in the week — events included,
     or a 6am meeting would be cropped out of the only view that would show it. */
  const gridEvents = eventsByDay
    .flat()
    .filter((e) => Number.isFinite(e.startMin) && e.startDate === e.endDate)
  /* The whole day, 12 AM to 11:59 PM, in a grid that scrolls inside the page and
     opens at the right hour (below). The day headers and the all-day row are
     outside that scroll area, so they stay put while the hours move. */
  const itemsInWeek = [...byDay.flat(), ...gridEvents]
  const [windowStart, windowEnd] = visibleWindow(itemsInWeek, FULL_DAY_START, FULL_DAY_END)
  const marks = hourMarks(windowStart, windowEnd)
  const bodyHeight = ((windowEnd - windowStart) / 60) * HOUR_HEIGHT
  const bodyScrollRef = useRef(null)
  useGridScroll(bodyScrollRef, {
    minute: gridOpenMinute({ isToday: keys.includes(now.key), nowMin: now.min, items: itemsInWeek }),
    windowStart,
    hourHeight: HOUR_HEIGHT,
    resetKey: keys[0],
  })

  const allDayByDay = byDay.map((tasks) => tasks.filter((t) => !Number.isFinite(t.startMin)))

  /* Everything that is not a single-day timed event draws as a bar up here
     rather than in the grid: an all-day thing has no place on a clock, and a
     multi-day one would have to be sliced at midnight to fit in a column. */
  // eventsInRange builds a fresh array on every call (no cache the way the
  // single-day eventsOn has), so memoizing it on the now-stable `keys` and
  // the `eventsInRange` function's own identity (stable for the current data
  // snapshot) is what actually stops it — and the packSpans call below it —
  // from redoing real work on a dropKey-only re-render.
  const rowEvents = useMemo(
    () =>
      eventsInRange(keys[0], keys[6]).filter(
        (e) => !Number.isFinite(e.startMin) || e.startDate !== e.endDate,
      ),
    [keys, eventsInRange],
  )
  const spans = useMemo(
    () => packSpans(keys, rowEvents, { contentBudget: ALLDAY_BUDGET }),
    [keys, rowEvents],
  )

  async function onDropOnAllDay(event, key) {
    if (hasDrag(event, DRAG_EVENT)) {
      event.preventDefault()
      setDropKey(null)
      const payload = readDrag(event, DRAG_EVENT)
      if (!payload?.id) return
      try {
        // A repeating occurrence dropped on another weekday may split the
        // series from the dragged day onward — asked, never assumed. No
        // dialog provider (tests/smoke) reads as 'this', the old detach.
        const target = occurrenceMoveSplit({
          id: payload.id,
          getSeries: getEventSeries,
          toKey: addDays(key, -(payload.grabOffsetDays ?? 0)),
        })
        if (target) {
          const answer = askScope ? await askScope(seriesMoveQuestion(target, 'event')) : 'this'
          if (answer === 'cancel') return
          if (answer === 'following') {
            await splitEventSeries(target.seriesId, {
              fromKey: target.fromKey,
              patch: {},
              recurrence: target.recurrence,
            })
            return
          }
        }
        await moveEvent(payload.id, key, payload.grabOffsetDays ?? 0)
      } catch (caught) {
        console.error('Could not move event.', caught)
        pushError('Could not move the event. Try again.')
      }
      return
    }
    if (!hasDrag(event, DRAG_TASK)) return
    event.preventDefault()
    setDropKey(null)
    const payload = readDrag(event, DRAG_TASK)
    if (!payload?.id) return
    try {
      const target = occurrenceMoveSplit({ id: payload.id, getSeries, toKey: key })
      if (target) {
        const answer = askScope ? await askScope(seriesMoveQuestion(target, 'task')) : 'this'
        if (answer === 'cancel') return
        if (answer === 'following') {
          await splitTaskSeries(target.seriesId, {
            fromKey: target.fromKey,
            patch: { date: key, startMin: null },
            recurrence: target.recurrence,
          })
          return
        }
      }
      /* Dropping a timed block up here strips its time — the gesture for "this
         is happening that day, but not at a particular hour", which previously
         had no home outside the editor. */
      await scheduleTask(payload.id, { date: key, startMin: null })
    } catch (caught) {
      console.error('Could not make the task all-day.', caught)
      pushError('Could not make the task all-day. Try again.')
    }
  }

  return (
    <section
      className="frame week"
      aria-label={`Week of ${formatWeekLabel(focusKey, settings.weekStartsOn)}`}
    >
      <p className="week__summary">
        {weekPlannedMin > 0 ? (
          <>
            <strong>{durationLabel(weekPlannedMin)}</strong> planned this week
          </>
        ) : (
          'Nothing planned this week yet'
        )}
        {heavyDays > 0 && (
          <span className="week__summary-heavy">
            {' '}
            · {heavyDays} heavy day{heavyDays === 1 ? '' : 's'}
          </span>
        )}
      </p>

      <div className="grid-scroll">
        <div className="week__inner">
          <div className="week__head">
            <div className="gutter-spacer" aria-hidden="true" />
            {keys.map((key, index) => {
              const stats = dayTotals[index]
              const isToday = key === now.key
              const isHeavy = stats.plannedMin > HEAVY_DAY_MIN
              const loadPct = Math.min(100, (stats.plannedMin / HEAVY_DAY_MIN) * 100)
              const eventCount = eventsByDay[index].length
              const hasNote = dayNotes.has(key)
              return (
                <button
                  key={key}
                  type="button"
                  className={`week__day${isToday ? ' week__day--today' : ''}`}
                  onClick={() => onFocusDay?.(key)}
                  title={`Open ${key}`}
                  /* The header is the weekday, the date and the load bar. The
                     hours and the event count it used to print under them are
                     still said — here, to anyone who asks, and in the Day view
                     it opens — rather than as a third line on every column.
                     Events get a count, not a second bar: they are not planned
                     work, and a capacity meter for them would invent a second
                     answer to "how full is this day". */
                  aria-label={[
                    `${headers[index]} ${dayOfMonth(key)}`,
                    stats.plannedMin > 0 ? `${durationLabel(stats.plannedMin)} planned` : null,
                    eventCount > 0 ? `${eventCount} event${eventCount === 1 ? '' : 's'}` : null,
                    hasNote ? DAY_NOTE_WORDS : null,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                >
                  {hasNote && <DayNoteMark />}
                  <span className="week__dow">{headers[index]}</span>
                  <span className="week__date">{dayOfMonth(key)}</span>
                  {stats.plannedMin > 0 && (
                    <span className="week__load-track" aria-hidden="true">
                      <span
                        className={`week__load-fill${isHeavy ? ' week__load-fill--heavy' : ''}`}
                        style={{ width: `${loadPct}%` }}
                      />
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {/* Always rendered, not gated on having content: it is a drop target,
              and a target that disappears when the last item leaves it cannot
              be dropped back onto. */}
          <div className="week__allday" style={{ '--lanes': spans.lanesUsed }}>
            <span className="gutter-spacer all-day__label" aria-hidden="true">
              All day
            </span>

            <div className="week__allday-track">
              {spans.segments.length > 0 && (
                <div className="week__spans" aria-hidden="true">
                  {spans.segments
                    .filter((segment) => segment.lane < spans.lanesUsed)
                    .map((segment) => {
                      const tag = getTag(segment.event.tagId)
                      const spanDays =
                        daysBetween(segment.event.startDate, segment.event.endDate) + 1
                      return (
                        <button
                          key={segment.event.id}
                          type="button"
                          draggable={!coarse}
                          onDragStart={(dragEvent) => {
                            dragEvent.dataTransfer.effectAllowed = 'move'
                            dragEvent.dataTransfer.setData(
                              DRAG_EVENT,
                              JSON.stringify({
                                id: segment.event.id,
                                grabOffsetDays: daysBetween(
                                  segment.event.startDate,
                                  keys[segment.startIndex],
                                ),
                              }),
                            )
                          }}
                          className={[
                            'week__span',
                            segment.continuesBefore ? 'week__span--from' : '',
                            segment.continuesAfter ? 'week__span--to' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          style={{
                            gridColumn: `${segment.startIndex + 1} / span ${
                              segment.endIndex - segment.startIndex + 1
                            }`,
                            gridRow: segment.lane + 1,
                            '--tag': tag?.color ?? 'var(--color-baseline)',
                          }}
                          onClick={() => onEditEvent?.(segment.event)}
                          title={[
                            segment.event.title,
                            spanDays > 1 ? `${spanDays} days` : 'All day',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        >
                          {segment.continuesBefore && (
                            <ChevronLeftIcon className="week__span-carry" width="10" height="10" />
                          )}
                          {tag?.icon && (
                            <TagGlyph tag={tag} variant="chip" className="week__span-icon" />
                          )}
                          <span className="week__span-title">{segment.event.title}</span>
                          {segment.continuesAfter && (
                            <ChevronRightIcon className="week__span-carry" width="10" height="10" />
                          )}
                        </button>
                      )
                    })}
                </div>
              )}

              <div className="week__allday-cells">
                {allDayByDay.map((list, index) => (
                  <div
                    key={keys[index]}
                    className={`week__allday-cell${
                      dropKey === keys[index] ? ' week__allday-cell--drop' : ''
                    }`}
                    onDragOver={(event) => {
                      if (!hasDrag(event, DRAG_TASK) && !hasDrag(event, DRAG_EVENT)) return
                      event.preventDefault()
                      setDropKey((current) => (current === keys[index] ? current : keys[index]))
                    }}
                    onDragLeave={() =>
                      setDropKey((current) => (current === keys[index] ? null : current))
                    }
                    onDrop={(event) => onDropOnAllDay(event, keys[index])}
                    onDoubleClick={() =>
                      onCreateEvent?.({ startDate: keys[index], endDate: keys[index] })
                    }
                  >
                    {list.map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        draggable={!coarse}
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = 'move'
                          event.dataTransfer.setData(
                            DRAG_TASK,
                            JSON.stringify({ id: task.id, grabOffsetMin: 0 }),
                          )
                        }}
                        className={`chip${task.done ? ' chip--done' : ''}`}
                        onClick={() => onEdit?.(task)}
                        title={task.title}
                      >
                        {task.title}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="week__scroll" ref={bodyScrollRef}>
            <div className="grid-body">
              <div className="gutter" style={{ height: `${bodyHeight}px` }} aria-hidden="true">
                {marks.map((min) => (
                  <div
                    key={min}
                    className="gutter__mark"
                    style={{ top: `${((min - windowStart) / (windowEnd - windowStart)) * 100}%` }}
                  >
                    {minToShortLabel(min)}
                  </div>
                ))}
              </div>

              <div className="grid-columns" style={{ height: `${bodyHeight}px` }}>
                {keys.map((key, index) => (
                  <DayColumn
                    key={key}
                    dateKey={key}
                    tasks={byDay[index]}
                    events={eventsByDay[index]}
                    windowStart={windowStart}
                    windowEnd={windowEnd}
                    hourMarkList={marks}
                    onCreate={onCreate}
                    onEdit={onEdit}
                    onEditEvent={onEditEvent}
                    nowMinute={key === now.key ? now.min : null}
                    peekOnTouch
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {weekIsEmpty && (
        <p className="week__hint">
          {coarse
            ? 'Tap a day to open it. Hold a block to move or resize it.'
            : 'Drag down an empty column to block out time · drag a block to move it, or its edges to resize'}
        </p>
      )}
    </section>
  )
}
