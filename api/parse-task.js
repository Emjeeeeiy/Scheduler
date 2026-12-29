/* POST /api/parse-task
 *
 * Backs the command palette's explicit "Parse with AI" action — never a
 * per-keystroke call (see the client wiring in App.jsx/CommandPalette.jsx
 * for why: this runs in a box that re-filters on every keystroke, and a
 * network round trip there would make a fast UI feel slow). Someone typed
 * a sentence src/lib/parseQuickAdd.js's regex rules found no date/time in,
 * clicked one explicit button, and is waiting for exactly this one answer.
 *
 * Response shape mirrors parseQuickAdd's own return value on purpose —
 * `{ kind, title, date, endDate, startMin, endMin, durationMin }`, each field
 * null when not confidently found — so the client can treat both sources
 * identically. `kind` is 'task' or 'event': because this route only prefills
 * an editor (it never writes), an event is a perfectly good answer here even
 * with no day found — the form is where the person supplies it, so the chat's
 * "ask, don't guess" rule for dateless events does not apply. `date` is the
 * task's day or the event's first day; `endDate`/`endMin` are event-only.
 */

import { verifyRequest } from './_lib/auth.js'
import { generateJson } from './_lib/gemini.js'
import { ApiError, readJsonBody, route } from './_lib/pushRoute.js'
import { enforceAiLimits } from './_lib/rateLimit.js'
import { CAPS, readText } from './_lib/aiInput.js'

const MODEL = process.env.GEMINI_MODEL_FAST ?? 'gemini-3.5-flash-lite'

const SYSTEM_INSTRUCTION = `You turn a short, informally typed sentence into a calendar task or event.
"today" is the date given to you as the reference point — resolve every relative date ("tomorrow", "next Tuesday", "in 3 days") against it.
kind is "event" when the thing is a commitment that happens rather than work to get done — a meeting, an appointment, a flight, a conference, a holiday, lunch with someone ("dentist tomorrow at 3", "flight to Lisbon on the 12th", "conference Friday to Sunday") — and "task" for tickable work ("buy milk", "write the report", "call Ana"). When it is genuinely unclear, choose "task".
date must be an ISO calendar date in the exact form YYYY-MM-DD, or null if no day was stated or implied. For an event it is the first day.
endDate (events only) is the last day of a multi-day event ("Friday to Sunday" → that Sunday), or null for a task, a single-day event, or when no range was stated.
startMin is the number of minutes after local midnight (0-1439), or null if no time of day was stated. For a multi-day or all-day event it is null.
endMin (events only) is the end minute of a timed single-day event — from "3 to 4:30" it is 990; from a stated length ("at 3 for an hour") it is the start plus that length — or null when no end is stated, for a task, or for an all-day/multi-day event.
durationMin is the task's length in minutes, or null if no length was stated or impliable from a stated time range. For events, put the length in endMin instead and leave this null.
title is the task or event itself with the date/time words removed, keeping the person's original wording and capitalisation — never invent a title from nothing.
Never guess a field you are not reasonably confident about; null is the honest answer far more often than a wrong guess is a helpful one.`

const SCHEMA = {
  type: 'object',
  properties: {
    // Plain string, not an enum: sanitize accepts only 'event' as an event
    // and reads everything else as a task, so a garbled kind can never
    // misfile work as a commitment.
    kind: { type: ['string', 'null'] },
    title: { type: 'string' },
    date: { type: ['string', 'null'] },
    endDate: { type: ['string', 'null'] },
    startMin: { type: ['integer', 'null'] },
    endMin: { type: ['integer', 'null'] },
    durationMin: { type: ['integer', 'null'] },
  },
  required: ['kind', 'title', 'date', 'endDate', 'startMin', 'endMin', 'durationMin'],
}

// One pattern for both checks below — the request's own `today` and
// whatever date the model hands back must be the identical shape.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Every field here came out of the model, so none of it is trusted until
    it's re-checked against the same shape parseQuickAdd's own output
    already has to satisfy — see normalize.js's stance on any data crossing
    a network boundary. A malformed date or an out-of-range minute becomes
    null rather than reaching the create form looking legitimate. */
const minuteOrNull = (value) =>
  Number.isInteger(value) && value >= 0 && value <= 1439 ? value : null

function sanitize(result) {
  const title = typeof result?.title === 'string' ? result.title.trim() : ''
  const date = typeof result?.date === 'string' && ISO_DATE.test(result.date) ? result.date : null
  const rawStart = minuteOrNull(result?.startMin)
  const durationMin =
    Number.isInteger(result?.durationMin) && result.durationMin > 0 && result.durationMin <= 24 * 60
      ? result.durationMin
      : null

  if (result?.kind === 'event') {
    // An end before the start is a typo, not an intention (the editor's own
    // rule): collapse to the single day rather than prefill a range the
    // event form would have to repair. A span keeps no clock times — a run
    // of days covers them whole.
    const endDate =
      typeof result?.endDate === 'string' && ISO_DATE.test(result.endDate) && date && result.endDate > date
        ? result.endDate
        : date
    const spanning = Boolean(date && endDate && endDate > date)
    let endMin = spanning ? null : minuteOrNull(result?.endMin)
    if (endMin !== null && rawStart !== null && endMin <= rawStart) endMin = null
    if (endMin === null && !spanning && rawStart !== null && durationMin && rawStart + durationMin <= 1439) {
      endMin = rawStart + durationMin
    }
    return {
      kind: 'event',
      title,
      date,
      endDate,
      startMin: date && !spanning ? rawStart : null,
      endMin: date && !spanning ? endMin : null,
      durationMin: null,
    }
  }

  // A start time with no date to belong to is meaningless — the same rule
  // normalizeTask enforces for every task in this app.
  return { kind: 'task', title, date, endDate: null, startMin: date ? rawStart : null, endMin: null, durationMin }
}

export default route('parse-task', ['POST'], async (req, res) => {
  const uid = await verifyRequest(req)
  const body = readJsonBody(req)

  const text = readText(body.text, CAPS.quickAddText)
  if (!text) throw new ApiError(400, 'text is required.')
  if (typeof body.today !== 'string' || !ISO_DATE.test(body.today)) {
    throw new ApiError(400, 'today must be a YYYY-MM-DD date key.')
  }

  await enforceAiLimits('parseTask', uid)

  const prompt = `today: ${body.today}\nsentence: ${JSON.stringify(text)}`

  const result = await generateJson({
    model: MODEL,
    systemInstruction: SYSTEM_INSTRUCTION,
    prompt,
    schema: SCHEMA,
    // Matches (with a little margin) parseTaskAi's own 12000ms client
    // budget — generateJson's 8000ms default was never actually enough
    // room for that, a latent mismatch that happened not to matter until
    // a slow response actually occurred. See enrich-task.js's identical
    // fix for the full reasoning.
    timeoutMs: 11000,
  })

  return res.status(200).json(sanitize(result))
})
