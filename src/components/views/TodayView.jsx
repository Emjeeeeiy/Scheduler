import { useEffect, useRef, useState } from 'react'
import { useSchedule } from '../../state/ScheduleContext.jsx'
import { useSettings } from '../../state/SettingsContext.jsx'
import { useToast } from '../../state/ToastContext.jsx'
import { useNow } from '../../lib/useNow.js'
import { usePersistentState } from '../../lib/usePersistentState.js'
import { gridOpenMinute, useGridScroll } from '../../lib/useGridScroll.js'
import { FULL_DAY_END, FULL_DAY_START, hourMarks, visibleWindow } from '@cadence/shared/layout.js'
import { isValidAiPlan, planDay, planningSlots } from '@cadence/shared/autoSchedule.js'
import { planDayAi } from '../../lib/aiClient.js'
import { freeSlots } from '@cadence/shared/slots.js'
import { dayOfSpan, eventSpanDays, isMultiDay } from '@cadence/shared/spans.js'
import { dayStats, upcomingTasks } from '@cadence/shared/stats.js'
import { DEFAULT_DURATION_MIN } from '@cadence/shared/normalize.js'
import {
  durationLabel,
  formatFullDayLabel,
  minToLabel,
  minToShortLabel,
} from '@cadence/shared/date.js'
import { DayColumn } from '../calendar/DayColumn.jsx'
import { DayNoteButton } from '../calendar/DayNoteButton.jsx'
import { TaskInbox } from '../calendar/TaskInbox.jsx'
import { TaskRow } from '../calendar/TaskRow.jsx'
import { PaneTabs } from '../shell/PaneTabs.jsx'
import { SpanIcon } from '../icons.jsx'
import { TagGlyph } from '../editors/TagGlyph.jsx'
import { DRAG_TEMPLATE, DRAG_TASK, hasDrag, readDrag } from '../../lib/dnd.js'

const HOUR_HEIGHT = 52
const HEAVY_DAY_MIN = 10 * 60

/* Below this, a gap is not really schedulable — offering "12 minutes free"
   would be noise rather than help. */
const MIN_SLOT_MIN = 30
/* What clicking a gap proposes. Filling a three-hour hole with a three-hour
   task is rarely what anyone means; an hour is the sane default, and the
   editor is right there to change it. */
const SLOT_FILL_MIN = 60

/** Whichever of today's timed tasks contains `nowMin`, or null. */
function taskHappeningNow(tasks, nowMin) {
  return (
    tasks.find(
      (t) =>
        !t.done &&
        Number.isFinite(t.startMin) &&
        nowMin >= t.startMin &&
        nowMin < t.startMin + t.durationMin,
    ) ?? null
  )
}

export function TodayView({ focusKey, planSignal, onEdit, onCreate, onEditEvent, onCreateEvent, onOpenDayNote }) {
  const { tasksOn, eventsOn, getTag, inbox, scheduleTask, templates, addTemplate, removeTemplate, tasks: allTasks } = useSchedule()
  const { settings } = useSettings()
  const { pushError, pushUndo } = useToast()
  const now = useNow()
  const [mode, setMode] = usePersistentState('cadence-app:day-mode', 'grid')
  /* Phone only (the stylesheet decides; a desktop has the day and the inbox side by
     side): which of the two shows. Not remembered — the Day page opens on the day.
     Below the day's grid the inbox was a long scroll away; now it is one tap. */
  const [pane, setPane] = useState('day')
  /* Desktop sidebar only (the stylesheet decides; a phone's Inbox tab always
     shows the day's checklist and never the templates): which of the two lower
     panes — the day's tasks, or the templates — the tab row under the inbox is
     showing. Remembered like Grid/Agenda mode, unlike the phone pane above;
     `revive` corrects a stale stored value once, on mount, to the checklist. */
  const [sideTab, setSideTab] = usePersistentState('cadence-app:day-side-tab', 'today', (v) =>
    v === 'templates' ? 'templates' : 'today',
  )
  // null = not asked for. An empty array is a real answer: "nothing fits."
  const [plan, setPlan] = useState(null)
  // A task dragged over the template list: the list reads as a copy target.
  const [templateDrop, setTemplateDrop] = useState(false)
  // 'greedy' while `plan` is planDay's own mechanical packing; 'ai' once a
  // validated Gemini proposal has superseded it. Purely cosmetic — it only
  // decides whether the panel says so — acceptPlan below treats both
  // identically, since both are the same [{task, date, startMin}] shape.
  const [planSource, setPlanSource] = useState(null)
  const [applying, setApplying] = useState(false)
  // Bumped on every proposePlan call so a slow AI response arriving after
  // the plan was dismissed, or after a *second* click re-proposed a fresh
  // one, is recognised as stale and never overwrites what's on screen.
  const planRequestIdRef = useRef(0)

  const tasks = tasksOn(focusKey)
  const events = eventsOn(focusKey)
  const allDay = tasks.filter((t) => !Number.isFinite(t.startMin))
  const timed = tasks.filter((t) => Number.isFinite(t.startMin))

  /* A single-day timed event shares the grid with tasks; anything all-day or
     spanning is shown on the rail above it instead. */
  const gridEvents = events.filter(
    (e) => Number.isFinite(e.startMin) && e.startDate === e.endDate,
  )
  /* The grid shows the whole day, 12 AM to 11:59 PM, and opens scrolled to the
     hour that matters (below). What counts as a *reasonable* hour to put
     something — for free slots and for planning — is still a normal day, widened
     around anything already outside it, so a gap at 3am is never offered. */
  const itemsOnDay = [...tasks, ...gridEvents]
  const [windowStart, windowEnd] = visibleWindow(itemsOnDay, FULL_DAY_START, FULL_DAY_END)
  const [reasonableStart, reasonableEnd] = visibleWindow(itemsOnDay)
  const marks = hourMarks(windowStart, windowEnd)
  const stats = dayStats(tasks)

  /* What is actually still open. Events count as busy here even though they
     never count as planned work — you cannot schedule over a meeting just
     because it is not a task.

     Working hours (Settings) narrows the window this searches rather than
     replacing it — intersected with the grid's own visible window so a
     working-hours end past the last scheduled item never *widens* the
     search past what the grid actually shows. */
  const workingHours = settings.workingHours
  const hasWorkingHours =
    Number.isFinite(workingHours?.startMin) &&
    Number.isFinite(workingHours?.endMin) &&
    workingHours.endMin > workingHours.startMin
  const slotWindowStart = hasWorkingHours ? Math.max(reasonableStart, workingHours.startMin) : reasonableStart
  const slotWindowEnd = hasWorkingHours ? Math.min(reasonableEnd, workingHours.endMin) : reasonableEnd
  const gaps = freeSlots([...timed, ...gridEvents], slotWindowStart, slotWindowEnd, MIN_SLOT_MIN)

  /* "Right now" only means something on today's own page — a day you've
     navigated to isn't happening, so the callout is Focus's identity for
     today specifically, not a feature of every date this view can show. */
  const isToday = focusKey === now.key
  const gridScrollRef = useRef(null)
  /* The grid is 24 hours tall and scrolls inside the page. It opens at the current
     time for today, otherwise at the first thing on the day — and again when the
     day, or grid versus agenda, changes; never on a tick or an edit. */
  useGridScroll(gridScrollRef, {
    minute: gridOpenMinute({ isToday, nowMin: now.min, items: itemsOnDay }),
    windowStart,
    hourHeight: HOUR_HEIGHT,
    // The pane is part of "which page am I looking at": a hidden pane loses its
    // scroll position, so the grid opens at the right hour again when the day is
    // shown. (Always 'day' on a desktop, so nothing changes there.)
    resetKey: `${focusKey}|${mode}|${pane}`,
  })
  const inboxOpen = inbox.filter((task) => !task.done).length
  const current = isToday ? taskHappeningNow(tasks, now.min) : null
  // An all-day item has no place in a time sequence — it isn't "next", it's
  // just true all day — so only a timed block is eligible here.
  const next = isToday && !current ? upcomingTasks(timed, focusKey, now.min, 1)[0] : null
  const focusTask = current ?? next

  /* Events that own the whole day, or run across several: these get the rail
     above rather than a place in the day's sequence, because they do not
     happen *at* a time. */
  const railEvents = events.filter((e) => !Number.isFinite(e.startMin) || isMultiDay(e))

  /* Right-side checklist: the same tasks the grid shows, as tickable rows.
     The grid blocks open the editor on click — there is no checkbox there —
     so marking a busy day done meant opening every task one by one. */
  const dayList = [...allDay, ...[...timed].sort((a, b) => a.startMin - b.startMin)]
  const dayOpen = dayList.filter((t) => !t.done).length

  /* One chronological sequence for agenda mode: all-day tasks first, then
     everything with a clock time. Deliberately excludes the rail's events —
     they are already on screen directly above, and listing them twice makes
     the day look busier than it is. */
  const agenda = [
    ...allDay.map((t) => ({ kind: 'task', item: t })),
    ...[...timed, ...gridEvents]
      .sort((a, b) => a.startMin - b.startMin)
      .map((item) => ({ kind: item.startDate === undefined ? 'task' : 'event', item })),
  ]

  /* Planning today starts from now, not from this morning — proposing a
     10am slot at four in the afternoon is offering a time that has gone.
     Any other day is planned from its own beginning.

     The greedy plan renders immediately, same as always — nobody waits on
     a network call for the panel to have something in it. A Gemini call
     then asks the same question about the SAME free time (planningSlots,
     not a second, possibly-inconsistent computation of it) and, only if
     its answer validates cleanly against real slots and real tasks
     (isValidAiPlan — never trust a model's arithmetic about times), quietly
     supersedes the greedy proposal in place. Any failure — offline, rate
     limited, invalid — leaves the greedy plan exactly as it was; see
     aiClient.js for why that's the only two outcomes this ever has. */
  function proposePlan() {
    // The plan is drawn in the day's pane, so a plan asked for from the inbox's own
    // button (or the palette) has to bring the day back, or it would appear unseen.
    setPane('day')
    if (plan !== null) {
      closePlan()
      return
    }

    const dayItems = (key) => [...tasksOn(key), ...eventsOn(key).filter((e) => Number.isFinite(e.startMin))]
    const fromMin = isToday ? now.min : 0

    setPlan(planDay({ inbox, dayItems, key: focusKey, workingHours: settings.workingHours, fromMin }))
    setPlanSource('greedy')

    const requestId = ++planRequestIdRef.current
    const candidates = inbox.filter((task) => !task.done)
    const slots = planningSlots({ dayItems, key: focusKey, workingHours: settings.workingHours, fromMin })
    if (candidates.length === 0 || slots.length === 0) return

    planDayAi({
      tasks: candidates.map((t) => ({ id: t.id, title: t.title, durationMin: t.durationMin, priority: t.priority })),
      slots: slots.map((s) => ({ startMin: s.startMin, endMin: s.endMin })),
    }).then((placements) => {
      if (requestId !== planRequestIdRef.current) return // superseded by a dismiss or a fresh click
      if (!placements || !isValidAiPlan(placements, { tasks: candidates, slots })) return

      const taskById = new Map(candidates.map((t) => [t.id, t]))
      const aiPlan = placements
        .map((p) => ({ task: taskById.get(p.taskId), date: focusKey, startMin: p.startMin }))
        .sort((a, b) => a.startMin - b.startMin)
      setPlan(aiPlan)
      setPlanSource('ai')
    })
  }

  /* Every way the panel can go away — Close, Cancel, a successful Accept —
     shares this rather than calling setPlan(null) directly, so a slow AI
     response that resolves after any of them can never resurrect a panel
     someone already dismissed (see the requestId guard in proposePlan). */
  function closePlan() {
    setPlan(null)
    setPlanSource(null)
    planRequestIdRef.current += 1
  }

  /* The command palette's "Plan my day" action has no view of Today's own
     state — it can only reach this from the outside by bumping a counter
     prop (see App.jsx). Compared against the value planSignal already held
     on mount rather than a fixed initial constant like 0, so a page that
     happens to load with a non-zero value some day still requires a real
     bump before this fires — never on mount, only on an actual palette run.
     Skips entirely if a plan is already showing rather than reusing
     proposePlan's own open/close toggle: chaining closePlan() then
     proposePlan() in one synchronous call would still read this render's
     stale, pre-close `plan` value inside proposePlan's own check, closing a
     fresh proposal instead of opening one. */
  const mountedPlanSignal = useRef(planSignal)
  useEffect(() => {
    if (planSignal === mountedPlanSignal.current) return
    mountedPlanSignal.current = planSignal
    if (plan === null) proposePlan()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planSignal])

  /* A shared undo wrapper for this page's writes, so a failed restore reports
     the same toast every other write here uses. */
  function offerUndo(message, restore) {
    pushUndo(message, async () => {
      try {
        await restore()
      } catch (caught) {
        console.error('Could not undo.', caught)
        pushError('Could not undo that. Try again.')
      }
    })
  }

  /* Every way the panel can go away — Close, Cancel, a successful Accept —
     shares this rather than calling setPlan(null) directly, so a slow AI
     response that resolves after any of them can never resurrect a panel
     someone already dismissed (see the requestId guard in proposePlan). */
  function closePlan() {
    setPlan(null)
    setPlanSource(null)
    planRequestIdRef.current += 1
  }

  async function acceptPlan() {
    const placements = plan
    setApplying(true)
    try {
      /* Sequential rather than Promise.all: these are writes to the same
         day, and a partial failure part-way through a batch is much easier
         to reason about (and to report) than an unknown subset of eight
         concurrent ones having landed. */
      for (const placement of placements) {
        await scheduleTask(placement.task.id, {
          date: placement.date,
          startMin: placement.startMin,
        })
      }
      closePlan()
      pushUndo(`Scheduled ${placements.length} task${placements.length === 1 ? '' : 's'}.`, async () => {
        try {
          for (const placement of placements) {
            await scheduleTask(placement.task.id, { date: null, startMin: null })
          }
        } catch (caught) {
          console.error('Could not undo the plan.', caught)
          pushError('Could not put those back in the inbox.')
        }
      })
    } catch (caught) {
      console.error('Could not schedule the plan.', caught)
      pushError('Could not schedule all of those. Some may already have moved.')
    } finally {
      setApplying(false)
    }
  }

  /* Dragging a task block onto the template list saves it as a new template —
     the block is copied, not moved, so the original stays on the day. */
  function onTemplateDragOver(event) {
    if (!hasDrag(event, DRAG_TASK)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setTemplateDrop(true)
  }

  function onTemplateDragLeave() {
    setTemplateDrop(false)
  }

  /* A task block being dragged over the sidebar's tab row is reaching for the
     templates pane — the one place it can be dropped to be saved as a template.
     Switch to it rather than showing no target at all: the pane the drop lands
     on is hidden behind the inactive tab, which would read as "this can't be
     dropped here" for what is a supported gesture. */
  function onSideTabDragOver(event) {
    if (!hasDrag(event, DRAG_TASK)) return
    setSideTab('templates')
  }

  async function onTemplateDrop(event) {
    event.preventDefault()
    setTemplateDrop(false)
    if (!hasDrag(event, DRAG_TASK)) return
    const payload = readDrag(event, DRAG_TASK)
    if (!payload?.id) return
    // The block's tag/duration/priority ride on the drag payload (enriched in
    // DayColumn); fall back to the full task list for blocks dragged from
    // another day or the inbox.
    const task = allTasks.find((t) => t.id === payload.id)
    try {
      const title = payload.title ?? task?.title ?? 'Untitled template'
      const ref = await addTemplate({
        title,
        tagId: payload.tagId ?? task?.tagId ?? null,
        durationMin: Number.isFinite(payload.durationMin) ? payload.durationMin : task?.durationMin ?? DEFAULT_DURATION_MIN,
        priority: payload.priority ?? task?.priority ?? 'normal',
      })
      offerUndo(`Saved “${title}” as a template.`, () => removeTemplate(ref.id))
    } catch (caught) {
      console.error('Could not save the template.', caught)
      pushError('Could not save the template. Try again.')
    }
  }

  return (
    <>
      {/* On a phone: Day · Inbox. Above the layout rather than in it, so the layout's
          own column rules (a hairline and a gap before every sibling after the first)
          do not treat the tab row as the first column. Not drawn on a desktop. */}
      <div className="pane-tabs-band day-tabs">
        <PaneTabs
          label="Day page"
          tabs={[
            // "Timeline", not "Day": the schedule's own switcher above already has a
            // Day tab, and two stacked segmented rows both saying Day read as one.
            { id: 'day', label: 'Timeline' },
            { id: 'inbox', label: 'Inbox', count: inboxOpen > 0 ? inboxOpen : undefined },
          ]}
          value={pane}
          onChange={setPane}
          idPrefix="day-pane"
        />
      </div>
    <div className="day-layout frame" data-pane={pane}>
      <section id="day-pane-day" className="day-panel" aria-label={formatFullDayLabel(focusKey)}>
        <div className="section-head">
          <div>
            <h2 className="section-head__title">{formatFullDayLabel(focusKey)}</h2>
            <p className="section-head__sub">
              {stats.count === 0
                ? 'Nothing scheduled yet'
                : `${stats.openCount} open · ${durationLabel(stats.plannedMin)} planned` +
                  (stats.completedMin > 0 ? ` · ${durationLabel(stats.completedMin)} done` : '')}
              {/* The one thing the old "6h planned of a 24h day" footer said that
                  this line did not. */}
              {stats.plannedMin > HEAVY_DAY_MIN && (
                <span className="warn-text"> · heavy day</span>
              )}
            </p>
          </div>
          <div className="day-panel__controls">
            {/* The system's one "pick one from a small set" idiom, the same
                control as the trends range picker and the repeat presets. */}
            <div className="filter-row" role="group" aria-label="How to show the day">
              {['grid', 'agenda'].map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`filter-chip${mode === id ? ' filter-chip--on' : ''}`}
                  aria-pressed={mode === id}
                  onClick={() => setMode(id)}
                >
                  {id === 'grid' ? 'Grid' : 'Agenda'}
                </button>
              ))}
            </div>
            {/* The day's page in the Journal — open it if there is one, start
                it if there isn't. The note links back here (its day band). */}
            <DayNoteButton dayKey={focusKey} onOpen={onOpenDayNote} />
          </div>
        </div>

        {/* One quiet line under the title, not a filled box above it: it is a
            fact about the day, and the day's title should be what leads. */}
        {focusTask && (
          <div className="now-next">
            <span className="now-next__dot" aria-hidden="true" />
            <span className="now-next__label">{current ? 'Happening now' : 'Up next'}</span>
            <button type="button" className="now-next__task" onClick={() => onEdit?.(focusTask)}>
              {focusTask.title}
            </button>
            <span className="now-next__time">
              {current
                ? `until ${minToLabel(current.startMin + current.durationMin)}`
                : minToLabel(next.startMin)}
            </span>
          </div>
        )}

        {/* A proposal, shown in full and accepted as a whole or not at all.
            Writing straight to the calendar would be faster and much worse:
            this moves several tasks onto real times at once, and undoing
            that one by one is not a reasonable thing to ask. */}
        {plan !== null && (
          <div className="day-plan">
            {plan.length === 0 ? (
              <>
                <p className="day-plan__note">
                  No room left on this day for anything in the inbox — every open gap is shorter
                  than the tasks waiting.
                </p>
                <div className="day-plan__actions">
                  <button type="button" className="ghost-button ghost-button--sm" onClick={closePlan}>
                    Close
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="day-plan__note">
                  {`Put ${plan.length} inbox task${plan.length === 1 ? '' : 's'} on this day?`}
                  {/* Named, not just silently different — the greedy plan is
                      always shown first and the AI one only ever quietly
                      supersedes it once validated, so saying which this is
                      costs nothing and never leaves anyone guessing why the
                      order changed under them. */}
                  {planSource === 'ai' && <span className="count-pill day-plan__ai-badge">AI-refined</span>}
                </p>
                <ul className="day-plan__list">
                  {plan.map((placement) => (
                    <li key={placement.task.id} className="day-plan__row">
                      <span className="day-plan__time">{minToLabel(placement.startMin)}</span>
                      <span className="day-plan__title">{placement.task.title}</span>
                      <span className="day-plan__length">
                        {durationLabel(placement.task.durationMin)}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="day-plan__actions">
                  <button
                    type="button"
                    className="primary-button primary-button--sm"
                    onClick={acceptPlan}
                    disabled={applying}
                  >
                    {applying ? 'Scheduling…' : 'Schedule these'}
                  </button>
                  <button type="button" className="ghost-button ghost-button--sm" onClick={closePlan}>
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Everything that belongs to the day but not to a time, in one list under
            one label: the events that own it or run across it first (there is
            nothing to tick off there), then the tasks with no clock time. They
            used to be two groups with two looks — a tinted rail and a row. */}
        {(railEvents.length > 0 || allDay.length > 0) && (
          <div className="all-day">
            <span className="all-day__label">All day</span>
            <ul className="all-day__list">
              {railEvents.map((event) => {
                const tag = getTag(event.tagId)
                return (
                  <li key={event.id} className="event-rail">
                    <button
                      type="button"
                      className="event-rail__item"
                      style={{ '--tag': tag?.color ?? 'var(--color-baseline)' }}
                      onClick={() => onEditEvent?.(event)}
                    >
                      <SpanIcon className="event-rail__mark" width="15" height="15" />
                      <span className="event-rail__title">{event.title}</span>
                      {isMultiDay(event) && (
                        <span className="event-rail__meta">
                          {/* One template literal, not adjacent expressions:
                              SSR puts comment markers between sibling text
                              nodes, which would split this phrase apart in the
                              rendered markup. Only a real span model can say
                              this, and it is the clearest signal that what you
                              are looking at is not a task. */}
                          {`Day ${dayOfSpan(event, focusKey)} of ${eventSpanDays(event)}`}
                        </span>
                      )}
                      {!isMultiDay(event) && <span className="event-rail__meta">All day</span>}
                    </button>
                  </li>
                )
              })}
              {allDay.map((task) => (
                <TaskRow key={task.id} task={task} onEdit={onEdit} showTime={false} />
              ))}
            </ul>
          </div>
        )}

        {/* The inverse of the schedule, and the question a time-blocker
            actually asks: not "what is on today" but "where can this go". One
            flat line of plain buttons, not a box of pills. */}
        {gaps.length > 0 && (
          <div className="free-slots">
            <span className="free-slots__label">Free</span>
            <ul className="free-slots__list">
              {gaps.map((gap) => (
                <li key={gap.startMin}>
                  <button
                    type="button"
                    className="free-slots__slot"
                    onClick={() =>
                      onCreate?.({
                        date: focusKey,
                        startMin: gap.startMin,
                        durationMin: Math.min(gap.lengthMin, SLOT_FILL_MIN),
                      })
                    }
                    title={`Add a task at ${minToLabel(gap.startMin)}`}
                  >
                    <span className="free-slots__when">
                      {minToLabel(gap.startMin)} – {minToLabel(gap.endMin)}
                    </span>
                    <span className="free-slots__len">{durationLabel(gap.lengthMin)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {mode === 'agenda' ? (
          <ul className="agenda">
            {agenda.length === 0 && <p className="empty empty--sm">Nothing scheduled yet.</p>}
            {agenda.map(({ kind, item }) => {
              const tag = getTag(item.tagId)
              const isEvent = kind === 'event'
              return (
                <li key={`${kind}-${item.id}`}>
                  <button
                    type="button"
                    className={`agenda__row${item.done ? ' agenda__row--done' : ''}${
                      isEvent ? ' agenda__row--event' : ''
                    }`}
                    style={{ '--tag': tag?.color ?? 'var(--color-baseline)' }}
                    onClick={() => (isEvent ? onEditEvent?.(item) : onEdit?.(item))}
                  >
                    <span className="agenda__when">
                      {Number.isFinite(item.startMin) ? minToLabel(item.startMin) : 'All day'}
                    </span>
                    <span className="agenda__title">{item.title}</span>
                    <span className="agenda__meta">
                      {isEvent ? 'Event' : durationLabel(item.durationMin)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="grid-scroll" ref={gridScrollRef}>
            <div className="grid-body grid-body--single">
              <div className="gutter" aria-hidden="true">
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

              <div
                className="grid-columns"
                style={{ height: `${((windowEnd - windowStart) / 60) * HOUR_HEIGHT}px` }}
              >
                <DayColumn
                  dateKey={focusKey}
                  tasks={tasks}
                  events={events}
                  windowStart={windowStart}
                  windowEnd={windowEnd}
                  hourMarkList={marks}
                  onCreate={onCreate}
                  onEdit={onEdit}
                  onEditEvent={onEditEvent}
                  nowMinute={now.key === focusKey ? now.min : null}
                />
              </div>
            </div>
          </div>
        )}

      </section>

      {/* The inbox stays pinned at the top of the column at every width — it is
          the capture field, "Plan my day", and the drag-back target, none of
          which should hide behind a tab. Under it, on a desktop, the day's
          checklist and the templates take turns in one pane space behind a tab
          row, instead of stacking to whatever height both lists add up to; the
          tab is the heading now, so neither pane carries its own. On a phone
          the row and the templates pane are not drawn at all (the stylesheet),
          and the checklist sits under the inbox in this pane as it always has. */}
      <div id="day-pane-inbox" className="day-side" data-side={sideTab}>
        <TaskInbox
          focusKey={focusKey}
          onEdit={onEdit}
          onCreate={onCreate}
          onCreateEvent={onCreateEvent}
          onPlanDay={proposePlan}
          planOpen={plan !== null}
        />

        <div onDragOver={onSideTabDragOver}>
          <PaneTabs
            label="Day sidebar"
            desktopVisible
            idPrefix="day-side"
            value={sideTab}
            onChange={setSideTab}
            tabs={[
              {
                id: 'today',
                label: isToday ? "Today's tasks" : 'Tasks on this day',
                count: dayOpen > 0 ? dayOpen : undefined,
              },
              { id: 'templates', label: 'Templates', count: templates.length > 0 ? templates.length : undefined },
            ]}
          />
        </div>

        <section
          id="day-side-today"
          role="tabpanel"
          aria-labelledby="day-side-tab-today"
          className="today-list"
          aria-label={isToday ? "Today's tasks" : 'Tasks on this day'}
        >
          {dayList.length === 0 ? (
            <p className="empty empty--sm">Nothing scheduled yet.</p>
          ) : (
            <ul className="today-list__list">
              {dayList.map((task) => (
                <TaskRow key={task.id} task={task} onEdit={onEdit} showTime showDate={false} />
              ))}
            </ul>
          )}
        </section>

        {/* Always mounted, empty or not: an empty list is still the drop target
            that saves a dragged block as the first template, which the old
            `templates.length > 0` guard made impossible from this column. */}
        <section
          id="day-side-templates"
          role="tabpanel"
          aria-labelledby="day-side-tab-templates"
          className={`template-list${templateDrop ? ' template-list--drop' : ''}`}
          aria-label="Templates"
          onDragOver={onTemplateDragOver}
          onDragLeave={onTemplateDragLeave}
          onDrop={onTemplateDrop}
        >
          {templates.length === 0 ? (
            <p className="empty empty--sm">
              No templates yet. Drag a scheduled task here to save it as one — or save one from a task’s editor.
            </p>
          ) : (
            <ul className="template-list__list">
              {templates.map((template) => {
                const tag = getTag(template.tagId)
                return (
                  <li
                    key={template.id}
                    className="template-item"
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'copy'
                      event.dataTransfer.setData(
                        DRAG_TEMPLATE,
                        JSON.stringify({
                          title: template.title,
                          tagId: template.tagId,
                          durationMin: template.durationMin,
                          priority: template.priority,
                        }),
                      )
                    }}
                  >
                    <span className="template-item__title">{template.title}</span>
                    {tag && (
                      <span className="tag-chip">
                        <TagGlyph tag={tag} variant="chip" className="tag-chip__dot" />
                        {tag.name}
                      </span>
                    )}
                    <span className="template-item__length">
                      {durationLabel(template.durationMin)}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
    </>
  )
}
