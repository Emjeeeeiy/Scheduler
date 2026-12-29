/* POST /api/enrich-event
 *
 * The event twin of enrich-task.js, backing EventEditor's AI suggestions:
 * given just a title (plus the account's tags, the chosen day's real free
 * time, and a slice of recent event history), suggest a start time, a length,
 * a tag and notes together in one call — offered in a review panel, never
 * applied silently (see TaskEditor.jsx for the pattern this mirrors).
 *
 * Two differences from its twin, both from what an event is:
 *   - there is no checklist (events are not work to break down) and no
 *     priority; the length comes back as `durationMin` and the client turns
 *     it into an end time, the form's own field;
 *   - the history is the account's own EVENTS, titles/tags/lengths only —
 *     an event is filed the way this person has filed similar ones, and an
 *     event's notes never leave the device for it.
 */

import { verifyRequest } from './_lib/auth.js'
import { generateJson } from './_lib/gemini.js'
import { ApiError, readJsonBody, route } from './_lib/pushRoute.js'
import { enforceAiLimits } from './_lib/rateLimit.js'
import { CAPS, ISO_DATE, readHistory, readSlots, readTags, readText } from './_lib/aiInput.js'

const MODEL = process.env.GEMINI_MODEL_FAST ?? 'gemini-3.5-flash-lite'

// The form fields the client may say it already filled in.
const FILLABLE = ['tagId', 'durationMin', 'startMin', 'notes']

const MAX_NOTES_LEN = 500

const SYSTEM_INSTRUCTION = `You help fill in the rest of an event someone is creating, from just its title, their own recent events, and the free time of the day they picked.
Some fields already have a value the person chose themselves — the request tells you which. Still return your best answer for those too (it will be ignored), but never let "it's already set" make you guess wildly for the fields that are NOT already set — give an honest best guess, or null when you truly have none.
tagId: the id of the single best-fitting tag from the ones offered, or null if none confidently fits or none exist. Never invent a tag id.
durationMin: how long this specific event will likely run, in minutes, based on similar events in the history if any exist, or a reasonable guess otherwise (most appointments run an hour). Null only if you truly cannot guess.
startMin: minutes after local midnight for a good start time on the day picked, chosen from the free windows given, considering when similar events happened before. Null if nothing in the free windows fits well, or there are no free windows.
notes: one short, genuinely useful sentence of context or a tip specific to this event, or null if there is nothing worth adding — never generic filler.`

const SCHEMA = {
  type: 'object',
  properties: {
    tagId: { type: ['string', 'null'] },
    durationMin: { type: ['integer', 'null'] },
    startMin: { type: ['integer', 'null'] },
    notes: { type: ['string', 'null'] },
  },
  required: ['tagId', 'durationMin', 'startMin', 'notes'],
}

/** Every field here came out of the model, so none of it is trusted until
    re-checked against the same real data the request itself supplied — see
    enrich-task.js's sanitize for the identical stance, start time included:
    only a start that fits entirely inside one of the day's real free windows
    the request supplied is handed back. */
function sanitize(result, { tags, slots }) {
  const known = new Set(tags.map((tag) => tag.id))
  const tagId = known.has(result?.tagId) ? result.tagId : null

  const durationMin =
    Number.isInteger(result?.durationMin) && result.durationMin >= 5 && result.durationMin <= 24 * 60
      ? result.durationMin
      : null

  let startMin = null
  if (Number.isInteger(result?.startMin) && durationMin) {
    const start = result.startMin
    const end = start + durationMin
    if (slots.some((slot) => start >= slot.startMin && end <= slot.endMin)) startMin = start
  }

  const notes =
    typeof result?.notes === 'string' && result.notes.trim() ? result.notes.trim().slice(0, MAX_NOTES_LEN) : null

  return { tagId, durationMin, startMin, notes }
}

export default route('enrich-event', ['POST'], async (req, res) => {
  const uid = await verifyRequest(req)
  const body = readJsonBody(req)

  const title = readText(body.title, CAPS.title)
  if (!title) throw new ApiError(400, 'title is required.')
  if (typeof body.today !== 'string' || !ISO_DATE.test(body.today)) {
    throw new ApiError(400, 'today must be a YYYY-MM-DD date key.')
  }

  const safeTags = readTags(body.tags)
  const safeSlots = readSlots(body.slots)
  const safeHistory = readHistory(body.history)
  // Purely descriptive text for the prompt, as in enrich-task.js: only the
  // known field names are echoed, and the client re-checks emptiness itself
  // before applying anything.
  const filled = body.filled && typeof body.filled === 'object' ? body.filled : {}
  const filledKeys = FILLABLE.filter((key) => filled[key] === true)

  await enforceAiLimits('enrichEvent', uid)

  const prompt = [
    `today: ${body.today}`,
    `event title: ${JSON.stringify(title)}`,
    `already set, do not re-suggest: ${filledKeys.length ? filledKeys.join(', ') : '(nothing yet)'}`,
    '',
    'available tags:',
    ...(safeTags.length
      ? safeTags.map((t) => `- id ${JSON.stringify(t.id)}: ${JSON.stringify(t.name)}`)
      : ['(none created yet)']),
    '',
    "the picked day's free time windows (minutes since local midnight):",
    ...(safeSlots.length ? safeSlots.map((s) => `- ${s.startMin}-${s.endMin}`) : ['(no free time that day)']),
    '',
    "recent events, most recent first (this person's own patterns):",
    ...(safeHistory.length
      ? safeHistory.map((h) => {
          const bits = [JSON.stringify(h.title)]
          if (h.tagId) bits.push(`tag ${JSON.stringify(h.tagId)}`)
          if (Number.isFinite(h.durationMin)) bits.push(`${h.durationMin} min`)
          if (Number.isFinite(h.startMin)) bits.push(`started at minute ${h.startMin}`)
          return `- ${bits.join(', ')}`
        })
      : ['(no event history yet)']),
  ].join('\n')

  const result = await generateJson({
    model: MODEL,
    systemInstruction: SYSTEM_INSTRUCTION,
    prompt,
    schema: SCHEMA,
    // The enrich-task pairing: a debounced while-you-type suggestion on the
    // fast model, with the route's timeout a little under the client's.
    timeoutMs: 10000,
  })

  return res.status(200).json(sanitize(result, { tags: safeTags, slots: safeSlots }))
})
