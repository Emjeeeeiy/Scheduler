/* What an Ask AI reply did, as rows a person can read at a glance.
 *
 * The chat used to answer an action with one line — "Done — created 2." — which
 * said nothing about WHAT: no day, no time, no tag, and no word about a time it
 * could not use. This turns the route's sanitized items into one row per change
 * (title, when, how long, which tag; for a change, what it was → what it is now;
 * for a removal, what is going), plus the plain notes that matter: a clash with
 * something already booked, a time that has already passed today, a value the
 * model gave that could not be read.
 *
 * The same file holds the two other small, pure pieces of wording the chat needs
 * that are not about a change: the first name it greets someone by, and the
 * greeting itself (firstNameOf, greetingFor), and the plain-text account of ideas
 * it offered but that were not added yet (ideasContext).
 *
 * Pure, and JSX-free so it is tested under node:test; AiChatModal draws the rows.
 * It runs BEFORE the items are applied, because an update needs the task as it is
 * now to show "was". Nothing here is sent anywhere except `context`, the same
 * facts in plain text, which goes back to the model as what the assistant did so
 * "make that 8pm instead" has something to point at.
 */

import { durationLabel, formatDayLabel, minToLabel, minToTimeValue, relativeDayLabel } from '@cadence/shared/date.js'
import { DEFAULT_DURATION_MIN, DEFAULT_EVENT_DURATION_MIN } from '@cadence/shared/normalize.js'

const NO_DAY = 'No day set'
const NO_TIME = 'No time set'
const PRIORITY_NAMES = { low: 'Low', normal: 'Normal', high: 'High' }
const MAX_CLASH_NAMES = 2

const hasTime = (value) => Number.isFinite(value)

/** "7:00–8:30 PM", or "11:30 PM–12:30 AM" when the half of the day changes. */
function rangeLabel(startMin, durationMin) {
  const endMin = startMin + durationMin
  const from = minToLabel(startMin)
  const to = minToLabel(endMin % (24 * 60))
  const [fromClock, fromSuffix] = from.split(' ')
  const toSuffix = to.split(' ')[1]
  return fromSuffix === toSuffix && endMin < 24 * 60 ? `${fromClock}–${to}` : `${from}–${to}`
}

const dayLabel = (date, today) => (date ? relativeDayLabel(date, today) : NO_DAY)
const timeLabel = (startMin) => (hasTime(startMin) ? minToLabel(startMin) : NO_TIME)

/** An event's days as the row reads them: one day by its friendly name, a run
    of days as both dates ("Fri, Nov 20 – Sun, Nov 22"). */
function eventDayLabel(startDate, endDate, today) {
  if (!startDate) return NO_DAY
  if (!endDate || endDate === startDate) return relativeDayLabel(startDate, today)
  return `${formatDayLabel(startDate)} – ${formatDayLabel(endDate)}`
}

/** How long an event item will occupy, from its own end where it has one. */
function eventDurationOf(startMin, endMin, before) {
  if (hasTime(startMin) && hasTime(endMin) && endMin > startMin) return endMin - startMin
  if (hasTime(before?.durationMin)) return before.durationMin
  return DEFAULT_EVENT_DURATION_MIN
}

/** The block an item will occupy on a day, or null when it has no time to clash. */
function blockOf(item, before) {
  // A note occupies no time on a day, so it can never clash — no block.
  if (item.kind === 'note') return null
  if (item.kind === 'event') {
    if (item.action === 'remove') return null
    if (item.action === 'create') {
      if (!item.startDate || !hasTime(item.startMin)) return null
      return {
        id: null,
        title: item.title,
        date: item.startDate,
        startMin: item.startMin,
        durationMin: eventDurationOf(item.startMin, item.endMin),
      }
    }
    const patch = item.patch ?? {}
    const date = patch.startDate ?? before?.startDate ?? null
    const startMin = 'startMin' in patch ? patch.startMin : (before?.startMin ?? null)
    const endMin = 'endMin' in patch ? patch.endMin : (before?.endMin ?? null)
    if (!date || !hasTime(startMin)) return null
    return {
      id: item.eventId,
      title: patch.title ?? before?.title ?? 'an event',
      date,
      startMin,
      durationMin: eventDurationOf(startMin, endMin, before),
    }
  }
  if (item.action === 'create') {
    if (!item.date || !hasTime(item.startMin)) return null
    return {
      id: null,
      title: item.title,
      date: item.date,
      startMin: item.startMin,
      durationMin: item.durationMin ?? DEFAULT_DURATION_MIN,
    }
  }
  if (item.action !== 'update') return null
  const patch = item.patch ?? {}
  const date = patch.date ?? before?.date ?? null
  const startMin = 'startMin' in patch ? patch.startMin : (before?.startMin ?? null)
  if (!date || !hasTime(startMin)) return null
  return {
    id: item.taskId,
    title: patch.title ?? before?.title ?? 'a task',
    date,
    startMin,
    durationMin: patch.durationMin ?? before?.durationMin ?? DEFAULT_DURATION_MIN,
  }
}

const overlaps = (a, b) =>
  a.startMin < b.startMin + Math.max(1, b.durationMin) && b.startMin < a.startMin + Math.max(1, a.durationMin)

/** Up to two names with their times, then "and N more". */
function clashNote(clashes) {
  const named = clashes
    .slice(0, MAX_CLASH_NAMES)
    .map((c) => `“${c.title}” (${rangeLabel(c.startMin, Math.max(1, c.durationMin))})`)
  const more = clashes.length - named.length
  return `Overlaps ${named.join(', ')}${more > 0 ? ` and ${more} more` : ''} — kept at the time you gave.`
}

/**
 * @param items   the route's sanitized items (api/ai-schedule.js)
 * @param context
 *   tasks     every task, as they are right now (for "was" and for titles)
 *   events    every event, as they are right now (same, for event items)
 *   notes     every journal note's metadata (same, for note items)
 *   tags      the account's tags
 *   dayItems  (dayKey) => the timed tasks and single-day events already on that
 *             day, each { id, title, startMin, durationMin }
 *   today     today's day key
 *   nowMin    minutes since midnight now, or null
 * @return rows: { action, kind, title, meta[], changes[], tag, note, warnings[], context }
 *   (a create row also has `when`, e.g. "on 2026-08-25 at 07:00 for 60 min")
 */
export function describeChanges(
  items,
  { tasks = [], events = [], notes = [], tags = [], dayItems = () => [], today, nowMin = null },
) {
  const taskById = new Map(tasks.map((task) => [task.id, task]))
  const eventById = new Map(events.map((event) => [event.id, event]))
  const noteById = new Map(notes.map((note) => [note.id, note]))
  const tagById = new Map(tags.map((tag) => [tag.id, tag]))
  const tagName = (id) => tagById.get(id)?.name ?? 'No tag'
  const beforeOf = (item) =>
    item.kind === 'note'
      ? noteById.get(item.noteId)
      : item.kind === 'event'
        ? eventById.get(item.eventId)
        : taskById.get(item.taskId)

  // Items about to move or go are not obstacles where they were: an update has
  // its own new block below, and a removed task or event leaves its slot free.
  const leaving = new Set(
    items
      .filter((i) => i.action !== 'create')
      .map((i) => (i.kind === 'note' ? i.noteId : i.kind === 'event' ? i.eventId : i.taskId)),
  )
  const blocks = items.map((item) => blockOf(item, beforeOf(item)))

  return items.map((item, index) => {
    const before = beforeOf(item)
    const kind = item.kind === 'event' ? 'event' : item.kind === 'note' ? 'note' : 'task'
    const issues = item.issues ?? []
    const block = blocks[index]
    const warnings = []

    if (block) {
      const clashes = [
        ...dayItems(block.date)
          .filter((other) => !leaving.has(other.id) && hasTime(other.startMin) && hasTime(other.durationMin))
          .map((other) => ({ title: other.title, startMin: other.startMin, durationMin: other.durationMin })),
        ...blocks
          .filter((other, i) => i !== index && other && other.date === block.date)
          .map((other) => ({ title: other.title, startMin: other.startMin, durationMin: other.durationMin })),
      ].filter((other) => overlaps(block, other))
      if (clashes.length > 0) warnings.push(clashNote(clashes))
      if (block.date === today && nowMin !== null && block.startMin < nowMin) {
        warnings.push('That time has already passed today.')
      }
    }
    if (issues.includes('time')) {
      warnings.push(
        item.action === 'update'
          ? 'Couldn’t read a time from that, so the time wasn’t changed.'
          : 'Couldn’t read a time from that, so it has no start time.',
      )
    }
    if (issues.includes('date')) warnings.push('Couldn’t read the day that was given — please check it.')
    if (issues.includes('content')) warnings.push('Some of the writing couldn’t be used, so part of it was left out.')

    if (item.action === 'remove') {
      const title = before?.title ?? (kind === 'note' ? 'a note' : kind === 'event' ? 'an event' : 'a task')
      const meta = before
        ? kind === 'note'
          ? [dayLabel(before.dayKey, today)]
          : kind === 'event'
            ? [
                eventDayLabel(before.startDate, before.endDate, today),
                hasTime(before.startMin) ? timeLabel(before.startMin) : 'All day',
              ]
            : [dayLabel(before.date, today), timeLabel(before.startMin)]
        : []
      return {
        action: 'remove',
        kind,
        title,
        meta,
        changes: [],
        tag: null,
        note: null,
        warnings,
        context:
          kind === 'note'
            ? `Removed note "${title}".`
            : kind === 'event'
              ? `Removed event "${title}".`
              : `Removed "${title}".`,
      }
    }

    if (item.action === 'update') {
      // A note update is an append, and says so: the writing that was already
      // there is untouched, which is the whole point of saying it this way.
      if (kind === 'note') {
        const blocks = Array.isArray(item.blocks) ? item.blocks : []
        const beforeTitle = before?.title ?? 'a note'
        return {
          action: 'update',
          kind,
          title: beforeTitle,
          meta: [],
          changes: [
            `Added ${blocks.length} new ${blocks.length === 1 ? 'block' : 'blocks'} at the end`,
          ],
          tag: null,
          note: null,
          warnings,
          context: `Appended to note "${beforeTitle}": ${blocks.length} new ${blocks.length === 1 ? 'block' : 'blocks'}.`,
        }
      }
      const patch = item.patch ?? {}
      const beforeTitle = before?.title ?? (kind === 'event' ? 'an event' : 'a task')
      const changes = []
      const facts = []
      // A field the model set to what the item already has is not a change, and
      // "Tag: Work → Work" is noise. With the item gone there is nothing to
      // compare against, so everything counts.
      const differs = (now, was) => !before || now !== was
      if ('title' in patch && differs(patch.title, before?.title)) {
        changes.push(`Renamed from “${beforeTitle}”`)
        facts.push(`title to "${patch.title}"`)
      }
      if (kind === 'event') {
        // Start and end are told apart by name: "Day: Fri → Sat" would leave
        // a spanning event's other end anyone's guess.
        if ('startDate' in patch && differs(patch.startDate, before?.startDate ?? null)) {
          changes.push(`Starts: ${dayLabel(before?.startDate, today)} → ${dayLabel(patch.startDate, today)}`)
          facts.push(`start day to ${patch.startDate}`)
        }
        if ('endDate' in patch && differs(patch.endDate, before?.endDate ?? null)) {
          changes.push(`Ends: ${dayLabel(before?.endDate, today)} → ${dayLabel(patch.endDate, today)}`)
          facts.push(`end day to ${patch.endDate}`)
        }
        if ('startMin' in patch && differs(patch.startMin, before?.startMin ?? null)) {
          changes.push(`Start time: ${timeLabel(before?.startMin)} → ${timeLabel(patch.startMin)}`)
          facts.push(patch.startMin === null ? 'all day' : `start to ${minToTimeValue(patch.startMin)}`)
        }
        if ('endMin' in patch && differs(patch.endMin, before?.endMin ?? null)) {
          changes.push(`End time: ${timeLabel(before?.endMin)} → ${timeLabel(patch.endMin)}`)
          facts.push(patch.endMin === null ? 'no set end' : `end to ${minToTimeValue(patch.endMin)}`)
        }
      } else {
        if ('date' in patch && differs(patch.date, before?.date ?? null)) {
          changes.push(`Day: ${dayLabel(before?.date, today)} → ${dayLabel(patch.date, today)}`)
          facts.push(`day to ${patch.date}`)
        }
        if ('startMin' in patch && differs(patch.startMin, before?.startMin ?? null)) {
          changes.push(`Time: ${timeLabel(before?.startMin)} → ${timeLabel(patch.startMin)}`)
          facts.push(`start to ${minToTimeValue(patch.startMin)}`)
        }
        if ('durationMin' in patch && differs(patch.durationMin, before?.durationMin ?? DEFAULT_DURATION_MIN)) {
          changes.push(`Length: ${durationLabel(before?.durationMin ?? DEFAULT_DURATION_MIN)} → ${durationLabel(patch.durationMin)}`)
          facts.push(`length to ${patch.durationMin} min`)
        }
      }
      if ('tagId' in patch && differs(patch.tagId, before?.tagId ?? null)) {
        changes.push(`Tag: ${tagName(before?.tagId)} → ${tagName(patch.tagId)}`)
        facts.push(`tag to ${tagName(patch.tagId)}`)
      }
      // Priority after tag, as the row has always ordered its lines.
      if (
        kind === 'task' &&
        'priority' in patch &&
        differs(patch.priority, before?.priority ?? 'normal')
      ) {
        changes.push(`Priority: ${PRIORITY_NAMES[before?.priority ?? 'normal']} → ${PRIORITY_NAMES[patch.priority]}`)
        facts.push(`priority to ${patch.priority}`)
      }
      if ('notes' in patch && differs(patch.notes, before?.notes ?? '')) {
        changes.push('Notes updated')
        facts.push('notes')
      }
      // Possible when every field it set already matched; said, not left blank.
      if (changes.length === 0) {
        changes.push('Already set that way')
        facts.push('nothing (already that way)')
      }
      return {
        action: 'update',
        kind,
        title: patch.title ?? beforeTitle,
        meta: [],
        changes,
        tag: null,
        note: null,
        warnings,
        context:
          kind === 'event'
            ? `Changed event "${beforeTitle}": ${facts.join(', ')}.`
            : `Changed "${beforeTitle}": ${facts.join(', ')}.`,
      }
    }

    // create
    if (kind === 'note') {
      const blocks = Array.isArray(item.blocks) ? item.blocks : []
      const todos = blocks.filter((block) => block.type === 'todo').length
      const meta = [
        dayLabel(item.dayKey, today),
        todos > 0 ? `${todos} to-do ${todos === 1 ? 'item' : 'items'}` : `${blocks.length} blocks`,
      ]
      const when = [
        item.dayKey ? `on ${item.dayKey}` : 'with no day',
        `with ${blocks.length} ${blocks.length === 1 ? 'block' : 'blocks'}`,
      ].join(' ')
      return {
        action: 'create',
        kind,
        title: item.title,
        meta,
        changes: [],
        tag: null,
        note: null,
        warnings,
        when,
        context: `Created note "${item.title}" ${when}.`,
      }
    }

    if (kind === 'event') {
      const duration = eventDurationOf(item.startMin, item.endMin)
      const timed = hasTime(item.startMin)
      const meta = [eventDayLabel(item.startDate, item.endDate, today)]
      meta.push(timed ? rangeLabel(item.startMin, duration) : 'All day')
      if (timed) meta.push(durationLabel(duration))

      const when = [
        item.endDate && item.endDate !== item.startDate
          ? `from ${item.startDate} to ${item.endDate}`
          : item.startDate
            ? `on ${item.startDate}`
            : 'with no day',
        timed ? `at ${minToTimeValue(item.startMin)}` : 'all day',
        timed ? `for ${duration} min` : null,
      ].filter(Boolean)
      return {
        action: 'create',
        kind,
        title: item.title,
        meta,
        changes: [],
        tag: item.tagId ? (tagById.get(item.tagId) ?? null) : null,
        note: item.notes || null,
        warnings,
        when: when.join(' '),
        context: `Created event "${item.title}" ${when.join(' ')}.`,
      }
    }

    const durationMin = item.durationMin ?? null
    const meta = [dayLabel(item.date, today)]
    meta.push(hasTime(item.startMin) ? rangeLabel(item.startMin, durationMin ?? DEFAULT_DURATION_MIN) : NO_TIME)
    if (durationMin) meta.push(durationLabel(durationMin))
    if (item.priority && item.priority !== 'normal') meta.push(`${PRIORITY_NAMES[item.priority]} priority`)

    const when = [
      item.date ? `on ${item.date}` : 'with no day',
      hasTime(item.startMin) ? `at ${minToTimeValue(item.startMin)}` : null,
      durationMin ? `for ${durationMin} min` : null,
    ].filter(Boolean)
    return {
      action: 'create',
      kind,
      title: item.title,
      meta,
      changes: [],
      tag: item.tagId ? (tagById.get(item.tagId) ?? null) : null,
      note: item.notes || null,
      warnings,
      // The same phrase the context is built from, for an idea that has not been
      // created yet and so cannot say "Created" (see ideasContext).
      when: when.join(' '),
      context: `Created "${item.title}" ${when.join(' ')}.`,
    }
  })
}

/** The line under a reply that left some of what it was asked for out — the route
    drops an item it cannot validate or past its limit, and "all done" must not be
    said over a list that lost a few. */
export function skippedNote(skipped) {
  if (!Number.isInteger(skipped) || skipped < 1) return null
  return `${skipped} more couldn’t be added — try ${skipped === 1 ? 'it' : 'them'} in another message.`
}

/** The rows as plain text for the model, so a later turn knows what was done. */
export function changesContext(rows) {
  return rows.map((row) => row.context).join('\n')
}

/** Ideas the assistant offered, as plain text for the model: what was suggested
    and that none of it exists yet, so "add the first two" has something to point
    at and "that is already on my list" is not taken for a created task. Added
    ones are reported on their own lines, by applyAndReport, as any change is. */
export function ideasContext(rows) {
  return rows
    .map((row) => {
      const what = `Suggested "${row.title}" ${row.when ?? ''}`.trim()
      return `${what} (not added yet).`
    })
    .join('\n')
}

/** The first word of an account's display name, or '' when there is none. Only
    this word is ever sent to the AI route (never the whole name), and a display
    name that is really an email address is not a name to greet someone by. */
export function firstNameOf(displayName) {
  if (typeof displayName !== 'string') return ''
  const word = displayName.trim().split(/\s+/)[0] ?? ''
  return word.includes('@') ? '' : word
}

/** "Good evening, Sam" — by the time of day, and plain "Good evening" without a
    name. Small hours get a plain "Hello": "good evening" at 2 AM reads as a slip. */
export function greetingFor(minOfDay, firstName) {
  const hour = Number.isFinite(minOfDay) ? Math.floor(minOfDay / 60) : -1
  let hello = 'Hello'
  if (hour >= 5 && hour < 12) hello = 'Good morning'
  else if (hour >= 12 && hour < 17) hello = 'Good afternoon'
  else if (hour >= 17 && hour < 22) hello = 'Good evening'
  return firstName ? `${hello}, ${firstName}` : hello
}
