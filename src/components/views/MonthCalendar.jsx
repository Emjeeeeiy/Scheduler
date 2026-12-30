import { useMemo, useState } from 'react'
import { useSchedule } from '../../state/ScheduleContext.jsx'
import { useToast } from '../../state/ToastContext.jsx'
import { useSettings } from '../../state/SettingsContext.jsx'
import { useDayNotes } from '../../state/DayNotesContext.jsx'
import { useNow } from '../../lib/useNow.js'
import { DRAG_EVENT, DRAG_TASK, hasDrag, readDrag } from '../../lib/dnd.js'
import { occurrenceMoveSplit, seriesMoveQuestion } from '../../lib/seriesDragScope.js'
import { useSeriesScope } from '../shell/seriesScope.js'
import { useCoarsePointer } from '../../lib/useCoarsePointer.js'
import { packSpans } from '@cadence/shared/spans.js'
import {
  addDays,
  dayOfMonth,
  daysBetween,
  durationLabel,
  formatMonthLabel,
  minToLabel,
  monthOf,
  monthGrid,
  weekdayHeaders,
} from '@cadence/shared/date.js'
import { dayStats } from '@cadence/shared/stats.js'
import { recurrenceLabel } from '@cadence/shared/recurrence.js'
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from '../icons.jsx'
import { TagGlyph } from '../editors/TagGlyph.jsx'
import { DayPeek } from '../calendar/DayPeek.jsx'
import { DAY_NOTE_WORDS, DayNoteMark } from '../calendar/DayNoteMark.jsx'

/* How many rows of content a cell can hold at all — event lanes and task chips
   share this budget, so a day with two spanning bars shows fewer chips rather
   than growing taller than its neighbours. Fixed rather than measured: a
   ResizeObserver would not run under the SSR smoke render, and would make the
   "+N more" count change as the window resizes. */
const CONTENT_BUDGET = 4

/* Same threshold WeekGrid uses, so a day reads as "heavy" identically in both
   views rather than the month having its own opinion about what counts. */
const HEAVY_DAY_MIN = 10 * 60

/** One week of the grid: seven cells, with any spanning event bars laid over
    them in the same seven tracks so a bar lines up with the days it covers. */
function MonthWeek({
  rowKeys,
  month,
  todayIsKey,
  tasksOn,
  eventsInRange,
  getTag,
  dayNotes,
  onFocusDay,
  onOpenDayNote,
  onCreate,
  onEdit,
  onEditEvent,
  onDropTask,
  onDropEvent,
  dropKey,
  setDropKey,
}) {
  // A finger would pick a chip up on a long press while only reading the month;
  // on touch a day changes in the task form, and a tap on the cell opens it.
  const coarse = useCoarsePointer()
  // Same reasoning as WeekGrid's rowEvents/spans: eventsInRange has no cache
  // of its own, so memoizing on `rowKeys` (stable across a dropKey-only
  // re-render — see MonthCalendar's own `rows` memo below) and eventsInRange's
  // identity is what stops packSpans from re-running the lane packer on every
  // cell the pointer drags over.
  const rowEvents = useMemo(
    () => eventsInRange(rowKeys[0], rowKeys[rowKeys.length - 1]),
    [rowKeys, eventsInRange],
  )
  const { lanesUsed, segments, overflowByDay, chipBudget } = useMemo(
    () => packSpans(rowKeys, rowEvents, { contentBudget: CONTENT_BUDGET }),
    [rowKeys, rowEvents],
  )

  return (
    <div className="month__week" style={{ '--lanes': lanesUsed }}>
      {rowKeys.map((key, index) => {
        const tasks = tasksOn(key)
        const stats = dayStats(tasks)
        const outside = monthOf(key) !== month
        const isToday = key === todayIsKey
        const shown = tasks.slice(0, chipBudget)
        // One honest number: the day's own hidden tasks plus any event bar
        // that could not be given a lane.
        const overflow = tasks.length - shown.length + overflowByDay[index]
        const hasNote = dayNotes.has(key)

        return (
          <div
            key={key}
            className={[
              'month__cell',
              outside ? 'month__cell--outside' : '',
              isToday ? 'month__cell--today' : '',
              dropKey === key ? 'month__cell--drop' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onDragOver={(dragEvent) => {
              if (!hasDrag(dragEvent, DRAG_TASK) && !hasDrag(dragEvent, DRAG_EVENT)) return
              dragEvent.preventDefault()
              setDropKey((current) => (current === key ? current : key))
            }}
            onDragLeave={() => setDropKey((current) => (current === key ? null : current))}
            onDrop={(dragEvent) => {
              if (hasDrag(dragEvent, DRAG_EVENT)) onDropEvent(dragEvent, key)
              else onDropTask(dragEvent, key)
            }}
          >
            {stats.plannedMin > 0 && (
              <span className="month__load-strip" aria-hidden="true">
                <span
                  className={`month__load-strip-fill${
                    stats.plannedMin > HEAVY_DAY_MIN ? ' month__load-strip-fill--heavy' : ''
                  }`}
                  style={{ width: `${Math.min(100, (stats.plannedMin / HEAVY_DAY_MIN) * 100)}%` }}
                />
              </span>
            )}

            {/* The number, and nothing beside it but the Journal's mark: the
                day's load is the strip along the top of the cell, and the hours
                it stood for are said to anyone who asks rather than printed in
                every cell. On a phone the number's button spreads over the
                whole cell (see the phone rules), so the cell itself is "open
                this day" — and the Day view it opens has the journal button. */}
            <div className="month__cell-head">
              <button
                type="button"
                className="month__daynum"
                onClick={() => onFocusDay(key)}
                aria-label={`Open ${key}${
                  stats.plannedMin > 0 ? `, ${durationLabel(stats.plannedMin)} planned` : ''
                }${hasNote ? `, ${DAY_NOTE_WORDS}` : ''}`}
              >
                {dayOfMonth(key)}
              </button>
              {hasNote && <DayNoteMark />}
            </div>

            {/* Reserves the lanes' height so chips start below the bars. */}
            <div className="month__lane-spacer" aria-hidden="true" />

            <ul className="month__chips">
              {shown.map((task) => {
                const tag = getTag(task.tagId)
                return (
                  <li key={task.id}>
                    <button
                      type="button"
                      draggable={!coarse}
                      onDragStart={(dragEvent) => {
                        dragEvent.dataTransfer.effectAllowed = 'move'
                        dragEvent.dataTransfer.setData(
                          DRAG_TASK,
                          JSON.stringify({ id: task.id, grabOffsetMin: 0 }),
                        )
                      }}
                      className={`chip chip--dot${task.done ? ' chip--done' : ''}`}
                      style={{ '--tag': tag?.color ?? 'var(--color-baseline)' }}
                      onClick={() => onEdit?.(task)}
                      /* A month cell is too narrow for a repeat marker or a time
                         beside the dot and title, so both ride in the tooltip
                         and the day and week views carry them. */
                      title={[
                        Number.isFinite(task.startMin) ? minToLabel(task.startMin) : null,
                        task.title,
                        task.recurrence && recurrenceLabel(task.recurrence),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    >
                      {tag ? (
                        <TagGlyph tag={tag} variant="chip" className="chip__dot" />
                      ) : (
                        <span className="chip__dot" aria-hidden="true" />
                      )}
                      <span className="chip__title">{task.title}</span>
                    </button>
                  </li>
                )
              })}
              {overflow > 0 && (
                <li>
                  <DayPeek
                    dateKey={key}
                    count={overflow}
                    onEdit={onEdit}
                    onEditEvent={onEditEvent}
                    onFocusDay={onFocusDay}
                    onOpenDayNote={onOpenDayNote}
                  />
                </li>
              )}
            </ul>

            <button
              type="button"
              className="month__add"
              onClick={() => onCreate?.({ date: key })}
              aria-label={`Add a task on ${key}`}
            >
              <PlusIcon />
            </button>
          </div>
        )
      })}

      {/* The bars live in their own layer over the same seven tracks, because
          a bar has to cross cell boundaries and so cannot live inside one.
          pointer-events is off for the layer and back on for each bar, so the
          cells underneath stay fully droppable — this app runs on drag and
          drop, and an overlay that swallowed drops would break the month. */}
      {segments.length > 0 && (
        <div className="month__lanes" aria-hidden="true">
          {segments
            .filter((segment) => segment.lane < lanesUsed)
            .map((segment) => {
              const tag = getTag(segment.event.tagId)
              const spanDays = daysBetween(segment.event.startDate, segment.event.endDate) + 1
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
                        // Which day of the run was grabbed, so dropping it
                        // elsewhere moves that day there and the rest follows.
                        grabOffsetDays: daysBetween(
                          segment.event.startDate,
                          rowKeys[segment.startIndex],
                        ),
                      }),
                    )
                  }}
                  className={[
                    'month__bar',
                    segment.continuesBefore ? 'month__bar--from' : '',
                    segment.continuesAfter ? 'month__bar--to' : '',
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
                    spanDays > 1 ? `${spanDays} days` : null,
                    Number.isFinite(segment.event.startMin)
                      ? minToLabel(segment.event.startMin)
                      : 'All day',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                >
                  {segment.continuesBefore && (
                    <ChevronLeftIcon className="month__bar-carry" width="10" height="10" />
                  )}
                  {tag?.icon && <TagGlyph tag={tag} variant="chip" className="month__bar-icon" />}
                  <span className="month__bar-title">{segment.event.title}</span>
                  {segment.continuesAfter && (
                    <ChevronRightIcon className="month__bar-carry" width="10" height="10" />
                  )}
                  {/* Colour and shape never carry it alone. */}
                  <span className="visually-hidden">
                    {segment.continuesBefore ? 'Continues from earlier. ' : ''}
                    Event{spanDays > 1 ? `, ${spanDays} days` : ''}
                    {segment.continuesAfter ? '. Continues afterwards' : ''}
                  </span>
                </button>
              )
            })}
        </div>
      )}
    </div>
  )
}

export function MonthCalendar({ focusKey, onFocusDay, onOpenDayNote, onCreate, onEdit, onEditEvent }) {
  const { tasksOn, eventsInRange, getTag, updateTask, splitTaskSeries, splitEventSeries, getSeries, getEventSeries, moveEvent } =
    useSchedule()
  const askScope = useSeriesScope()
  const { pushError } = useToast()
  const { settings } = useSettings()
  const { byDay: dayNotes } = useDayNotes()
  const now = useNow()
  const [dropKey, setDropKey] = useState(null)

  const month = monthOf(focusKey)

  // Six rows of seven. A bar cannot cross a line break, so packing happens per
  // row and each row owns its own lanes. Memoized on `focusKey`/`weekStartsOn`
  // so these arrays' identity survives a dropKey-only re-render (the pointer
  // crossing cells during a drag) — that's what lets each MonthWeek's own
  // eventsInRange/packSpans memoization above actually skip real work.
  const rows = useMemo(() => {
    const keys = monthGrid(focusKey, settings.weekStartsOn)
    const out = []
    for (let i = 0; i < keys.length; i += 7) out.push(keys.slice(i, i + 7))
    return out
  }, [focusKey, settings.weekStartsOn])
  const headers = useMemo(
    () => weekdayHeaders(settings.weekStartsOn),
    [settings.weekStartsOn],
  )

  async function onDropTask(event, key) {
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
            patch: { date: key },
            recurrence: target.recurrence,
          })
          return
        }
      }
      // Only the day changes here — whatever time the block already had is
      // still what the user meant, so it rides along.
      await updateTask(payload.id, { date: key })
    } catch (caught) {
      console.error('Could not move task.', caught)
      pushError('Could not move the task. Try again.')
    }
  }

  async function onDropEvent(event, key) {
    if (!hasDrag(event, DRAG_EVENT)) return
    event.preventDefault()
    setDropKey(null)
    const payload = readDrag(event, DRAG_EVENT)
    if (!payload?.id) return
    try {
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
  }

  return (
    <section className="frame month" aria-label={formatMonthLabel(focusKey)}>
      <div className="month__head" aria-hidden="true">
        {headers.map((label, index) => (
          <span key={index} className="month__dow">
            {label}
          </span>
        ))}
      </div>

      <div className="month__grid">
        {rows.map((rowKeys) => (
          <MonthWeek
            key={rowKeys[0]}
            rowKeys={rowKeys}
            month={month}
            todayIsKey={now.key}
            tasksOn={tasksOn}
            eventsInRange={eventsInRange}
            getTag={getTag}
            dayNotes={dayNotes}
            onFocusDay={onFocusDay}
            onOpenDayNote={onOpenDayNote}
            onCreate={onCreate}
            onEdit={onEdit}
            onEditEvent={onEditEvent}
            onDropTask={onDropTask}
            onDropEvent={onDropEvent}
            dropKey={dropKey}
            setDropKey={setDropKey}
          />
        ))}
      </div>
    </section>
  )
}
