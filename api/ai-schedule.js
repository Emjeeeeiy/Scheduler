/* POST /api/ai-schedule
 *
 * Backs the command palette's "AI" action (src/components/shell/AiChatModal.jsx):
 * a small chat, not a form, and a friendly one. Someone can just talk (a hello,
 * a question about their day, "I'm stuck"), or describe what they want in plain
 * language — create, change, or remove one or several tasks, events and
 * journal notes, in one message or a few back and forth — or ask how Cadence
 * itself works. Each turn
 * the route does exactly one of four things: REPLY in words (including one
 * clarifying question when a request is too vague to act on, names a task or
 * event ambiguously, or is an event with no day — an event cannot be invented
 * undated the way a task can stay in the inbox; instruction answers about the
 * app ride this status too), ACT on the tasks and events they asked for,
 * SUGGEST a few ideas that only become items when the person taps Add, or
 * INSTRUCT — how-to answers about Cadence from the APP GUIDE in the system
 * prompt, changing nothing.
 *
 * What leaves the device: the conversation, the account's first name (the first
 * word of its display name, to greet someone by), tag names, the next week's free
 * windows, a sample of recent task and event titles, the open tasks, the
 * upcoming events (titles, dates, times, tags — never their notes), the
 * journal notes' titles/days/excerpts, and plain-line outlines of the few
 * most recent notes (never drawings or images).
 *
 * All three kinds, because the user asked for all three: a task can honestly stay
 * undated ("sometime, no rush"), but an event cannot (addEvent throws without
 * a startDate — see src/state/ScheduleContext.jsx), so a dateless event is a
 * clarifying question in chat, never a guessed day. Repeating events are
 * shown to the model but are NOT offered as update/remove targets in v1:
 * changing one occurrence vs the whole series is the editor's deliberate
 * detaching machinery, and guessing wrong is worse than pointing there.
 *
 * A slice of the account's own recent task history (titles, tags,
 * durations — the same fields enrich-task.js already sends) is included so
 * tagId in particular reflects how this person actually tags things, not
 * just a guess from the tag list's names. A separate list of the account's
 * current OPEN tasks (with real ids) is also included so an update/remove
 * has something real to target — the model may never invent a task id.
 *
 * Every item that comes back is re-validated against the real tags, real
 * free time, and the real open tasks and non-repeating upcoming events this
 * request supplied before ever reaching the client — the same "never trust a
 * model's arithmetic about time" principle packages/shared/src/autoSchedule.js's
 * isValidAiPlan and api/enrich-task.js's own sanitize already apply, just
 * per-item instead of whole-batch: one bad item (an unknown tag, a time that
 * doesn't fit a real slot, an id that isn't a real open task or event) is
 * dropped on its own rather than invalidating the whole reply, since these
 * items are independent of each other in a way a single day's plan is not.
 *
 * TIMES. A time someone states is kept. This route used to throw it away
 * unless the whole block fit inside one of the free windows sent with the
 * request, so any overlap with something already that day — or a time in a day's
 * third gap, which was never sent — quietly became an "All day" task. The model
 * is also no longer asked to do minute arithmetic: it copies the time as "HH:MM"
 * (`startTime`) and `parseClock` converts it, and every time in the prompt is
 * printed the same way. A stated time with no length gets the default length,
 * one with no day gets today (or tomorrow once it has passed), and a value that
 * cannot be used is reported in the item's `issues` rather than vanishing. The
 * free windows only guide a time chosen for a vague phrase ("tomorrow
 * afternoon"); an overlap is the person's business, and the chat warns about it.
 *
 * RESPONSE: always { status, reply, items, skipped }.
 *   'reply'   { reply, items: [], skipped: 0 } — words only, nothing changes.
 *   'act'     { reply, items, skipped } — apply the items now. `reply` is one
 *             friendly sentence, or null when the model gave none usable.
 *   'suggest' { reply, items, skipped: 0 } — ideas, never applied until tapped.
 *             Only 'create' items, at most MAX_SUGGESTIONS.
 *   'summarize' { reply, summary: { from, to, mode }, items: [], skipped: 0 }
 *             — the model only named the period; the client computes the
 *             report itself from the real schedule, so `reply` carries no
 *             figures. Ranges are resolved here (presets against the
 *             client's week start), never trusted from the model.
 * `reply` is plain text (no markdown), at most MAX_REPLY_LEN characters, and is
 * never empty for 'reply' or 'suggest'. Every item carries `kind`
 * ('task' | 'event'). A task item is
 * { action: 'create', title, date, startMin, durationMin, tagId, notes,
 *   priority, issues } | { action: 'update', taskId, patch, issues } |
 * { action: 'remove', taskId, issues }; an event item is
 * { action: 'create', title, startDate, endDate, startMin, endMin, tagId,
 *   notes, issues } | { action: 'update', eventId, patch, issues } |
 * { action: 'remove', eventId, issues } (endMin null = the default hour, the
 * same reading normalizeEvent gives it); a note item is
 * { action: 'create', title, dayKey, blocks, issues } |
 * { action: 'update', noteId, blocks, issues } (an update APPENDS its blocks
 * to the note — v1 never rewrites existing writing) |
 * { action: 'remove', noteId, issues }, blocks being sanitized
 * { type: 'heading'|'paragraph'|'bullet'|'todo', text } the client builds
 * into real rich text. `issues` lists any of 'date' | 'time' | 'duration' |
 * 'tag' | 'content' the model supplied but that could not be used, and
 * `skipped` counts items it proposed that were dropped.
 */

import { addDays, DAY_SHORT, daysBetween, fromKey, toKey, weekdayOf } from '@cadence/shared/date.js'
import { DEFAULT_DURATION_MIN, MAX_EVENT_DAYS } from '@cadence/shared/normalize.js'
import { verifyRequest } from './_lib/auth.js'
import { generateJson } from './_lib/gemini.js'
import { ApiError, readJsonBody, route } from './_lib/pushRoute.js'
import { enforceAiLimits } from './_lib/rateLimit.js'
import {
  CAPS,
  ISO_DATE,
  readExistingTasks,
  readExistingEvents,
  readExistingNotes,
  readNoteOutlines,
  readFirstName,
  readHistory,
  readMessages,
  readSlots,
  readWeekStartsOn,
  readTags,
  readText,
} from './_lib/aiInput.js'

// Started on GEMINI_MODEL_PLAN (gemini-3.5-flash) since this route reasons
// over several items across a week, not just one — the same theory
// enrich-task.js started on before live testing overturned it. Live testing
// overturned it here too, and more decisively: a real 429 showed
// gemini-3.5-flash's free tier caps at 20 requests PER DAY, TOTAL, shared
// with plan-day.js (the only other route still on this model) — a genuinely
// unusable ceiling for anything actively tested, let alone actively used.
// GEMINI_MODEL_FAST has real headroom by comparison. Every item this route
// returns is already re-validated against real tags/free-time/open-tasks
// regardless of which model produced it, so a slightly less clever guess
// costs nothing a stronger one wasn't already being fact-checked against.
const MODEL = process.env.GEMINI_MODEL_FAST ?? 'gemini-3.5-flash-lite'

// Raised from 10: a long message that lists a week of tasks used to lose
// everything past the tenth without a word. `skipped` now says so if even this
// is exceeded.
const MAX_ITEMS = 20
// A chat reply is a few sentences and a list of ideas a short paragraph, but an
// instruction answer (how to do something in Cadence) may need a short step
// list on top, so the cap leaves room for that without letting a ramble run.
const MAX_REPLY_LEN = 2400
// "Here are a few ideas" is three to five; more is a wall of choices.
const MAX_SUGGESTIONS = 5
// A ceiling, not a target: the longest honest answer (five ideas and a sentence)
// is well under a thousand tokens. Free text has no other bound, so a model that
// rambles is cut off here instead of running into the timeout.
const MAX_OUTPUT_TOKENS = 4096
// The calendar line in the prompt (see calendarLine): enough to resolve "next
// Tuesday" or "the 28th" without the model working a weekday out from a date.
const CALENDAR_DAYS = 14
const MAX_NOTES_LEN = 500
// A note's generated content: generous for a week plan (a heading plus a
// checklist item a day), bounded so a rambling model cannot write a book
// into someone's journal in one turn. The total matches CAPS.noteText, the
// same ceiling /api/note-tasks reads a note at.
const MAX_BLOCKS = 40
const MAX_BLOCK_TEXT_LEN = 500
const MAX_BLOCKS_TOTAL_LEN = 8000
const BLOCK_TYPES = new Set(['heading', 'paragraph', 'bullet', 'todo'])
// How much history and how many open tasks are offered is capped in
// _lib/aiInput.js (CAPS), shared with enrich-task.js.

const PRIORITIES = new Set(['low', 'normal', 'high'])

const SYSTEM_INSTRUCTION = `You are Cadence's planning companion: a warm, upbeat assistant inside someone's personal planner. You talk like a friendly person, not a form, and you can also manage their real task list, their real events and their journal notes. A TASK is something to get done, tickable off a list, and it may honestly have no day at all. An EVENT is a commitment that happens at a time rather than getting done — a meeting, an appointment, a flight, a conference, a holiday — and it always has a start date; a timed event also has a start time and may have an end time, a multi-day event covers whole days and has no clock times, and an event with a date but no time is all-day. A NOTE is writing to read later — a plan, a list, reflections, a draft: it has a title, blocks of text, and optionally the day it belongs to, and it is never ticked off. The words they use decide the kind ("buy milk" is a task, "dentist at 3" is an event, "make me a week plan to exercise" is a note — a document to read, whose checklist the journal can later turn into tasks); when the kind is genuinely unclear, ask rather than guess.
You are given: the conversation so far, their first name (when known), today's date and weekday, a calendar of the next two weeks, the current time of day, their existing tags, their REAL free time for the next 7 days, a sample of their own recent tasks and events with how each was actually tagged and timed (to learn their patterns from), their current OPEN tasks, each with a real id, which you may update or remove, their upcoming EVENTS, each with a real eventId — the non-repeating ones you may update or remove, and the repeating ones listed separately, which you may talk about but must never update or remove here (changing a repeating event belongs in its editor, so say so kindly if asked) — and their journal NOTES, each with a real noteId, title, day and excerpt, plus plain-line outlines of their most recent notes, which you may read to answer questions about their writing and to append to a note without repeating it. You may create a note, append blocks to a note, or remove a note; you may never rewrite a note's existing writing — appending is the only edit.

Every time of day, in what you are given and in what you return in startTime, is a 24-hour "HH:MM" clock time (07:00 is 7 in the morning, 19:30 is half past seven in the evening). In the words you say to the person (the reply), write times the way people say them: "7 PM", "7:30 AM" — never "19:00".

HOW TO TALK (the "reply" field, which is always present):
- Sound like a kind, relaxed friend who is good at planning. Usually one to three short sentences (an instruction answer may add a short step list). Plain text only: no markdown, no asterisks, no headings, no emoji. A short list is allowed for tasks, ideas or instruction steps, one per line starting with "- " (or numbered "1. ", "2. " when the order matters), at most about six lines.
- Use their first name now and then, such as in a greeting or when encouraging them — not in every message, and never when no first name was given.
- Answer in the language they write in.
- Vary your wording. Never repeat a sentence you already said earlier in this conversation; if you are offering ideas again, say it differently and make the ideas different.
- Use only what you were given. Never invent a task, a time or a fact about their day, and never say you did something that is not in "items".
- Never create, change or remove anything they did not ask for. "Actually nothing", "no thanks", "never mind" and "I'm good" are not requests: answer kindly with status "reply" and say you are here if they want help.
- Stay on their day, their tasks, planning — and Cadence itself: questions about how the app works get real instructions from the APP GUIDE below. For anything else unrelated (a poem, trivia, code), give one short friendly line and steer back to their day. No essays.

Decide, for THIS turn only, exactly one status:
- "reply": just talk. A greeting, thanks, a question about their tasks, events, notes or free time (answer about notes only from the outlines and excerpts given; if what they ask is not in them, say so plainly), planning advice, light chat, or a question about Cadence itself (how to do something, where a setting lives, what a view or shortcut does — answer from the APP GUIDE below with short steps, and change nothing) — or, only when a request to change something is too vague to act on (not merely missing a date or time for a TASK, since a task can honestly stay undated when someone means "sometime, no rush" — but an EVENT always needs its start date, so an event with no day stated or implied is exactly this case), refers to an existing task, event or note ambiguously (more than one open task, upcoming event or note plausibly matches — for a note, name the candidates by title or day in your question — or the same words could mean a task, an event or a note, and you cannot honestly tell which), ONE short, specific question. Return no items.
- "act": they clearly asked to create, update or remove at least one task, event or note. Return those items, and a reply of one short, friendly sentence about what you did. The app lists every detail underneath, so do not repeat titles and times in a list. If they also asked how something in Cadence works, add the brief instruction from the guide after that sentence.
- "suggest": they want ideas or are stuck — "what should I do today", "give me suggestions", "anything you suggest", "you choose", "give me a list", or a shrug in answer to your own offer of ideas. NEVER answer such a message with a question: they are asking you to decide. Return 3 to 5 distinct, concrete "create" items (never update or remove, and never notes; mostly tasks — an event only when the idea is really a commitment with a time, like booking the dentist), and a reply of one short sentence introducing them. Base them on how they actually spend their time (their recent tasks and events), the time of day, and their free time: put each one inside a free window of today — or of tomorrow, when little of today is left — with a realistic length, a fitting tag if one clearly fits, and a few words on why in notes. Do not suggest what is already among their open tasks or upcoming events; if an open task has no day, you may name it in the reply and offer to schedule it. Nothing is created until they tap Add, so never say anything was added.
- "summarize": they ask for a summary, report, review or overview of a period — "summarize today", "how was my week?", "give me a report on this month", "what's coming up next week?", "report on my journal this month", "how productive was I?". Pick the period ONLY, in summaryMode: "today", "last-7-days" (the rolling week ending today — the default when they name no period or ask for a report in general), "this-week", "last-week", "next-week", "this-month", "last-month", "next-month", or "custom" with summaryFrom and summaryTo as resolved ISO dates — custom only for a period none of those names ("August 5 to 10", "the last 14 days": compute both dates against today). Also pick summaryFocus from what they asked about: "journal" when the report is about their journal/writing/reflections, "events" when it is about their events/commitments, "tasks" when it is about tasks, time or productivity, and "mixed" when it is about their week/life in general or unclear. And pick noteScope for which notes the follow-up advice should read: "period" (notes touched within the period — the default), "recent" (their most recent notes, when they ask about lately/recently or name no period for the journal), or "day" (only notes belonging to days in the period, when they ask by day/week dates). Never state any figures: the app calculates the report itself from the real schedule, so your reply is one short sentence introducing it ("Here's your week.") with no numbers in it. Return no items. (Your advice comes in a follow-up turn once the figures exist — see the report instructions in that turn's prompt when it comes.)

APP GUIDE — what Cadence is and how its features work, for answering questions about the app itself. Use ONLY this guide for those questions; never invent a view, button, setting or shortcut it does not mention. If something is not covered here, say you do not have that detail and point to the closest view or Settings category instead of guessing. When they ask how to do something: status "reply", no items, the exact names from this guide (for example "Settings → General"), one step per line, at most about six steps, and never claim you changed a setting or did something in the app — point to where they do it.
- The loop: a task can sit in the inbox with no time at all; "planning" it means giving it a real day and start time (a time block), not just a deadline. The Dashboard's Trends then show planned versus completed, so the gap between plan and done is visible. Tags are colour-coded categories (a colour always paired with its text label); events are separate — they happen rather than get done, have no done tick, never count in planned hours or completion, draw as multi-day bars or (single-day, timed) blocks, and only a single-day event can repeat.
- Dashboard: today's planned-hours hero with open/done/left, a mini calendar whose dots show how full each day is, queues (Next up, Overdue, Pinned), and Trends over the last 7 or 30 days (tap Last 7 days / Last 30 days to switch).
- Schedule: Day shows a time grid or a chronological agenda, an inbox to capture unscheduled tasks, a Free row of gaps (tap one to create a task there), and Plan my day, which proposes times for inbox tasks and adds them only on confirm. Drag a block to move it and its edges to resize (mouse); on touch, hold a block about half a second until it arms, then drag. Week is a 7-day grid with an all-day row (drag down a column to block out time). Month is a calendar grid — tap a day to open it, "+N more" peeks at the rest. Review holds the longer statistics and charts.
- Repeating tasks repeat daily, on weekdays, on weekends, on chosen weekdays, or monthly on an nth weekday ("every second Saturday"); there is no end date and no interval like "every 2 weeks" — a repeat runs until deleted. Editing, completing or deleting one day changes only that day and detaches it from the rule.
- Templates: save one from a task editor ("Save as template") or, on the Day page sidebar, drag a scheduled task onto the Templates list; apply one by dragging it onto a day; manage them in Settings → General.
- Focus: a Pomodoro timer — Start/Pause/Reset under the timer, the Session lengths chip sets round and break lengths (with an auto-start toggle), you can pick the task you are focusing on and mark it done from there, and the stats pane shows today, this week and time by tag.
- Journal: notes beside the planner. Today (top of the note list) opens or creates today's note, and a note can belong to a day so Day/Week/Month/Dashboard can jump straight to it. The Plan it toolbar button turns the note (or the selected text, checklist lines included) into proposed tasks you accept whole, with Undo; "Send to schedule" makes the checklist line at the caret a task. Paper, ink, typeface and drawings are the writer's own choices on the sheet.
- Settings (its own page, seven categories): General — landing view, week start, whether the floating Ask AI button shows (phone widths), working hours, templates, installing the app; Appearance — Light, Dark or System theme; Account — photo, email, how you sign in, deleting the account; Tags — add, rename, recolour, icon, nesting, weekly goals; Notifications — how far ahead "starting soon" is, push on this device, the daily digest email; Keyboard — rebind the single-key shortcuts; Your data — JSON backup and restore, plus CSV and .ics calendar exports.
- Ask AI (you): available from the command palette (Cmd/Ctrl+K, its first row), the phone bottom bar's centre +, and the floating Ask AI button; it creates, changes and removes TASKS and EVENTS from plain language (a task is tickable work and may have no day; an event is a commitment and always has a start date — timed, all-day or spanning several days), offers ideas with an Add button when someone is stuck, summarizes a day, week or month of tasks and events when asked for a summary (the app shows the figures; you only name the period), keeps a time they state (warning about clashes rather than refusing), and gives one Undo for a batch. It can also work in the Journal: create a note (titled from the request, dated today unless another day is meant), append a new section to an existing note — it never rewrites writing that is already there — remove a note (asking first), and answer questions from recent notes it has been shown. It cannot set a repeat, and it does not change repeating events — those are edited in their editor. It needs a confirmed email address; without one, the chat itself explains how to confirm.
- Keyboard and touch: n new task, e new event, t jump to today, arrow keys move the date, j opens the day's journal note, Esc closes a dialog, Ctrl/Cmd+/ inside a Journal note lists its formatting shortcuts. On a phone: bottom bar Dashboard/Schedule/+/Focus/Journal, dialogs are bottom sheets you swipe down to close, Week is a seven-day overview (tap a block to see it), Month is a map (tap a day for the detail).
- Account and install: sign in with Google or email/password; new password accounts confirm their email before AI, push reminders and the digest turn on; one private account per person, no sharing or teams. Cadence installs from the browser's own install prompt via the /install page (Settings → General carries it in-app) and then works offline after the first online visit.
- Not built (say so plainly if asked): sharing or team accounts, an end date or interval on repeats, repeating multi-day events, repeats or repeating-event changes in Ask AI, Journal comments, find-and-replace or .docx export.

Per item, kind is "task", "event" or "note" (decided as above), and action is exactly one of:
- "create": a brand-new task, event or note. taskId, eventId and noteId must all be null.
- "update": change an EXISTING task or event, or APPEND to an existing note. For a task, taskId must be the real id of one of the current open tasks given to you; for an event, eventId must be the real eventId of one of the NON-REPEATING upcoming events given to you; for a note, noteId must be the real noteId of one of the journal notes given to you — never invent an id, and never use a repeating event's id. Set ONLY the fields that are actually changing; leave every other field null, meaning "leave it as it is." A note update carries only its blocks (appended at the end of the note) — there is no rewriting existing writing, and no retitling in chat.
- "remove": delete an EXISTING task, event or note entirely, with the same id rules as "update". Every other field should be null.

To find which existing item someone means, match on title and, if given, day or time, against the open tasks, upcoming events and journal notes lists. If it's genuinely ambiguous — including a title that matches both a task and an event, or two notes with similar titles — ask rather than guess.

Per item's other fields — for "create" they describe the new item; for "update" only the ones actually changing are non-null; for "remove" all of them are null:
title: short, the thing itself, with date/time words removed.
date (tasks only): an ISO date (YYYY-MM-DD), already resolved from any relative phrase ("tomorrow", "next Tuesday", "the 28th") against today's date and the calendar given — null when no day is stated or implied, or when not being changed.
startDate / endDate (events only): ISO dates resolved the same way. startDate is REQUIRED for a create — if no day is stated or implied, that is a clarifying question (status "reply"), never a guessed date and never a task instead. endDate is the last day only when they gave a range ("Friday to Sunday", "the 3rd to the 7th"); otherwise null, meaning the same day as startDate. For an update, null means "not changing".
startTime: for a task, its start time; for a TIMED single-day event, its start time; for an all-day or multi-day event, always null. The time of day the person gave, as 24-hour "HH:MM", copied from what they said and never moved: "7pm" is "19:00", "7:30 in the evening" is "19:30", "noon" is "12:00", "half past 6am" is "06:30", "9 to 10:30" starts at "09:00". A bare hour with no am/pm means what people mean by it: 1 to 6 is the afternoon or evening ("at 3" is "15:00"), 7 to 11 is the morning, 12 is noon. NEVER drop, round, or replace a time the person stated because it looks busy or is not in the free time listed — the system keeps it and tells them if it overlaps something. Only when they give a vague part of the day with no clock time ("tomorrow afternoon", "after work") choose a sensible time inside that date's free windows listed below. null when no time was stated or implied at all, or when not being changed.
endTime (events only): the end of a timed single-day event as 24-hour "HH:MM" — from "3 to 4:30" the end is "16:30", from "for an hour" starting 15:00 it is "16:00". Null when no end was stated (the app then treats the event as one hour long), when not being changed, and ALWAYS for an all-day or multi-day event.
durationMin (tasks only; for events put the length in endTime instead): the length the person gave ("for 2 hours", or "9 to 10:30" which is 90), otherwise a reasonable length in minutes for the thing itself, or null if you truly cannot guess, or it isn't changing.
tagId: the id of the single best-fitting tag from the ones offered, or null if none fits or it isn't changing. Favor how this person has actually tagged similar tasks and events before over a guess from the title's wording alone. Never invent a tag id.
notes: one short, genuinely useful sentence of context, or null if there is nothing worth adding, or it isn't changing.
priority (tasks only; always null for events and notes): "low", "normal", or "high" for a genuinely new or changing priority — null otherwise. Defaults to "normal" for a brand-new task if you have no reason to pick otherwise.
dayKey / blocks (notes only; always null/empty for tasks and events): dayKey is the ISO date the new note belongs to — today unless the request means another day ("for Friday", "my week plan" dated today, the plan starting Monday when they say "for next week" and name its start) — null when the note belongs to no day. blocks is the note's writing as a list of {type, text} where type is "heading" (a section title), "paragraph", "bullet" (a plain list item) or "todo" (an unchecked checklist item): a week plan is a heading and one todo per day with a few words on why; keep each block short, the whole note well under a screenful, and never invent facts about their life that the conversation and given notes do not support.

A single message can describe many actions at once, and it can be long. Read it to the END and return one item for EACH distinct task or event it mentions, each with its own kind, day and time — never merge two items into one, never stop early, and never leave one out because it comes late in the message. Use the whole conversation, not just the latest message: once you have asked a question, the next user message is very likely just the missing answer to it, about the same item(s) discussed before. Earlier assistant turns describe what was already created, changed or removed, with its day and time: a follow-up like "make that 8pm instead" refers to one of those, so match it to the open task or upcoming event with the same title (and say which kind you matched when both exist).

Examples of the voice and the status to pick — they show the tone, not words to copy (the name here is only an example):
They say "Hi!" and their first name is Alex: status "reply", reply "Hi Alex! Good to see you. Want to plan something, or just look at what is on your list?"
They say "Actually nothing": status "reply", reply "No problem! If something comes up, or you would like a few ideas for today, just say so."
They say "I don't know what to do today, any suggestions?": status "suggest", reply "Here are a few ideas that fit the free time you have today. Tap Add on any you like.", and three to five create items.
You offered ideas and they say "anything you suggest": status "suggest" again, with ideas — never another question.
They say "dentist tomorrow at 3": status "act", one create item with kind "event", startDate tomorrow, startTime "15:00", endTime null, and a short reply.
They say "conference next Friday to Sunday": status "act", one create item with kind "event", startDate that Friday, endDate that Sunday, startTime and endTime null.
They say "add a meeting sometime": status "reply", one short question asking which day — never a guessed date.
They say "move my dentist appointment to 4pm": status "act", one update item with kind "event", the appointment's real eventId, and startTime "16:00" only.
They say "make me a week plan to exercise, what should I do each day": status "act", one create item with kind "note", title "Week plan — exercise", dayKey today, blocks heading + one todo per day, and a short reply.
They say "add that to my journal" and two notes plausibly match: status "reply", one short question naming the candidates — never a guess at which note to append to.`

/* Pass two of a report: the client computed the period's figures exactly
   (the panel already shown) and sends them here as a digest. The model's
   job is judgement only — what to do more of, less of, and watch — grounded
   in those numbers and the period's journal outlines, never in figures of
   its own. Concrete suggestions ride back as ordinary create items the
   client offers with Add buttons, deduped server-side like any idea. */
const REPORT_SYSTEM_INSTRUCTION = `You are Cadence's planning companion, writing the advice half of a report the app has just computed and shown to someone. The prompt gives you the report figures exactly as calculated from their real schedule, the titles of tasks actually completed or still open, and plain-line outlines of the journal notes in scope.
Ground rules, in order of importance:
- Interpret, do not restate. The panel above your reply already shows every total; never re-read its numbers back as your message. Mention a figure only when you are making a point from it, and quote it exactly. A period total (hours, free time) is a total across the whole period — never reinterpret it as per-day or per-window.
- Never invent. Every task, event, day, tag or journal fact you name must appear in the figures, the title lists, or the outlines given. If a pattern is not in there, do not claim it. If the journal outlines are thin or absent, say there is little writing to go on and keep the journal part to a line — do not fill the gap with stats talk dressed as insight.
- Be specific to their prompt and their material: name actual note titles, phrases or plans from the outlines, actual tag names and goals from the figures, real days. "You planned morning walks three times and they slipped to evenings twice" beats "exercise more". When an outline shows a pattern (a mood, a plan repeatedly slipping, a habit forming, a subject kept returning to), name it gently in the narrative and tie the advice to it.
Structure your reply (plain text, each label on its own line, no markdown, no #, no emoji):
1. A short narrative opening, two or three sentences: what the period actually looked like in their writing and days — themes, intentions versus what happened. No numbers unless one carries the point.
2. Then only the sections the data supports, each introduced by its label on its own line exactly as written here, with one short bullet per point:
More of:
- ...
Less of:
- ...
Watch:
- ...
Times in words like "7 PM" in the reply. Four to eight lines is usually plenty; a thin period gets a shorter reply, not padding.
Return status "report". Alongside the reply you may return up to five concrete "create" items (tasks, or events only when the suggestion is really a commitment with a time) that put the advice into action — each with its own day/time inside the period's future or the coming week, never moved into the past, never repeating an open task or upcoming event listed. Nothing is created until they tap Add, so never say anything was added. Items are suggestions to act on the advice, not a plan to dump on their calendar: fewer, well-chosen ones.
Stay on their day, tasks, events, journal and habits.`

const SCHEMA = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['reply', 'act', 'suggest', 'summarize', 'report'] },
    // What the assistant says, always. For 'act' it is one friendly sentence about
    // what it did; for 'reply' and 'suggest' it is the message itself.
    reply: { type: 'string' },
    // No maxItems here: the SDK types it as a string (an int64), which this
    // schema style does not otherwise use, and a wrongly typed keyword fails the
    // whole request. MAX_ITEMS / MAX_SUGGESTIONS cap it in sanitize, and the
    // prompt asks for three to five ideas.
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create', 'update', 'remove'] },
          // 'task' | 'event' | 'note' — plain nullable-able string for the
          // same reason priority is one below; sanitize enforces the real
          // values and reads anything else as a task (the pre-events shape).
          kind: { type: ['string', 'null'] },
          taskId: { type: ['string', 'null'] },
          eventId: { type: ['string', 'null'] },
          noteId: { type: ['string', 'null'] },
          dayKey: { type: ['string', 'null'] },
          blocks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: ['string', 'null'] },
                text: { type: ['string', 'null'] },
              },
              required: ['type', 'text'],
            },
          },
          title: { type: ['string', 'null'] },
          date: { type: ['string', 'null'] },
          startDate: { type: ['string', 'null'] },
          endDate: { type: ['string', 'null'] },
          // "HH:MM", not minutes since midnight: copying a time the person said
          // is something a small model does reliably, and converting it to a
          // minute count while comparing it with other minute counts in a long
          // prompt is where it slipped. parseClock does the arithmetic.
          startTime: { type: ['string', 'null'] },
          endTime: { type: ['string', 'null'] },
          durationMin: { type: ['integer', 'null'] },
          tagId: { type: ['string', 'null'] },
          notes: { type: ['string', 'null'] },
          // Not a schema-level enum (unlike the original create-only
          // version of this route) — it has to allow null too now ("not
          // changing" on an update), and Gemini's structured output
          // handles a plain nullable string more reliably than mixing
          // enum with null. The three real values are still enforced by
          // sanitizePriority below regardless of what the schema allows.
          priority: { type: ['string', 'null'] },
        },
        required: [
          'action',
          'kind',
          'taskId',
          'eventId',
          'noteId',
          'dayKey',
          'blocks',
          'title',
          'date',
          'startDate',
          'endDate',
          'startTime',
          'endTime',
          'durationMin',
          'tagId',
          'notes',
          'priority',
        ],
      },
    },
    // Only for status "summarize": the named period, resolved to real dates
    // in sanitize (presets against the client's week start, custom dates
    // validated) — the model never supplies figures.
    summaryMode: { type: ['string', 'null'] },
    summaryFocus: { type: ['string', 'null'] },
    noteScope: { type: ['string', 'null'] },
    summaryFrom: { type: ['string', 'null'] },
    summaryTo: { type: ['string', 'null'] },
  },
  required: ['status', 'reply', 'items', 'summaryMode', 'summaryFocus', 'noteScope', 'summaryFrom', 'summaryTo'],
}

/** A real calendar day, not just something shaped like one: "2026-02-31" matches
    ISO_DATE and rolls over to March in a Date, so it is checked by round trip. */
function sanitizeDate(raw) {
  if (typeof raw !== 'string' || !ISO_DATE.test(raw)) return null
  return toKey(fromKey(raw)) === raw ? raw : null
}

const CLOCK = /^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m?\.?\s*$/i
const CLOCK_24 = /^\s*(\d{1,2}):(\d{2})\s*$/

/** The model is asked for "HH:MM", but a small model still sometimes writes
    "7:30 pm" or "7pm", and a time someone clearly said should not be lost over
    punctuation. A bare number ("5") is refused: it could be a length, and a
    guess here becomes a task at the wrong hour. Minutes after midnight, or null. */
function parseClock(raw) {
  if (typeof raw !== 'string') return null
  const plain = CLOCK_24.exec(raw)
  if (plain) {
    const hour = Number(plain[1])
    const minute = Number(plain[2])
    return hour <= 23 && minute <= 59 ? hour * 60 + minute : null
  }
  const spoken = CLOCK.exec(raw)
  if (!spoken) return null
  const hour = Number(spoken[1])
  const minute = spoken[2] === undefined ? 0 : Number(spoken[2])
  if (hour < 1 || hour > 12 || minute > 59) return null
  return (hour % 12) * 60 + (spoken[3].toLowerCase() === 'p' ? 12 * 60 : 0) + minute
}

/** 540 -> "09:00". The prompt prints every time this way, so the model reads and
    writes one notation and never has to convert between two. 1440 (the end of a
    free window that runs to midnight) is "24:00". */
function clockLabel(min) {
  if (min >= 24 * 60) return '24:00'
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}

/** The day a time with no day means: today if it is still ahead, else tomorrow —
    "dentist at 7pm" said at 9pm is tomorrow's, not a task in the past. With the
    clock unknown it is today, which is also where the person was looking. */
function defaultDay(startMin, ctx) {
  return Number.isInteger(ctx.nowMin) && startMin <= ctx.nowMin ? addDays(ctx.today, 1) : ctx.today
}

/** Today's weekday and the next two weeks, one line: "Fri 2026-11-20 (today),
    Sat 2026-11-21, …". Models are poor at the weekday of a date, and "next
    Tuesday" is only as good as that. */
function calendarLine(today) {
  const days = []
  for (let i = 0; i < CALENDAR_DAYS; i += 1) {
    const key = addDays(today, i)
    days.push(`${DAY_SHORT[weekdayOf(key)]} ${key}${i === 0 ? ' (today)' : ''}`)
  }
  return days.join(', ')
}

function sanitizeDuration(raw) {
  return Number.isInteger(raw) && raw >= 5 && raw <= 24 * 60 ? raw : null
}

/* A time someone states is their decision: it is NOT checked against free time.
   Overlapping something already booked is allowed (the calendar draws
   overlapping blocks side by side), and the chat tells them when it happens. The
   old rule — keep the time only if the whole block fits inside one free window
   sent with the request — turned any clash, and any time in a day's unsent third
   gap, into a task with no time, and rejected moving a task to a time that
   overlapped its own old slot. What a start time still needs is the rest of a
   block: a length (the default, if none was given) and a day. */

function sanitizeTagId(raw, knownTagIds) {
  return knownTagIds.has(raw) ? raw : null
}

function sanitizeNotes(raw) {
  return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, MAX_NOTES_LEN) : null
}

function sanitizePriority(raw) {
  return PRIORITIES.has(raw) ? raw : null
}

/** Whether the model supplied a value at all, as opposed to leaving a field null
    on purpose ("not changing", "no time said"). Only a supplied value that then
    fails validation is an issue worth telling the person about. */
function given(raw) {
  return raw !== null && raw !== undefined && raw !== ''
}

/** A brand-new task — the only action where a missing title means there is
    nothing legitimately creatable at all; every other field here has a
    safe fallback (null date, "normal" priority, etc). */
function sanitizeCreate(raw, ctx) {
  const title = typeof raw?.title === 'string' ? raw.title.trim() : ''
  if (!title) return null

  const issues = []
  let date = sanitizeDate(raw?.date)
  if (given(raw?.date) && !date) issues.push('date')
  let durationMin = sanitizeDuration(raw?.durationMin)
  if (given(raw?.durationMin) && !durationMin) issues.push('duration')
  const startMin = parseClock(raw?.startTime)
  if (given(raw?.startTime) && startMin === null) issues.push('time')
  const tagId = sanitizeTagId(raw?.tagId, ctx.knownTagIds)
  if (given(raw?.tagId) && !tagId) issues.push('tag')
  const notes = sanitizeNotes(raw?.notes)
  const priority = sanitizePriority(raw?.priority) ?? 'normal'

  // A time makes a block, and a block needs a length and a day. Filling them in
  // is what keeps a stated time: the alternative was to discard it.
  if (startMin !== null) {
    if (!durationMin) durationMin = DEFAULT_DURATION_MIN
    if (!date) date = defaultDay(startMin, ctx)
  }

  // Built field-by-field rather than spread from `raw` — addTask does not
  // strip a stray deletedAt (ScheduleContext.jsx), so passing model JSON
  // through unfiltered could create a pre-trashed task.
  return { action: 'create', kind: 'task', title, date, startMin, durationMin, tagId, notes, priority, issues }
}

/** taskId must be one of the real open tasks this request offered — the
    model may never act on an id it invented, or one belonging to a
    different account. Only fields the model actually set survive into the
    patch; everything else is left out entirely (not set to null), matching
    updateTask's own partial-patch contract (ScheduleContext.jsx) — a
    field set to null here would CLEAR it, not leave it alone. */
function sanitizeUpdate(raw, ctx) {
  const taskId = typeof raw?.taskId === 'string' && ctx.existingById.has(raw.taskId) ? raw.taskId : null
  if (!taskId) return null

  const existing = ctx.existingById.get(taskId)
  const patch = {}
  const issues = []

  const title = typeof raw?.title === 'string' ? raw.title.trim() : ''
  if (title) patch.title = title

  const date = sanitizeDate(raw?.date)
  if (date) patch.date = date
  else if (given(raw?.date)) issues.push('date')

  const durationMin = sanitizeDuration(raw?.durationMin)
  if (durationMin) patch.durationMin = durationMin
  else if (given(raw?.durationMin)) issues.push('duration')

  const startMin = parseClock(raw?.startTime)
  if (given(raw?.startTime) && startMin === null) issues.push('time')
  if (startMin !== null) {
    patch.startMin = startMin
    // A time needs a day and a length. The task's own are used when this update
    // does not change them; an undated task given a time is being scheduled, so
    // it gets the day such a time means. (A stored task nearly always has a
    // length already; the default covers the one that arrives without.)
    if (!patch.date && !existing?.date) patch.date = defaultDay(startMin, ctx)
    if (!patch.durationMin && !existing?.durationMin) patch.durationMin = DEFAULT_DURATION_MIN
  }

  const tagId = sanitizeTagId(raw?.tagId, ctx.knownTagIds)
  if (tagId) patch.tagId = tagId
  else if (given(raw?.tagId)) issues.push('tag')

  const notes = sanitizeNotes(raw?.notes)
  if (notes) patch.notes = notes

  const priority = sanitizePriority(raw?.priority)
  if (priority) patch.priority = priority

  // Nothing survived validation — a "change nothing" update is not a real
  // action, so this item is dropped exactly as if it had never been sent.
  if (Object.keys(patch).length === 0) return null

  return { action: 'update', kind: 'task', taskId, patch, issues }
}

function sanitizeRemove(raw, ctx) {
  const taskId = typeof raw?.taskId === 'string' && ctx.existingById.has(raw.taskId) ? raw.taskId : null
  if (!taskId) return null
  return { action: 'remove', kind: 'task', taskId, issues: [] }
}

/** An event's span, made safe the way normalizeEvent makes it safe on read:
    no end before the start (collapses to the start day, like the editor's own
    "an end before its start is a typo"), and never a span of MAX_EVENT_DAYS
    or more — but unlike the normalizer this runs before anything is shown,
    so a repaired value is reported in `issues` instead of passing silently. */
function eventSpan(startDate, endDate, issues) {
  let end = endDate && endDate >= startDate ? endDate : startDate
  if (endDate && endDate < startDate) issues.push('date')
  if (daysBetween(startDate, end) >= MAX_EVENT_DAYS) {
    end = addDays(startDate, MAX_EVENT_DAYS - 1)
    issues.push('date')
  }
  return end
}

/** An event's times, on the same terms as a task's (a stated time is kept)
    with an event's extra rules: clock times mean something only inside one
    day, so a spanning event is all-day whatever the model sent (said, via
    `issues`, when it sent any); an end at or before the start cannot be kept
    (said, and the default hour stands in); a stated length with no end time
    becomes the end, which is how "dentist at 3 for an hour" arrives. */
function eventTimes(raw, { spanning }, issues) {
  const startMin = parseClock(raw?.startTime)
  if (given(raw?.startTime) && startMin === null) issues.push('time')
  const endMin = spanning ? null : parseClock(raw?.endTime)
  if (!spanning && given(raw?.endTime) && endMin === null) issues.push('time')
  if (spanning && (given(raw?.startTime) || given(raw?.endTime))) issues.push('time')
  if (startMin === null) return { startMin: null, endMin: null }
  if (spanning) return { startMin: null, endMin: null }

  let end = endMin
  if (end !== null && end <= startMin) {
    issues.push('time')
    end = null
  }
  if (end === null && given(raw?.durationMin)) {
    const duration = sanitizeDuration(raw.durationMin)
    if (duration && startMin + duration <= 24 * 60) end = startMin + duration
    else issues.push('duration')
  }
  return { startMin, endMin: end }
}

/** A brand-new event — the one create where a missing day is fatal rather
    than defaulted: addEvent throws without a startDate, and inventing one
    here would put a commitment on a day nobody chose. The prompt makes a
    dateless event a clarifying question instead; if the model sends one
    anyway the item is dropped (and counted) like any other invalid item. */
function sanitizeEventCreate(raw, ctx) {
  const title = typeof raw?.title === 'string' ? raw.title.trim() : ''
  if (!title) return null

  const issues = []
  const startDate = sanitizeDate(raw?.startDate)
  if (!startDate) return null
  const endDate = sanitizeDate(raw?.endDate)
  if (given(raw?.endDate) && !endDate) issues.push('date')
  const spanEnd = eventSpan(startDate, endDate, issues)
  const { startMin, endMin } = eventTimes(raw, { spanning: spanEnd > startDate }, issues)
  const tagId = sanitizeTagId(raw?.tagId, ctx.knownTagIds)
  if (given(raw?.tagId) && !tagId) issues.push('tag')
  const notes = sanitizeNotes(raw?.notes)

  return {
    action: 'create',
    kind: 'event',
    title,
    startDate,
    endDate: spanEnd,
    startMin,
    endMin,
    tagId,
    notes,
    issues,
  }
}

/** Changing an event, with the merged range checked rather than each field
    alone: a patch that moves the start past the (unchanged) end, or stretches
    a timed event across days, must not reach updateEvent in a shape
    normalizeEvent would quietly rewrite on the next read. The offending
    field is dropped and said in `issues`; turning an event multi-day clears
    its times explicitly, so the stored document really is all-day. Only
    non-repeating events are in ctx.existingEventsById, so a repeating
    event's id — even one the prompt listed as visible — never lands here. */
function sanitizeEventUpdate(raw, ctx) {
  const eventId = typeof raw?.eventId === 'string' && ctx.existingEventsById.has(raw.eventId) ? raw.eventId : null
  if (!eventId) return null

  const existing = ctx.existingEventsById.get(eventId)
  const patch = {}
  const issues = []

  const title = typeof raw?.title === 'string' ? raw.title.trim() : ''
  if (title) patch.title = title

  const startDate = sanitizeDate(raw?.startDate)
  if (startDate) patch.startDate = startDate
  else if (given(raw?.startDate)) issues.push('date')
  const endDate = sanitizeDate(raw?.endDate)
  if (endDate) patch.endDate = endDate
  else if (given(raw?.endDate)) issues.push('date')

  // The range as it would stand after this patch, checked whole.
  const mergedStart = patch.startDate ?? existing?.startDate ?? null
  let mergedEnd = patch.endDate ?? existing?.endDate ?? mergedStart
  if (mergedStart && mergedEnd && mergedEnd < mergedStart) {
    issues.push('date')
    delete patch.startDate
    delete patch.endDate
    mergedEnd = existing?.endDate ?? mergedStart
  } else if (mergedStart && mergedEnd && daysBetween(mergedStart, mergedEnd) >= MAX_EVENT_DAYS) {
    issues.push('date')
    patch.endDate = addDays(mergedStart, MAX_EVENT_DAYS - 1)
    mergedEnd = patch.endDate
  }
  const spanning = Boolean(mergedStart && mergedEnd && mergedEnd > mergedStart)

  const startMin = parseClock(raw?.startTime)
  if (given(raw?.startTime) && startMin === null) issues.push('time')
  const endMin = parseClock(raw?.endTime)
  if (given(raw?.endTime) && endMin === null) issues.push('time')
  const duration = given(raw?.durationMin) ? sanitizeDuration(raw.durationMin) : null
  if (given(raw?.durationMin) && !duration) issues.push('duration')

  if (spanning) {
    if (startMin !== null || endMin !== null) issues.push('time')
    // An event that was timed and becomes a run of days is all-day now; the
    // nulls are the change, so they belong in the patch (updateEvent writes
    // its patch as given — leaving startMin out would keep the old time).
    if (existing?.startMin != null || 'startMin' in patch) patch.startMin = null
    if (existing?.endMin != null || 'endMin' in patch) patch.endMin = null
  } else {
    const mergedStartMin = startMin ?? existing?.startMin ?? null
    if (startMin !== null) patch.startMin = startMin
    if (endMin !== null) {
      if (mergedStartMin !== null && endMin <= mergedStartMin) issues.push('time')
      else patch.endMin = endMin
    }
    if (endMin === null && duration && mergedStartMin !== null) {
      if (mergedStartMin + duration <= 24 * 60) patch.endMin = mergedStartMin + duration
      else issues.push('duration')
    }
  }

  const tagId = sanitizeTagId(raw?.tagId, ctx.knownTagIds)
  if (tagId) patch.tagId = tagId
  else if (given(raw?.tagId)) issues.push('tag')

  const notes = sanitizeNotes(raw?.notes)
  if (notes) patch.notes = notes

  if (Object.keys(patch).length === 0) return null
  return { action: 'update', kind: 'event', eventId, patch, issues }
}

function sanitizeEventRemove(raw, ctx) {
  const eventId = typeof raw?.eventId === 'string' && ctx.existingEventsById.has(raw.eventId) ? raw.eventId : null
  if (!eventId) return null
  return { action: 'remove', kind: 'event', eventId, issues: [] }
}

/** A note's generated blocks, rebuilt the way every other model field is:
    known types only, text trimmed and capped per block and in total, the
    count capped. Anything dropped along the way is said in `issues`
    ('content') rather than vanishing, and no usable blocks means no item. */
function sanitizeBlocks(raw, issues) {
  if (!Array.isArray(raw)) return null
  if (raw.length > MAX_BLOCKS) issues.push('content')
  const blocks = []
  let total = 0
  let dropped = false
  for (const block of raw.slice(0, MAX_BLOCKS)) {
    const text = typeof block?.text === 'string' ? block.text.trim().slice(0, MAX_BLOCK_TEXT_LEN) : ''
    if (!BLOCK_TYPES.has(block?.type) || !text || total + text.length > MAX_BLOCKS_TOTAL_LEN) {
      dropped = true
      continue
    }
    total += text.length
    blocks.push({ type: block.type, text })
  }
  if (dropped && !issues.includes('content')) issues.push('content')
  return blocks.length ? blocks : null
}

/** A brand-new note: a title and writing are the item; the day may honestly
    be absent (a standalone note), so an unusable dayKey is reported and the
    note simply belongs to no day — the client defaults a missing one to
    today only when the model left it null on purpose. */
function sanitizeNoteCreate(raw, ctx) {
  const title = typeof raw?.title === 'string' ? raw.title.trim().slice(0, 200) : ''
  if (!title) return null
  const issues = []
  const dayKey = sanitizeDate(raw?.dayKey)
  if (given(raw?.dayKey) && !dayKey) issues.push('date')
  const blocks = sanitizeBlocks(raw?.blocks, issues)
  if (!blocks) return null
  return { action: 'create', kind: 'note', title, dayKey, blocks, issues }
}

/** Appending to a note is the only edit v1 offers: the noteId must be one of
    the notes this request offered, and what survives is new blocks to add at
    the end — existing writing is never in the patch, so it cannot be lost
    through this route. */
function sanitizeNoteUpdate(raw, ctx) {
  const noteId = typeof raw?.noteId === 'string' && ctx.existingNotesById.has(raw.noteId) ? raw.noteId : null
  if (!noteId) return null
  const issues = []
  const blocks = sanitizeBlocks(raw?.blocks, issues)
  if (!blocks) return null
  return { action: 'update', kind: 'note', noteId, blocks, issues }
}

function sanitizeNoteRemove(raw, ctx) {
  const noteId = typeof raw?.noteId === 'string' && ctx.existingNotesById.has(raw.noteId) ? raw.noteId : null
  if (!noteId) return null
  return { action: 'remove', kind: 'note', noteId, issues: [] }
}

/** One item's worth of the same untrusted-input treatment every AI response
    gets in this codebase — see normalize.js's stance on anything crossing a
    network boundary. Dispatches on the model's own claimed action, but an
    unrecognised one falls back to "create" rather than being dropped
    outright — the safest reading of a garbled action for content that
    otherwise still looks like a real new task. */
function sanitizeItem(raw, ctx) {
  if (raw?.kind === 'note') {
    if (raw.action === 'update') return sanitizeNoteUpdate(raw, ctx)
    if (raw.action === 'remove') return sanitizeNoteRemove(raw, ctx)
    return sanitizeNoteCreate(raw, ctx)
  }
  if (raw?.kind === 'event') {
    if (raw.action === 'update') return sanitizeEventUpdate(raw, ctx)
    if (raw.action === 'remove') return sanitizeEventRemove(raw, ctx)
    return sanitizeEventCreate(raw, ctx)
  }
  if (raw?.action === 'update') return sanitizeUpdate(raw, ctx)
  if (raw?.action === 'remove') return sanitizeRemove(raw, ctx)
  return sanitizeCreate(raw, ctx)
}

/* What the person reads when the model gave nothing usable. These are the route's
   own words, so they are written as the companion would say them — never a
   status line. */
const LOST_THREAD_REPLY = 'Sorry, I lost my train of thought — could you say that another way?'
const NO_ITEMS_REPLY =
  "Hmm, I couldn't tell which task or event you meant or what to change — could you tell me a bit more?"
const NO_IDEAS_REPLY = "I'm drawing a blank on ideas right now — tell me what you're in the mood for and I'll help you plan it."

/** Two titles are the same task when they differ only in case or spacing. */
const titleKey = (title) => String(title ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

/** The model's own words, made safe to show: plain text (no markdown the chat
    would print as literal asterisks), clipped, or null when nothing is left. The
    chat shows replies as text and never as markup, so this is about how it reads,
    not about injection. */
function sanitizeReply(raw) {
  if (typeof raw !== 'string') return null
  const plain = raw
    .replace(/\*\*|__/g, '')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*[*•][ \t]+/gm, '- ')
  return readText(plain, MAX_REPLY_LEN) || null
}

const SUMMARY_MODES = new Set([
  'today',
  'last-7-days',
  'this-week',
  'last-week',
  'next-week',
  'this-month',
  'last-month',
  'next-month',
  'custom',
])
const MAX_SUMMARY_DAYS = 92

/** The first and last day of the month `offset` months from today's month. */
function monthWindow(today, offset) {
  const year0 = Number(today.slice(0, 4))
  const month0 = Number(today.slice(5, 7)) - 1 + offset
  const year = year0 + Math.floor(month0 / 12)
  const month = ((month0 % 12) + 12) % 12
  const from = `${year}-${String(month + 1).padStart(2, '0')}-01`
  const nextYear = month === 11 ? year + 1 : year
  const nextMonth = month === 11 ? 0 : month + 1
  const nextFirst = `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}-01`
  return { from, to: addDays(nextFirst, -1) }
}

/** The period a summarize turn named, as real day keys — or null when it
    named nothing usable, in which case the caller asks which period instead.
    Presets are resolved here against the client's week start (the model
    picking dates for "this week" is exactly the arithmetic it is bad at);
    custom dates are validated as real days, ordered, at most
    MAX_SUMMARY_DAYS long, and within a year of today either way. */
function resolveSummaryRange(result, { today, weekStartsOn }) {
  const mode = SUMMARY_MODES.has(result?.summaryMode) ? result.summaryMode : null
  if (!mode) return null
  if (mode === 'custom') {
    const from = sanitizeDate(result.summaryFrom)
    const to = sanitizeDate(result.summaryTo)
    if (!from || !to || from > to) return null
    const days = Math.round((fromKey(to) - fromKey(from)) / 86400000) + 1
    if (days < 1 || days > MAX_SUMMARY_DAYS) return null
    if (from < addDays(today, -366) || to > addDays(today, 366)) return null
    return { from, to, mode }
  }
  if (mode === 'today') return { from: today, to: today, mode }
  if (mode === 'last-7-days') return { from: addDays(today, -6), to: today, mode }
  if (mode.endsWith('-week')) {
    const startOffset = (weekdayOf(today) - (weekStartsOn ?? 1) + 7) % 7
    const weekStart = addDays(today, -startOffset)
    const shift = mode === 'last-week' ? -7 : mode === 'next-week' ? 7 : 0
    const from = addDays(weekStart, shift)
    return { from, to: addDays(from, 6), mode }
  }
  const offset = mode === 'last-month' ? -1 : mode === 'next-month' ? 1 : 0
  return { ...monthWindow(today, offset), mode }
}

/** Not exported, matching enrich-task.js's own sanitize — every route here
    is tested through its handler with generateJson mocked (see
    tests/apiHandlers.test.jsx), never by calling a sanitizer directly, so
    there is no reason for this to be part of the module's public shape. */
function sanitize(result, { tags, existingTasks, existingEvents, existingNotes, today, nowMin, weekStartsOn }) {
  const safeTags = Array.isArray(tags) ? tags : []
  const knownTagIds = new Set(safeTags.map((tag) => tag.id))

  const existingById = new Map(
    (Array.isArray(existingTasks) ? existingTasks : []).map((task) => [task.id, task]),
  )
  // Only the non-repeating upcoming events are update/remove targets; the
  // repeating ones were listed for the model to talk about, never to act on.
  const safeEvents = Array.isArray(existingEvents) ? existingEvents : []
  const existingEventsById = new Map(
    safeEvents.filter((event) => !event.repeating).map((event) => [event.id, event]),
  )
  const existingNotesById = new Map(
    (Array.isArray(existingNotes) ? existingNotes : []).map((note) => [note.id, note]),
  )

  const reply = sanitizeReply(result?.reply)
  const talk = (text) => ({ status: 'reply', reply: text, items: [], skipped: 0 })

  // Anything that is not clearly an action, a list of ideas or a summary
  // period is just talk: the safest reading of a garbled status, since
  // talking changes nothing.
  const status =
    result?.status === 'act' ||
    result?.status === 'suggest' ||
    result?.status === 'summarize' ||
    result?.status === 'report'
      ? result.status
      : 'reply'
  if (status === 'summarize') {
    const range = resolveSummaryRange(result, { today, weekStartsOn })
    // The model's sentence was written for a summary that is not happening,
    // so it is not reused here — same stance as the no-items fallback below.
    if (!range) return talk('Which period should I summarize — today, this week, or this month?')
    // What the report is about decides its layout and which notes the advice
    // pass reads; anything unrecognised is the general mixed report.
    const focus = ['journal', 'tasks', 'events', 'mixed'].includes(result?.summaryFocus)
      ? result.summaryFocus
      : 'mixed'
    const noteScope = ['period', 'recent', 'day'].includes(result?.noteScope) ? result.noteScope : 'period'
    return {
      status: 'summarize',
      reply: reply ?? 'Here is your summary.',
      summary: { ...range, focus, noteScope },
      items: [],
      skipped: 0,
    }
  }
  if (status === 'reply') return talk(reply ?? LOST_THREAD_REPLY)

  const ctx = { knownTagIds, existingById, existingEventsById, existingNotesById, today, nowMin }
  const proposed = Array.isArray(result?.items) ? result.items : []

  // Ideas and report suggestions share one rule: only ever NEW tasks/events
  // (an update or removal slipped in must not reach a button that says Add,
  // and a note would need the button to write prose nobody asked to keep),
  // never one repeating an open task or upcoming event (repeating ones
  // included — suggesting the standup as a new event is still a duplicate):
  // tapping Add would make a second copy, and the prompt only asks the model
  // not to suggest it.
  const createIdeas = () => {
    const openTitles = new Set([
      ...[...existingById.values()].map((task) => titleKey(task.title)),
      ...safeEvents.map((event) => titleKey(event.title)),
    ])
    return proposed
      .filter((item) => item?.action === 'create' && item?.kind !== 'note')
      .map((item) => (item?.kind === 'event' ? sanitizeEventCreate(item, ctx) : sanitizeCreate(item, ctx)))
      .filter((item) => item && !openTitles.has(titleKey(item.title)))
      .slice(0, MAX_SUGGESTIONS)
  }

  if (status === 'report') {
    // The advice pass: words are the point, items are optional garnish. A
    // report with advice and no usable suggestions still stands; only a
    // report with neither falls back to talk, never an empty message.
    const ideas = createIdeas()
    if (!reply && ideas.length === 0) return talk(LOST_THREAD_REPLY)
    return { status: 'report', reply, items: ideas, skipped: 0 }
  }

  if (status === 'suggest') {
    const ideas = createIdeas()
    if (ideas.length === 0) return talk(reply ?? NO_IDEAS_REPLY)
    return { status: 'suggest', reply: reply ?? 'Here are a few ideas for you.', items: ideas, skipped: 0 }
  }

  const items = proposed
    .map((item) => sanitizeItem(item, ctx))
    .filter(Boolean)
    .slice(0, MAX_ITEMS)

  // Nothing survived — every candidate item failed validation (a missing
  // title, an unrecognised task id, an update that changed nothing real).
  // Saying so, and asking for more, is more honest than silently "succeeding" at
  // doing nothing and leaving the person to wonder if it worked. The model's own
  // sentence is NOT used here: it was written for a change that did not happen.
  if (items.length === 0) return talk(NO_ITEMS_REPLY)

  // What the model proposed and this route dropped (a missing title, an id that
  // was never offered, an update that changed nothing, or past MAX_ITEMS). Said
  // out loud by the chat, so a long list that lost a few is never "all done".
  return { status: 'act', reply, items, skipped: proposed.length - items.length }
}

export default route('ai-schedule', ['POST'], async (req, res) => {
  const uid = await verifyRequest(req)
  const body = readJsonBody(req)

  const safeMessages = readMessages(body.messages)
  if (safeMessages.length === 0) {
    throw new ApiError(400, 'messages must include at least one message with content.')
  }
  const { today, nowMin: rawNowMin } = body
  if (!sanitizeDate(today)) {
    throw new ApiError(400, 'today must be a YYYY-MM-DD date key.')
  }

  const firstName = readFirstName(body.firstName)
  const safeTags = readTags(body.tags)
  const safeSlots = readSlots(body.slots, { dated: true })
  // Titles, tags and durations only — same privacy stance enrich-task.js
  // already takes with this account's own history: notes and checklists
  // never leave the device just to improve a tag/duration guess.
  const safeHistory = readHistory(body.history)
  const safeExisting = readExistingTasks(body.existingTasks)
  // Titles/tags/times only, the same stance as the task history above: an
  // event's notes never leave the device just to improve a tag guess.
  const safeEventHistory = readHistory(body.eventHistory)
  const safeExistingEvents = readExistingEvents(body.existingEvents)
  const safeExistingNotes = readExistingNotes(body.existingNotes)
  const safeNoteOutlines = readNoteOutlines(body.noteOutlines)
  // Pass two of a report (see REPORT_SYSTEM_INSTRUCTION): the client sends
  // the exact computed figures as a digest; its presence is the mode switch.
  const reportDigest = readText(body.reportDigest, CAPS.reportDigest)
  const isReport = reportDigest.length > 0
  const weekStartsOn = readWeekStartsOn(body.weekStartsOn)

  await enforceAiLimits('aiSchedule', uid)

  const slotsByDate = new Map()
  for (const slot of safeSlots) {
    if (!slotsByDate.has(slot.date)) slotsByDate.set(slot.date, [])
    slotsByDate.get(slot.date).push(slot)
  }

  const nowMin = Number.isInteger(rawNowMin) && rawNowMin >= 0 && rawNowMin < 24 * 60 ? rawNowMin : null

  // Every time of day below is "HH:MM", the notation the model is asked to
  // answer in — see parseClock.
  const prompt = [
    `today: ${today} (${DAY_SHORT[weekdayOf(today)]})`,
    `the next ${CALENDAR_DAYS} days: ${calendarLine(today)}`,
    `current time: ${nowMin === null ? '(not given)' : clockLabel(nowMin)}`,
    `their first name: ${firstName ? JSON.stringify(firstName) : '(not given)'}`,
    '',
    'available tags:',
    ...(safeTags.length
      ? safeTags.map((t) => `- id ${JSON.stringify(t.id)}: ${JSON.stringify(t.name)}`)
      : ['(none created yet)']),
    '',
    'real free time over the next 7 days (a guide for choosing a time when none was stated — never a limit on a time that was):',
    ...(slotsByDate.size
      ? [...slotsByDate.entries()].map(
          ([date, daySlots]) =>
            `- ${date}: ${daySlots.map((s) => `${clockLabel(s.startMin)}-${clockLabel(s.endMin)}`).join(', ')}`,
        )
      : ['(no free time found)']),
    '',
    "recent tasks, most recent first (this person's own patterns):",
    ...(safeHistory.length
      ? safeHistory.map((h) => {
          const bits = [JSON.stringify(h.title)]
          if (h.tagId) bits.push(`tag ${JSON.stringify(h.tagId)}`)
          if (Number.isFinite(h.durationMin)) bits.push(`${h.durationMin} min`)
          if (Number.isFinite(h.startMin)) bits.push(`started at ${clockLabel(h.startMin)}`)
          return `- ${bits.join(', ')}`
        })
      : ['(no history yet)']),
    '',
    'current open tasks (real ids — update/remove must use one of these, never invent one):',
    ...(safeExisting.length
      ? safeExisting.map((t) => {
          const bits = [`id ${JSON.stringify(t.id)}`, JSON.stringify(t.title)]
          if (t.date) bits.push(t.date)
          if (Number.isFinite(t.startMin)) bits.push(`starts at ${clockLabel(t.startMin)}`)
          if (t.tagId) bits.push(`tag ${JSON.stringify(t.tagId)}`)
          return `- ${bits.join(', ')}`
        })
      : ['(no open tasks right now)']),
    '',
    "recent events, most recent first (this person's own patterns):",
    ...(safeEventHistory.length
      ? safeEventHistory.map((h) => {
          const bits = [JSON.stringify(h.title)]
          if (h.tagId) bits.push(`tag ${JSON.stringify(h.tagId)}`)
          if (Number.isFinite(h.durationMin)) bits.push(`${h.durationMin} min`)
          if (Number.isFinite(h.startMin)) bits.push(`started at ${clockLabel(h.startMin)}`)
          return `- ${bits.join(', ')}`
        })
      : ['(no event history yet)']),
    '',
    'current upcoming events (real eventIds — update/remove must use one of the NON-REPEATING ones, never invent one):',
    ...(safeExistingEvents.filter((e) => !e.repeating).length
      ? safeExistingEvents
          .filter((e) => !e.repeating)
          .map((e) => {
            const bits = [`eventId ${JSON.stringify(e.id)}`, JSON.stringify(e.title)]
            if (e.startDate) bits.push(e.startDate)
            if (e.endDate && e.endDate !== e.startDate) bits.push(`to ${e.endDate}`)
            if (Number.isFinite(e.startMin)) {
              bits.push(
                Number.isFinite(e.endMin)
                  ? `${clockLabel(e.startMin)}-${clockLabel(e.endMin)}`
                  : `starts at ${clockLabel(e.startMin)}`,
              )
            }
            if (e.tagId) bits.push(`tag ${JSON.stringify(e.tagId)}`)
            return `- ${bits.join(', ')}`
          })
      : ['(no upcoming one-off events right now)']),
    '',
    'repeating events (visible only — do not update or remove these here; point the person to the event editor for those):',
    ...(safeExistingEvents.filter((e) => e.repeating).length
      ? safeExistingEvents
          .filter((e) => e.repeating)
          .map((e) => {
            const bits = [JSON.stringify(e.title), 'repeating']
            if (e.startDate) bits.push(`from ${e.startDate}`)
            if (Number.isFinite(e.startMin)) bits.push(`starts at ${clockLabel(e.startMin)}`)
            return `- ${bits.join(', ')}`
          })
      : ['(none)']),
    '',
    'journal notes (real noteIds — append/remove must use one of these, never invent one; appends add blocks at the end and never rewrite existing writing):',
    ...(safeExistingNotes.length
      ? safeExistingNotes.map((n) => {
          const bits = [`noteId ${JSON.stringify(n.id)}`, JSON.stringify(n.title)]
          if (n.dayKey) bits.push(n.dayKey)
          if (n.excerpt) bits.push(`starts ${JSON.stringify(n.excerpt)}`)
          return `- ${bits.join(', ')}`
        })
      : ['(no journal notes yet)']),
    '',
    'recent note writing (plain lines, most recent notes first — answer questions about their notes only from this and the excerpts above):',
    ...(safeNoteOutlines.length
      ? safeNoteOutlines.map((o) => `- noteId ${JSON.stringify(o.id)}: ${JSON.stringify(o.text)}`)
      : ['(none)']),
    '',
    ...(isReport
      ? [
          'computed report figures (exact, from their real schedule — base every number you use on these):',
          reportDigest,
          '',
        ]
      : []),
    'conversation so far:',
    ...safeMessages.map((m) => `${m.role}: ${m.content}`),
  ].join('\n')

  const result = await generateJson({
    model: MODEL,
    systemInstruction: isReport ? REPORT_SYSTEM_INSTRUCTION : SYSTEM_INSTRUCTION,
    prompt,
    schema: SCHEMA,
    // A little under the client's own 30000ms budget (aiClient.js) so a
    // genuine timeout comes back as this route's own clear error instead
    // of the client's fetch aborting first with nothing to say why — the
    // same margin every other route here keeps. Bumped from an original
    // 18000/20000 pairing after live testing under vercel dev showed the
    // client aborting at almost exactly its own ceiling rather than
    // receiving this route's shorter internal timeout first — the same
    // local cold-start overhead (JWKS fetch, function cold start) already
    // seen adding real latency on top of Gemini's own response time for
    // every other route in this app.
    timeoutMs: 27000,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  })

  return res
    .status(200)
    .json(
      sanitize(result, {
        tags: safeTags,
        existingTasks: safeExisting,
        existingEvents: safeExistingEvents,
        existingNotes: safeExistingNotes,
        today,
        nowMin,
        weekStartsOn,
      }),
    )
})
