/* Everything an AI route accepts from a client, checked and SIZED here before
 * any of it reaches a prompt — the same stance pushInput.js takes for Redis.
 *
 * The sizes are the point. A prompt is paid for by the token, and Vercel will
 * accept a ~4.5 MB body, so an uncapped field is a way to spend the whole
 * shared Gemini quota in a handful of requests. Each cap below sits well above
 * anything the app itself ever sends (see the callers in TaskEditor.jsx,
 * TodayView.jsx, AiChatModal.jsx and App.jsx); anything past it is clipped or
 * dropped, never rejected outright, because every one of these routes is an
 * enhancement with a heuristic already on screen.
 */

import { clip } from './pushInput.js'

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export const CAPS = {
  title: 300,
  quickAddText: 500,
  tags: 100,
  tagId: 100,
  tagName: 60,
  slots: 60,
  history: 15,
  historyTitle: 200,
  planTasks: 100,
  taskTitle: 200,
  existingTasks: 40,
  existingEvents: 40,
  existingNotes: 40,
  noteOutlines: 10,
  noteOutlineChars: 3000,
  // The advice pass's computed-figures digest (client-rendered from the
  // exact local summary — see summaryDigest in shared stats).
  reportDigest: 6000,
  messages: 12,
  // The first word of an account's display name, so the chat can greet someone by
  // name. Nothing longer is a first name worth sending.
  firstName: 40,
  // Raised from 2000: a detailed message that lists a week of tasks is where the
  // times are, and clipping it dropped whatever came last without a word. The
  // composer stops typing at this length (AiChatModal's MAX_MESSAGE_CHARS), so
  // the client never sends more than the server keeps.
  messageChars: 4000,
  // A journal note's lines, as the Journal's "Plan it" sends them. The largest
  // thing any route reads by a long way, and the one place an AI route is sent
  // what someone WROTE — so it is capped here and cut at a line by the client
  // before it is ever sent (OUTLINE_MAX in packages/shared/src/journal.js).
  noteText: 8000,
}

const PRIORITIES = new Set(['low', 'normal', 'high'])
const MINUTES_PER_DAY = 24 * 60

const isId = (value) => typeof value === 'string' && value.length > 0 && value.length <= CAPS.tagId
const isMinute = (value) => Number.isInteger(value) && value >= 0 && value <= MINUTES_PER_DAY
const finiteOrNull = (value) => (Number.isFinite(value) ? value : null)

/** A trimmed, clipped string, or '' when it isn't one. */
export function readText(raw, max) {
  return typeof raw === 'string' ? clip(raw, max) : ''
}

/** `[{ id, name }]` — the account's tags, as offered to the model. */
export function readTags(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((tag) => isId(tag?.id) && typeof tag?.name === 'string')
    .slice(0, CAPS.tags)
    .map((tag) => ({ id: tag.id, name: clip(tag.name, CAPS.tagName) }))
}

/** `[{ startMin, endMin }]`, or with `dated`, `[{ date, startMin, endMin }]`. */
export function readSlots(raw, { dated = false } = {}) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (slot) =>
        isMinute(slot?.startMin) &&
        isMinute(slot?.endMin) &&
        slot.endMin > slot.startMin &&
        (!dated || (typeof slot.date === 'string' && ISO_DATE.test(slot.date))),
    )
    .slice(0, CAPS.slots)
    .map((slot) => (dated ? { date: slot.date, startMin: slot.startMin, endMin: slot.endMin } : { startMin: slot.startMin, endMin: slot.endMin }))
}

/** The account's recent tasks: titles, tags and timings only. */
export function readHistory(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .slice(0, CAPS.history)
    .filter((entry) => typeof entry?.title === 'string' && entry.title.trim())
    .map((entry) => ({
      title: clip(entry.title, CAPS.historyTitle),
      tagId: isId(entry.tagId) ? entry.tagId : null,
      durationMin: finiteOrNull(entry.durationMin),
      startMin: finiteOrNull(entry.startMin),
    }))
}

/** Plan-day's candidates. A task without a usable length can't be placed, so
    it is dropped rather than guessed at. */
export function readPlanTasks(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (task) =>
        isId(task?.id) &&
        typeof task?.title === 'string' &&
        Number.isInteger(task?.durationMin) &&
        task.durationMin > 0 &&
        task.durationMin <= MINUTES_PER_DAY,
    )
    .slice(0, CAPS.planTasks)
    .map((task) => ({
      id: task.id,
      title: clip(task.title, CAPS.taskTitle),
      durationMin: task.durationMin,
      priority: PRIORITIES.has(task.priority) ? task.priority : 'normal',
    }))
}

/** The AI chat's open tasks — the only things an update or removal may name. */
export function readExistingTasks(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (task) =>
        isId(task?.id) &&
        typeof task?.title === 'string' &&
        (task.date === null || task.date === undefined || (typeof task.date === 'string' && ISO_DATE.test(task.date))),
    )
    .slice(0, CAPS.existingTasks)
    .map((task) => ({
      id: task.id,
      title: clip(task.title, CAPS.taskTitle),
      date: task.date ?? null,
      startMin: finiteOrNull(task.startMin),
      durationMin: finiteOrNull(task.durationMin),
      tagId: isId(task.tagId) ? task.tagId : null,
    }))
}

/** The AI chat's upcoming events — the only events an update or removal may
    name. `repeating` is kept (as a plain boolean) only so the prompt can say
    which ones exist but must be left to the editor; the route's sanitizer
    builds its eligible map from the non-repeating ones alone, so an id the
    model lifts from the repeating list is dropped like any invented id. */
export function readExistingEvents(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (event) =>
        isId(event?.id) &&
        typeof event?.title === 'string' &&
        (event.startDate === null ||
          event.startDate === undefined ||
          (typeof event.startDate === 'string' && ISO_DATE.test(event.startDate))) &&
        (event.endDate === null ||
          event.endDate === undefined ||
          (typeof event.endDate === 'string' && ISO_DATE.test(event.endDate))),
    )
    .slice(0, CAPS.existingEvents)
    .map((event) => ({
      id: event.id,
      title: clip(event.title, CAPS.taskTitle),
      startDate: event.startDate ?? null,
      endDate: event.endDate ?? null,
      startMin: finiteOrNull(event.startMin),
      endMin: finiteOrNull(event.endMin),
      tagId: isId(event.tagId) ? event.tagId : null,
      repeating: event.repeating === true || Boolean(event.recurrence),
    }))
}

/** The AI chat's journal notes — the only notes an append or removal may
    name. Metadata only (title, day, excerpt): the entry text behind
    `excerpt` is the writer's own, and the capped outlines below are the
    separate, deliberate slice for reading. */
export function readExistingNotes(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (note) =>
        isId(note?.id) &&
        typeof note?.title === 'string' &&
        (note.dayKey === null ||
          note.dayKey === undefined ||
          (typeof note.dayKey === 'string' && ISO_DATE.test(note.dayKey))),
    )
    .slice(0, CAPS.existingNotes)
    .map((note) => ({
      id: note.id,
      title: clip(note.title, CAPS.taskTitle),
      dayKey: note.dayKey ?? null,
      excerpt: typeof note.excerpt === 'string' ? clip(note.excerpt, 160) : '',
    }))
}

/** Recent notes as plain lines (noteOutline client-side), keyed by the same
    ids as readExistingNotes, so the model can answer from — and append to —
    writing it has actually seen. Capped twice over: few notes, few chars
    each, so a chat turn cannot ship the whole journal. */
export function readNoteOutlines(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((entry) => isId(entry?.id) && typeof entry?.text === 'string' && entry.text.trim())
    .slice(0, CAPS.noteOutlines)
    .map((entry) => ({ id: entry.id, text: clip(entry.text, CAPS.noteOutlineChars) }))
}

/** A first name: the first word of whatever was sent, clipped, or '' when there is
    none. Only a name to greet someone by: a full display name or a sentence is cut
    down to its first word, and a word that is too long to be a name, or that is an
    email address (some accounts use one as their display name), is dropped rather
    than sent. */
export function readFirstName(raw) {
  if (typeof raw !== 'string') return ''
  const word = raw.trim().split(/\s+/)[0] ?? ''
  if (word.includes('@')) return ''
  return [...word].length <= CAPS.firstName ? word : ''
}

/** Which day leads the week (0 Sunday, 1 Monday) for resolving "this week"
    in a summary request — the client's own setting, validated to those two
    values, Monday when anything else arrives. */
export function readWeekStartsOn(raw) {
  return raw === 0 ? 0 : 1
}

const ROLES = new Set(['user', 'assistant'])

/** The chat so far: the most recent turns, each clipped. */
export function readMessages(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((m) => ROLES.has(m?.role) && typeof m?.content === 'string' && m.content.trim())
    .slice(-CAPS.messages)
    .map((m) => ({ role: m.role, content: clip(m.content, CAPS.messageChars) }))
}
