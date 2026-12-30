/* The one place that talks to /api/* — every caller (TaskEditor's tag
 * suggestion, TodayView's "Plan my day", the command palette's "Parse with
 * AI") gets the identical contract: authenticate, ask, and on ANYTHING
 * short of a clean answer — offline, a timeout, a 429 from Gemini's
 * unpublished and unraisable free-tier rate limit, a signed-out session —
 * resolve to `null` rather than throw.
 *
 * That contract is deliberate, not an oversight: every one of these calls
 * is an ENHANCEMENT over a heuristic that already answered (or, for
 * quick-add, a title the person can still save as-is). A network error
 * here is never the caller's problem to handle — it's this module's job to
 * make sure it never has to.
 */

import { callApi } from './apiClient.js'

/** @return a tagId, or null when nothing was confidently suggested OR the
    call didn't complete — the caller cannot and should not tell the two
    apart. */
export async function suggestTagAi({ title, tags }) {
  const result = await callApi('/api/suggest-tag', { title, tags })
  return result?.tagId ?? null
}

/** @return `{ kind, title, date, endDate, startMin, endMin, durationMin }`
    (parseQuickAdd's own shape, plus the event twin's end fields) or null if
    the call didn't complete. `kind` 'event' opens the event editor. */
export async function parseTaskAi({ text, today }) {
  return callApi('/api/parse-task', { text, today }, { timeoutMs: 12000 })
}

/** @return `[{ taskId, startMin }]`, already validated server-side, or null.
    The caller (TodayView) re-validates against its own live free slots
    with isValidAiPlan before ever showing this — see autoSchedule.js for
    why a second check on the client's own current data still matters. */
export async function planDayAi({ tasks, slots }) {
  const result = await callApi('/api/plan-day', { tasks, slots }, { timeoutMs: 15000 })
  return result?.placements ?? null
}

/** @return `{ tagId, durationMin, startMin, subtasks, notes }`, every field
    independently nullable (a partial answer is still useful), already
    validated server-side against the real tags/slots this request sent —
    or null if the call didn't complete. Runs on GEMINI_MODEL_FAST now (see
    api/enrich-task.js) after live testing showed the reasoning-tier model
    taking long enough that a debounced while-you-type suggestion felt
    broken rather than merely slow — a shorter timeout to match. */
export async function enrichTaskAi(payload) {
  return callApi('/api/enrich-task', payload, { timeoutMs: 12000 })
}

/** The event twin of enrichTaskAi: `{ tagId, durationMin, startMin, notes }`,
    every field independently nullable, validated server-side against the
    real tags and free windows this request sent — or null if the call didn't
    complete. `durationMin` is the suggested length; the event form turns a
    suggested start + length into its end-time field. The URL is rewritten to
    the enrich-task function in vercel.json (one function for both, to stay
    within Vercel's 12-function Hobby limit); `kind` tells it which editor is
    asking. */
export async function enrichEventAi(payload) {
  return callApi('/api/enrich-event', { ...payload, kind: 'event' }, { timeoutMs: 12000 })
}

/** @return `[{ kind, title, date, endDate, startMin, endMin, durationMin }]`
    — the things a journal note says its writer means to do, every field but
    the title nullable (an event row always carries its date) —
    already rebuilt and range-checked server-side (api/note-tasks.js), or null
    if the call didn't complete. An EMPTY list is a real answer ("nothing to
    plan in this note") and is deliberately not null: the caller tells "the AI
    found nothing" from "couldn't reach AI". The caller (the Journal's Plan it)
    places these into free time itself — see placeNoteTasks.

    `text` is the note as plain lines (noteOutline in packages/shared), sent
    only because someone pressed the button that says so. */
export async function notePlanAi({ text, day, today }) {
  const result = await callApi('/api/note-tasks', { text, day, today }, { timeoutMs: 16000 })
  return Array.isArray(result?.tasks) ? result.tasks : null
}

/** @return `{ status: 'reply'|'act'|'suggest', reply, items, skipped }`, already
    validated server-side per-item against the real tags/free-time this request
    sent (api/ai-schedule.js): `reply` is what the assistant says; `items` are
    the tasks to apply (act) or the ideas to offer (suggest) — or null if the
    call didn't complete, which the caller (AiChatModal) shows as a friendly
    failure with Try again rather than a dead end. The heaviest of the calls
    (a whole conversation plus a week of free time in, up to twenty items out),
    so it gets the longest timeout — and unlike enrich-task's silent debounced
    suggestion, this is a foreground "I clicked Send and am watching a Thinking…
    line," where a few seconds of real wait is normal for a chat-style reply,
    not a sign something's broken. */
export async function aiScheduleAi(payload) {
  return callApi('/api/ai-schedule', payload, { timeoutMs: 30000 })
}
