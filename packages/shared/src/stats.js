/* Aggregations behind the Dashboard, including its Trends section.
 *
 * One convention throughout: *planned minutes* counts only tasks that occupy a
 * real slot (a startMin). An all-day item is a commitment to a day, not to a
 * span of hours — folding it into the hour totals would make "6 hours planned"
 * mean nothing. All-day items are still counted in the task counts.
 */

import { addDays, DAY_SHORT, minToLabel, todayKey, weekdayOf } from './date.js'

/** What counts as a full day, and the reference every load indicator scales
    against — the week header's bar, the month cell's strip, the mini
    calendar's dots, and the Dashboard hero's bar. It lives here rather than
    as a copy per component so the four can never disagree about how full a
    day is. */
export const HEAVY_DAY_MIN = 10 * 60

const isTimed = (task) => Number.isFinite(task.startMin)

/** A repeating task's own document is a rule, not something on the calendar —
    the days it lands on are expanded from it. Anything walking a flat task list
    has to skip it or the rule shows up as a task sitting on its anchor date. */
export const isSeriesTemplate = (task) =>
  task.recurrence != null && task.occurrenceDate === undefined

/** Totals for one day's tasks. */
export function dayStats(tasks) {
  let plannedMin = 0
  let completedMin = 0
  let doneCount = 0

  for (const task of tasks) {
    if (isTimed(task)) {
      plannedMin += task.durationMin
      if (task.done) completedMin += task.durationMin
    }
    if (task.done) doneCount += 1
  }

  return {
    plannedMin,
    completedMin,
    remainingMin: plannedMin - completedMin,
    count: tasks.length,
    doneCount,
    openCount: tasks.length - doneCount,
  }
}

/** Per-day totals across a window of day keys — the shape the bar charts take.
    Takes the day lookup rather than a map, because a day's tasks are partly
    stored and partly expanded from repeat rules. */
export function rangeStats(tasksOn, keys) {
  return keys.map((key) => ({ key, ...dayStats(tasksOn(key)) }))
}

/** Sum of a range, plus the completion rate over it. */
export function summarize(rows) {
  const totals = rows.reduce(
    (acc, row) => ({
      plannedMin: acc.plannedMin + row.plannedMin,
      completedMin: acc.completedMin + row.completedMin,
      count: acc.count + row.count,
      doneCount: acc.doneCount + row.doneCount,
    }),
    { plannedMin: 0, completedMin: 0, count: 0, doneCount: 0 },
  )
  return {
    ...totals,
    openCount: totals.count - totals.doneCount,
    // A day with nothing planned is not a 0% day — it is undefined, and
    // averaging it in as zero would quietly punish deliberate rest days.
    completionRate: totals.count === 0 ? null : totals.doneCount / totals.count,
    hourRate: totals.plannedMin === 0 ? null : totals.completedMin / totals.plannedMin,
  }
}

const SUMMARY_FREE_START = 7 * 60
const SUMMARY_FREE_END = 22 * 60

/** Minutes of a timed item falling inside the free-time window the Day view
    searches (7 AM–10 PM). All-day items never consume it — a commitment to a
    day, not to hours, same convention as dayStats above. */
function windowOverlapMin(startMin, durationMin) {
  if (!Number.isFinite(startMin) || !Number.isFinite(durationMin)) return 0
  const start = Math.max(startMin, SUMMARY_FREE_START)
  const end = Math.min(startMin + durationMin, SUMMARY_FREE_END)
  return Math.max(0, end - start)
}

const summaryHours = (min) => {
  const hours = Math.round((min / 60) * 10) / 10
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1)}h`
}

/**
 * One period's whole story for Ask AI's summary panel: what was scheduled,
 * what got done, where the hours went, and (for days still ahead) what is
 * coming. The model picks the period; this does every number, so the panel
 * is exact by construction rather than by the model's arithmetic.
 *
 * Takes the day lookups rather than lists (like rangeStats) because a day's
 * tasks are partly stored and partly expanded from repeat rules. Events are
 * reported in their own section and never enter the task totals — an event
 * is a commitment, not work that can be completed. Planned/completed
 * minutes follow dayStats (timed tasks only); counts include all-day tasks.
 * Also returns the equal-length period right before this one (for the
 * completion delta) and a one-paragraph template takeaway built from the
 * same figures, so the panel has words even when no AI call follows it.
 */
export function summarizePeriod({ from, to, tasksOn, eventsOn, tags = [], notes = [], today = todayKey() }) {
  const on = typeof tasksOn === 'function' ? tasksOn : () => []
  const eventsOf = typeof eventsOn === 'function' ? eventsOn : () => []

  const keys = []
  for (let key = from, i = 0; typeof key === 'string' && key <= to && i < 366; i += 1) {
    keys.push(key)
    key = addDays(key, 1)
  }

  const days = keys.map((key) => ({
    key,
    tasks: on(key) ?? [],
    events: eventsOf(key) ?? [],
  }))
  const rows = days.map((day) => ({ key: day.key, ...dayStats(day.tasks) }))
  const total = summarize(rows)

  const previousKeys = keys.map((_, i) => addDays(from, i - keys.length))
  const previous = summarize(rangeStats(on, previousKeys))
  const completionPoints =
    total.completionRate !== null && previous.completionRate !== null
      ? Math.round((total.completionRate - previous.completionRate) * 100)
      : null

  const allTasks = days.flatMap((day) => day.tasks)
  const rolled = rollUpTags(tagBreakdown(allTasks, tags), tags)
  // A tag's weekly goal scaled to this period's length — the same "compared
  // to what you aimed at" read GoalBars gives a week, pro-rated so a 30-day
  // report compares against roughly four weeks of goal, not one.
  const withGoal = (row) => ({
    ...row,
    goalMin:
      Number.isFinite(row.tag?.goalMinutes) && row.tag.goalMinutes > 0
        ? Math.round((row.tag.goalMinutes * keys.length) / 7)
        : null,
  })
  const byTag = rolled.slice(0, 5).map(withGoal)
  if (rolled.length > 5) {
    const rest = rolled.slice(5)
    byTag.push({
      id: '__other',
      plannedMin: rest.reduce((sum, row) => sum + row.plannedMin, 0),
      completedMin: rest.reduce((sum, row) => sum + row.completedMin, 0),
      count: rest.reduce((sum, row) => sum + row.count, 0),
      goalMin: null,
      tag: { id: '__other', name: 'Other', color: 'var(--color-text-muted)' },
    })
  }

  // Journal notes belonging to days in the period (the caller maps undated
  // notes it wants counted onto their edited day before passing them in).
  const periodNotes = (Array.isArray(notes) ? notes : [])
    .filter((n) => n && typeof n.dayKey === 'string' && n.dayKey >= from && n.dayKey <= to)
    .sort((a, b) => a.dayKey.localeCompare(b.dayKey) || String(a.title ?? '').localeCompare(String(b.title ?? '')))
  const journal = {
    count: periodNotes.length,
    list: periodNotes.slice(0, 12).map((n) => ({
      id: n.id ?? null,
      title: n.title ?? 'Untitled note',
      dayKey: n.dayKey,
      excerpt: typeof n.excerpt === 'string' ? n.excerpt.slice(0, 160) : '',
    })),
  }

  // Real task titles for the advice digest — the model may only name tasks
  // it was actually given, which this caps and orders (done first, then
  // still open) so a report can be concrete instead of inventing examples.
  const titleList = (tasks) => [...new Set(tasks.map((t) => String(t.title ?? '').trim()).filter(Boolean))].slice(0, 8)
  const highlights = {
    completedTitles: titleList(allTasks.filter((t) => t.done)),
    openTitles: titleList(allTasks.filter((t) => !t.done)),
  }

  let busiestDay = null
  for (const row of rows) {
    if (row.plannedMin > 0 && (busiestDay === null || row.plannedMin > busiestDay.plannedMin)) {
      busiestDay = { key: row.key, plannedMin: row.plannedMin, count: row.count }
    }
  }

  const overdueCount = days.reduce(
    (sum, day) => (day.key < today ? sum + day.tasks.filter((t) => !t.done).length : sum),
    0,
  )

  let freeMin = 0
  for (const day of days) {
    if (day.key < today) continue
    let busy = 0
    for (const task of day.tasks) busy += windowOverlapMin(task.startMin, task.durationMin)
    for (const event of day.events) busy += windowOverlapMin(event.startMin, event.durationMin)
    freeMin += Math.max(0, SUMMARY_FREE_END - SUMMARY_FREE_START - busy)
  }

  const eventById = new Map()
  for (const day of days) {
    for (const event of day.events) {
      const id = event.id ?? `${event.title}|${event.startDate}|${event.startMin}`
      if (!eventById.has(id)) eventById.set(id, event)
    }
  }
  const allEvents = [...eventById.values()].sort(
    (a, b) =>
      String(a.startDate ?? '').localeCompare(String(b.startDate ?? '')) ||
      (a.startMin ?? -1) - (b.startMin ?? -1),
  )
  const events = {
    count: allEvents.length,
    list: allEvents.slice(0, 12).map((event) => ({
      id: event.id ?? null,
      title: event.title,
      startDate: event.startDate ?? null,
      endDate: event.endDate ?? null,
      startMin: Number.isFinite(event.startMin) ? event.startMin : null,
      tagId: event.tagId ?? null,
    })),
  }

  const direction = to < today ? 'past' : from > today ? 'future' : 'current'
  const busiestText = busiestDay
    ? `${DAY_SHORT[weekdayOf(busiestDay.key)]} ${busiestDay.key.slice(8)} was your fullest day (${summaryHours(busiestDay.plannedMin)} planned)`
    : ''
  let takeaway
  if (direction === 'future') {
    if (total.count === 0 && events.count === 0) {
      takeaway = 'Nothing is scheduled in this period yet — plenty of room to plan.'
    } else {
      takeaway = `You have ${total.count} ${total.count === 1 ? 'task' : 'tasks'} scheduled (${summaryHours(total.plannedMin)} planned).`
      if (busiestDay) {
        takeaway += ` ${DAY_SHORT[weekdayOf(busiestDay.key)]} ${busiestDay.key.slice(8)} will be your fullest day (${summaryHours(busiestDay.plannedMin)} planned).`
      }
      if (events.count > 0) takeaway += ` You also have ${events.count} ${events.count === 1 ? 'event' : 'events'}.`
      if (freeMin > 0) takeaway += ` About ${summaryHours(freeMin)} is free between 7 AM and 10 PM.`
    }
  } else if (total.count === 0) {
    takeaway =
      events.count > 0
        ? `Nothing was scheduled, but there ${events.count === 1 ? 'was' : 'were'} ${events.count} ${events.count === 1 ? 'event' : 'events'} in this period.`
        : 'Nothing was scheduled in this period, so there is nothing to summarize yet.'
  } else {
    const pct = Math.round((total.completionRate ?? 0) * 100)
    takeaway = `You completed ${total.doneCount} of ${total.count} tasks (${pct}%).`
    if (busiestText) takeaway += ` ${busiestText}.`
    if (completionPoints !== null && completionPoints !== 0 && previous.count > 0) {
      takeaway += ` Completion is ${Math.abs(completionPoints)} points ${completionPoints > 0 ? 'up' : 'down'} on the previous ${keys.length}-day period.`
    }
    if (overdueCount > 0) {
      takeaway += ` ${overdueCount} scheduled ${overdueCount === 1 ? 'task is' : 'tasks are'} still open.`
    }
  }

  return {
    from,
    to,
    days: keys.length,
    direction,
    total,
    previous,
    delta: { completionPoints, completedMin: total.completedMin - previous.completedMin },
    byTag,
    busiestDay,
    overdueCount,
    freeMin,
    events,
    journal,
    highlights,
    takeaway,
  }
}

/** A period summary as plain lines for Ask AI's advice pass — every figure
    here was computed by this module from the real schedule, rendered once so
    the model advises on exact numbers instead of estimating them from raw
    task lists. Sections with nothing to say are omitted. */
export function summaryDigest(summary) {
  if (!summary) return ''
  const lines = [
    `Period: ${summary.from} to ${summary.to} (${summary.days} days, ${summary.direction})`,
  ]
  const { total, previous, delta } = summary
  const rate = total.completionRate === null ? '' : `, ${Math.round(total.completionRate * 100)}% complete`
  lines.push(
    `Tasks: ${total.count} planned (${summaryHours(total.plannedMin)} planned), ${total.doneCount} done (${summaryHours(total.completedMin)} done)${rate}, ${total.openCount} still open`,
  )
  if (previous.count > 0) {
    const prevRate =
      previous.completionRate === null ? '' : `, ${Math.round(previous.completionRate * 100)}% complete`
    const deltaText =
      delta.completionPoints === null || delta.completionPoints === 0
        ? ''
        : `, completion ${delta.completionPoints > 0 ? 'up' : 'down'} ${Math.abs(delta.completionPoints)} points`
    lines.push(
      `Previous ${summary.days} days: ${previous.count} tasks, ${previous.doneCount} done (${summaryHours(previous.completedMin)} done)${prevRate}${deltaText}`,
    )
  }
  if (summary.busiestDay) {
    lines.push(
      `Fullest day: ${summary.busiestDay.key} (${summaryHours(summary.busiestDay.plannedMin)} planned)`,
    )
  }
  if (summary.overdueCount > 0) lines.push(`Still open from before this period: ${summary.overdueCount}`)
  if (summary.freeMin > 0) {
    lines.push(
      `Free time inside the period (7 AM–10 PM windows, total across the period): ${summaryHours(summary.freeMin)}`,
    )
  }
  if (summary.highlights?.completedTitles?.length) {
    lines.push(`Completed tasks: ${summary.highlights.completedTitles.map((t) => `“${t}”`).join(', ')}`)
  }
  if (summary.highlights?.openTitles?.length) {
    lines.push(`Still open: ${summary.highlights.openTitles.map((t) => `“${t}”`).join(', ')}`)
  }
  if (summary.byTag?.length) {
    lines.push('By tag:')
    for (const row of summary.byTag) {
      lines.push(
        `- ${row.tag.name}: ${summaryHours(row.plannedMin)} planned, ${summaryHours(row.completedMin)} done` +
          (row.goalMin ? ` (goal ${summaryHours(row.goalMin)} for this period)` : ''),
      )
    }
  }
  if (summary.events?.count > 0) {
    const items = summary.events.list
      .map((e) => `${e.title} (${e.startDate ?? 'no day'}${e.startMin !== null ? `, ${minToLabel(e.startMin)}` : ', all day'})`)
      .join('; ')
    lines.push(
      `Events (${summary.events.count}): ${items}` +
        (summary.events.count > summary.events.list.length
          ? `; and ${summary.events.count - summary.events.list.length} more`
          : ''),
    )
  }
  if (summary.journal?.count > 0) {
    const items = summary.journal.list.map((n) => `“${n.title}” (${n.dayKey})`).join('; ')
    lines.push(
      `Journal notes in this period (${summary.journal.count}): ${items}` +
        (summary.journal.count > summary.journal.list.length
          ? `; and ${summary.journal.count - summary.journal.list.length} more`
          : ''),
    )
  }
  lines.push(`Takeaway: ${summary.takeaway}`)
  return lines.join('\n')
}

/** Minutes and counts grouped by tag, largest first. Untagged work is reported
    rather than dropped — an unlabelled majority is itself worth seeing. */
export function tagBreakdown(tasks, tags) {
  const buckets = new Map()
  const bump = (id, task) => {
    const bucket = buckets.get(id) ?? { id, plannedMin: 0, completedMin: 0, count: 0 }
    if (isTimed(task)) {
      bucket.plannedMin += task.durationMin
      if (task.done) bucket.completedMin += task.durationMin
    }
    bucket.count += 1
    buckets.set(id, bucket)
  }

  for (const task of tasks) bump(task.tagId ?? '__untagged', task)

  const byId = new Map(tags.map((t) => [t.id, t]))
  return [...buckets.values()]
    .map((bucket) => ({
      ...bucket,
      tag: byId.get(bucket.id) ?? { id: bucket.id, name: 'Untagged', color: 'var(--color-text-muted)' },
    }))
    .sort((a, b) => b.plannedMin - a.plannedMin || b.count - a.count)
}

/** Folds a tagBreakdown so a nested tag's time counts toward the tag it
    files under: "Work / Deep work" reports as Work. Child rows are merged
    away rather than kept alongside their parent — a chart showing both would
    draw the same hours twice, once under each name.
 *
 * The `seen` guard is not redundant with the cycle check ScheduleContext
 * already does: this is a pure module, tested and callable on any list of
 * tags, and a chart is not the place to discover a loop by hanging.
 */
export function rollUpTags(rows, tags) {
  const parentById = new Map(tags.map((t) => [t.id, t.parentId ?? null]))
  const rootOf = (id) => {
    let current = id
    const seen = new Set([id])
    let parent = parentById.get(current)
    while (parent && !seen.has(parent)) {
      seen.add(parent)
      current = parent
      parent = parentById.get(current)
    }
    return current
  }

  const byId = new Map(tags.map((t) => [t.id, t]))
  const buckets = new Map()
  for (const row of rows) {
    const id = rootOf(row.id)
    const bucket = buckets.get(id) ?? {
      id,
      plannedMin: 0,
      completedMin: 0,
      count: 0,
      // The root's own tag when it resolves; otherwise this row is already
      // standing in for something unnamed (untagged), so it keeps its own.
      tag: byId.get(id) ?? row.tag,
    }
    bucket.plannedMin += row.plannedMin
    bucket.completedMin += row.completedMin
    bucket.count += row.count
    buckets.set(id, bucket)
  }

  return [...buckets.values()].sort((a, b) => b.plannedMin - a.plannedMin || b.count - a.count)
}

/** Total focus-round minutes and round count across a set of day keys — one
    key for "today," seven for "this week." Callers pass whatever range they
    mean rather than this taking an opinion on it. */
export function focusStatsFor(sessions, keys) {
  const keySet = new Set(keys)
  let minutes = 0
  let count = 0
  for (const session of sessions) {
    if (!keySet.has(session.date)) continue
    minutes += session.minutes
    count += 1
  }
  return { minutes, count }
}

/** Focus minutes grouped by tag, largest first — the same shape and the
    same "report untagged rather than drop it" stance as tagBreakdown,
    just over completed focus rounds instead of scheduled tasks. */
export function focusByTag(sessions, tags) {
  const buckets = new Map()
  for (const session of sessions) {
    const id = session.tagId ?? '__untagged'
    const bucket = buckets.get(id) ?? { id, minutes: 0, count: 0 }
    bucket.minutes += session.minutes
    bucket.count += 1
    buckets.set(id, bucket)
  }

  const byId = new Map(tags.map((t) => [t.id, t]))
  return [...buckets.values()]
    .map((bucket) => ({
      ...bucket,
      tag: byId.get(bucket.id) ?? { id: bucket.id, name: 'Untagged', color: 'var(--color-text-muted)' },
    }))
    .sort((a, b) => b.minutes - a.minutes)
}

/** Open tasks whose day has already passed — the pile that quietly grows.
 *
 * A repeating task never joins that pile. Missing Tuesday's run is not work
 * left behind, it is a day of a habit that comes back tomorrow, and counting
 * every skipped morning would bury the one-off tasks this list exists for.
 */
export function overdueTasks(tasks, reference = todayKey()) {
  return tasks
    .filter(
      (task) =>
        !task.done && task.date !== null && task.date < reference && task.recurrence == null,
    )
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startMin ?? 0) - (b.startMin ?? 0))
}

/** The next few open blocks from `fromMin` on `reference` onward. */
export function upcomingTasks(tasks, reference, fromMin, limit = 3) {
  return tasks
    .filter((task) => {
      if (task.done || task.date === null || isSeriesTemplate(task)) return false
      if (task.date > reference) return true
      if (task.date < reference) return false
      return !isTimed(task) || task.startMin + task.durationMin > fromMin
    })
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.startMin ?? -1) - (b.startMin ?? -1) ||
        a.createdAt - b.createdAt,
    )
    .slice(0, limit)
}

/** The still-open tasks a task is waiting on, out of the full task list —
    `[]` when it has none, or once every blocker is done. "Blocked by" is a
    reminder, not an enforced constraint (see BlockedByPicker), so this is
    the one place that reminder actually gets computed; TaskRow and
    ItemDetail both just ask "does this list have anything in it." */
export function openBlockers(task, tasks) {
  if (!task.blockedBy || task.blockedBy.length === 0) return []
  const byId = new Map(tasks.map((t) => [t.id, t]))
  return task.blockedBy.map((id) => byId.get(id)).filter((t) => t && !t.done)
}

/** Which weekday finishes the largest share of its planned work, aggregated
    across a range of `rangeStats` rows by the day-of-week each key falls on.
    Ignores weekdays with too little history to mean anything — the same
    minimum-count guard weakestTag uses, just over a range that's rarely more
    than 30 rows, so a single busy Tuesday can't crown itself "best day." */
export function bestDayOfWeek(rows, minimumCount = 2) {
  const buckets = new Map()
  for (const row of rows) {
    const day = weekdayOf(row.key)
    const bucket = buckets.get(day) ?? { day, count: 0, doneCount: 0 }
    bucket.count += row.count
    bucket.doneCount += row.doneCount
    buckets.set(day, bucket)
  }
  const eligible = [...buckets.values()].filter((b) => b.count >= minimumCount)
  if (eligible.length === 0) return null
  return eligible
    .map((b) => ({ ...b, rate: b.doneCount / b.count }))
    .sort((a, b) => b.rate - a.rate)[0]
}

/** The tag with the worst completion rate over a set of tasks, ignoring tags
    with too little history to mean anything. */
export function weakestTag(tasks, tags, minimumCount = 3) {
  const rows = tagBreakdown(tasks, tags).filter((row) => row.count >= minimumCount)
  if (rows.length === 0) return null
  return rows
    .map((row) => ({ ...row, rate: row.count === 0 ? 1 : row.completedMin / (row.plannedMin || 1) }))
    .sort((a, b) => a.rate - b.rate)[0]
}
