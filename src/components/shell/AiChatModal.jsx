import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useAuth } from '../../state/AuthContext.jsx'
import { useSchedule } from '../../state/ScheduleContext.jsx'
import { useSettings } from '../../state/SettingsContext.jsx'
import { useToast } from '../../state/ToastContext.jsx'
import { useModalA11y } from '../../lib/useModalA11y.js'
import { useNow } from '../../lib/useNow.js'
import { addDays, formatDayLabel, MINUTES_PER_DAY } from '@cadence/shared/date.js'
import { freeSlots } from '@cadence/shared/slots.js'
import { summarizePeriod, summaryDigest } from '@cadence/shared/stats.js'
import { aiScheduleAi } from '../../lib/aiClient.js'
import { AI_DISCLOSURE } from '../../lib/aiDisclosure.js'
import { getDoc } from 'firebase/firestore'
import { db } from '../../firebase.js'
import { useJournalActions, useJournalNotes } from '../../state/useJournal.js'
import { bodyRef } from '../../state/journalData.js'
import {
  appendBlocksToDoc,
  bodyBytes,
  docFromBlocks,
  normalizeNoteBody,
  noteOutline,
  summarizeDoc,
} from '@cadence/shared/journal.js'
import { ArrowUpIcon, ClockIcon, CloseIcon, WarningIcon } from '../icons.jsx'
import { TagGlyph } from '../editors/TagGlyph.jsx'
import { changesContext, describeChanges, firstNameOf, greetingFor, ideasContext, skippedNote } from './aiChatChanges.js'
import { VerifyNotice } from './VerifyNotice.jsx'

// How far ahead real free time is offered to the model, and how many
// windows per day are worth sending — a week is enough for "this week" /
// "next Tuesday" phrasing without the prompt growing without bound, and a
// handful of windows per day is plenty since a day rarely has more than a
// few usefully-sized gaps anyway.
const LOOKAHEAD_DAYS = 7
// Trimmed from an original 4 after live testing showed this route's real
// round-trip running long enough to hit even a generous client timeout —
// up to 7 days x 4 slots was the single largest variable-size part of the
// prompt, and 2 real windows a day is still enough for the model to place
// something sensibly without carrying every minor gap along too.
// These windows are only a guide now, for choosing a time when none was
// stated ("tomorrow afternoon"). A time someone DOES state is kept whatever the
// windows say (api/ai-schedule.js), so sending more of them would buy nothing
// and bring the latency back.
const MAX_SLOTS_PER_DAY = 2

// The most one message can be — the same number as CAPS.messageChars in
// api/_lib/aiInput.js, which clips anything longer without a word (it used to
// be 2000, and the end of a detailed message, where the times often are, never
// reached the model). The box stops here instead, and counts down near it.
const MAX_MESSAGE_CHARS = 4000
const COUNT_FROM = 300

const CHANGE_VERBS = { create: 'Added', update: 'Changed', remove: 'Removed' }

// Same cap as enrich-task.js's own MAX_HISTORY — enough of this account's
// tagging pattern to be useful without dominating the prompt.
const MAX_HISTORY = 15
// How many of the account's current open (not done) tasks are offered as
// real update/remove targets — see api/ai-schedule.js's own MAX_EXISTING.
const MAX_EXISTING = 40
// Journal offers mirror the server caps (api/_lib/aiInput.js): metadata for
// up to 40 notes, outlines for the 5 most recent at 1,500 chars each.
const MAX_EXISTING_NOTES = 40
const MAX_NOTE_OUTLINES = 5
const NOTE_OUTLINE_CHARS = 1500

// Said when no answer came back (offline, a timeout, Gemini busy), with a Try
// again button under it. It is marked `failed` and never sent back to the model as
// something the assistant said: it used to be, and the next reply then carried on
// from an error as if it had been part of the conversation.
const FAILED_MESSAGE = "Sorry, I couldn't get an answer just now."

// What an idea's row says where a change's row says Added / Changed / Removed.
const IDEA_VERB = 'Idea'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** One message as the route reads it: who said it and what. An assistant turn that
    changed things carries a plain-text account of them (`context`), which is what
    the model needs to resolve "make that 8pm instead" — and, if the person undid
    them since, says so. The rest of a message's state (rows, undo, the batch
    awaiting a yes) is for the screen, not the request. */
function modelMessage(message) {
  if (!message.context) return { role: message.role, content: message.content }
  return {
    role: message.role,
    content: message.undone ? `${message.context}\n(All of that was undone.)` : message.context,
  }
}

// What the composer's disabled controls point at, so a screen reader that reaches
// one hears why it is disabled.
const VERIFY_NOTICE_ID = 'verify-ai-chat'

// What the empty state offers. They are examples to start from, not actions: they
// fill the composer and wait, because a message can be a real change (or a delete)
// and should be read, and perhaps changed, before it is sent.
const SUGGESTIONS = ['What should I do today?', 'Gym Monday 7am', 'Move dentist to 4pm']

/** What the assistant did, one row per change (see aiChatChanges.js). Words carry
    every distinction — a verb, a day, a time, a tag's name beside its dot, and a
    warning's icon alongside its sentence — never colour alone. */
function ChangeList({ rows, undone = false, idea = null }) {
  return (
    <ul
      className={`ai-chat__changes${undone ? ' ai-chat__changes--undone' : ''}`}
      aria-label={idea ? 'Ideas' : 'Changes'}
    >
      {rows.map((row, i) => {
        const detail = (
          <>
            <p className="ai-chat__change-head">
              <span className="ai-chat__change-verb">{idea ? IDEA_VERB : CHANGE_VERBS[row.action]}</span>
              <span className="ai-chat__change-title">{row.title}</span>
            </p>
            {(row.meta.length > 0 || row.tag) && (
              <p className="ai-chat__change-line">
                {row.meta.join(' · ')}
                {row.tag && (
                  <>
                    {row.meta.length > 0 && ' · '}
                    <span className="ai-chat__change-tag">
                      <TagGlyph tag={row.tag} className="ai-chat__change-dot" />
                      {row.tag.name}
                    </span>
                  </>
                )}
              </p>
            )}
            {row.changes.map((line) => (
              <p key={line} className="ai-chat__change-line">
                {line}
              </p>
            ))}
            {row.note && <p className="ai-chat__change-line">{row.note}</p>}
            {row.warnings.map((warning) => (
              <p key={warning} className="ai-chat__change-warn">
                <WarningIcon className="ai-chat__change-warn-icon" /> {warning}
              </p>
            ))}
          </>
        )
        return (
          // Append-only for the life of one message, like the transcript itself.
          // eslint-disable-next-line react/no-array-index-key
          <li key={i} className={`ai-chat__change${idea ? ' ai-chat__change--idea' : ''}`}>
            {idea ? <div className="ai-chat__change-main">{detail}</div> : detail}
            {idea &&
              (idea.added.includes(i) ? (
                <span className="ai-chat__idea-added">Added</span>
              ) : (
                <button
                  type="button"
                  className="ghost-button ghost-button--sm ai-chat__idea-add"
                  aria-label={`Add ${row.title}`}
                  onClick={() => idea.onAdd(i)}
                  disabled={idea.disabled}
                >
                  Add
                </button>
              ))}
          </li>
        )
      })}
    </ul>
  )
}

/** The assistant's mark: the brand's clock, frozen, in a ring — the small round
    avatar every chat puts beside the other side's words. */
function Mark({ large = false }) {
  return (
    <span className={`ai-chat__mark${large ? ' ai-chat__mark--lg' : ''}`} aria-hidden="true">
      <ClockIcon live={false} />
    </span>
  )
}

/** The command palette's "AI" entry point: a small chat, not a form. It talks about
    the day, and one or several tasks, events and journal notes can be created,
    changed, or removed directly from a plain-language prompt, without ever
    opening an editor modal — a second, separate door from the editors' own AI
    enrichment, which stays untouched. A note edit only ever appends. When
    someone is stuck it offers a few ideas, each of which becomes an item only
    on its own Add.

    Follows the app's one modal convention exactly: useModalA11y owns the
    focus trap, initial focus, Escape, and body scroll lock on its own — see
    useModalA11y.js's own comment on why onClose is read through a ref
    rather than depended on directly. Nothing here duplicates any of that. */
const SUMMARY_MODE_LABELS = {
  today: 'Today',
  'this-week': 'This week',
  'last-week': 'Last week',
  'next-week': 'Next week',
  'this-month': 'This month',
  'last-month': 'Last month',
  'next-month': 'Next month',
}

const summaryHours = (min) => {
  const hours = Math.round((min / 60) * 10) / 10
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1)}h`
}

function summaryClockTime(min) {
  const h24 = Math.floor(min / 60)
  const suffix = h24 >= 12 ? 'PM' : 'AM'
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  const m = String(min % 60).padStart(2, '0')
  return m === '00' ? `${h12} ${suffix}` : `${h12}:${m} ${suffix}`
}

/** A period's report, computed on the device (summarizePeriod in shared
    stats) when the route names the period: figures first, events in their
    own section underneath, and the template takeaway last. Read-only — a
    summary changes nothing, so there is no Undo and nothing to confirm. */
function SummaryPanel({ summary }) {
  const { total, previous, delta, byTag, busiestDay, overdueCount, freeMin, events, direction, mode, takeaway } =
    summary
  const range = `${formatDayLabel(summary.from)} – ${formatDayLabel(summary.to)}`
  const heading = SUMMARY_MODE_LABELS[mode] ? `${SUMMARY_MODE_LABELS[mode]} · ${range}` : range
  const tasksWord = (n) => (n === 1 ? 'task' : 'tasks')
  const rows = []
  if (total.count > 0 || events.count > 0) {
    rows.push({ label: 'Planned', value: `${total.count} ${tasksWord(total.count)} · ${summaryHours(total.plannedMin)}` })
  }
  if (direction !== 'future' && total.count > 0) {
    rows.push({
      label: 'Completed',
      value: `${total.doneCount} ${tasksWord(total.doneCount)} · ${summaryHours(total.completedMin)} done`,
    })
    const pct = total.completionRate === null ? null : `${Math.round(total.completionRate * 100)}%`
    if (pct) {
      const deltaText =
        previous.count > 0 && delta.completionPoints
          ? ` (${delta.completionPoints > 0 ? '+' : ''}${delta.completionPoints} pts vs previous)`
          : ''
      rows.push({ label: 'Completion', value: `${pct}${deltaText}` })
    }
  }
  if (total.count > 0) {
    rows.push({ label: 'Still open', value: `${total.openCount} ${tasksWord(total.openCount)}` })
  }
  if (busiestDay) {
    rows.push({
      label: 'Fullest day',
      value: `${formatDayLabel(busiestDay.key)} · ${summaryHours(busiestDay.plannedMin)} planned`,
    })
  }
  if (freeMin > 0) rows.push({ label: 'Free time', value: `${summaryHours(freeMin)} between 7 AM and 10 PM` })
  if (overdueCount > 0) {
    rows.push({ label: 'Still open from the past', value: `${overdueCount} ${tasksWord(overdueCount)}` })
  }

  // The prompt decides the panel's shape: a journal report leads with the
  // journal and keeps tasks to a compact line or two; an events report leads
  // with events; anything else is the full standard panel.
  const focus = summary.focus
  const visibleRows =
    focus === 'journal'
      ? rows.filter((r) => ['Planned', 'Completed', 'Completion', 'Still open'].includes(r.label))
      : rows

  const eventsSection =
    events.count > 0 ? (
      <div className="ai-chat__summary-events">
        <p className="ai-chat__summary-subhead">Events ({events.count})</p>
        {events.list.map((event, i) => (
          // eslint-disable-next-line react/no-array-index-key
          <p key={i} className="ai-chat__summary-row">
            <span className="ai-chat__summary-label">{event.title}</span>
            <span className="ai-chat__summary-value">
              {event.startDate ? formatDayLabel(event.startDate) : ''}
              {event.startMin != null ? ` · ${summaryClockTime(event.startMin)}` : ' · All day'}
            </span>
          </p>
        ))}
        {events.count > events.list.length && (
          <p className="ai-chat__summary-more">…and {events.count - events.list.length} more</p>
        )}
      </div>
    ) : null

  const journalSection =
    summary.journal?.count > 0 ? (
      <div className="ai-chat__summary-events">
        <p className="ai-chat__summary-subhead">Journal ({summary.journal.count})</p>
        {summary.journal.list.map((note, i) => (
          // eslint-disable-next-line react/no-array-index-key
          <p key={i} className="ai-chat__summary-row">
            <span className="ai-chat__summary-label">{note.title}</span>
            <span className="ai-chat__summary-value">{formatDayLabel(note.dayKey)}</span>
          </p>
        ))}
        {focus === 'journal' &&
          summary.journal.list.map((note, i) =>
            note.excerpt ? (
              // eslint-disable-next-line react/no-array-index-key
              <p key={`ex-${i}`} className="ai-chat__summary-more">
                {note.excerpt}
              </p>
            ) : null,
          )}
        {summary.journal.count > summary.journal.list.length && (
          <p className="ai-chat__summary-more">…and {summary.journal.count - summary.journal.list.length} more</p>
        )}
      </div>
    ) : null

  return (
    <div className="ai-chat__summary" aria-label={`Summary: ${heading}`}>
      <p className="ai-chat__summary-head">{heading}</p>
      {rows.length === 0 && events.count === 0 && !summary.journal?.count ? (
        <p className="ai-chat__summary-empty">Nothing scheduled in this period.</p>
      ) : (
        <>
          {focus === 'journal' && journalSection}
          {focus === 'events' && eventsSection}
          {visibleRows.map((row) => (
            <p key={row.label} className="ai-chat__summary-row">
              <span className="ai-chat__summary-label">{row.label}</span>
              <span className="ai-chat__summary-value">{row.value}</span>
            </p>
          ))}
          {focus !== 'journal' && byTag.length > 0 && (
            <div className="ai-chat__summary-tags">
              {byTag.map((row) => (
                <p key={row.id} className="ai-chat__summary-row">
                  <span className="ai-chat__summary-label ai-chat__summary-tagname">
                    <TagGlyph tag={row.tag} className="ai-chat__change-dot" />
                    {row.tag.name}
                  </span>
                  <span className="ai-chat__summary-value">
                    {summaryHours(row.plannedMin)} planned
                    {row.completedMin > 0 ? ` · ${summaryHours(row.completedMin)} done` : ''}
                    {row.goalMin ? ` · goal ${summaryHours(row.goalMin)}` : ''}
                  </span>
                </p>
              ))}
            </div>
          )}
          {focus === 'journal' ? eventsSection : focus === 'events' ? journalSection : null}
          {focus !== 'journal' && focus !== 'events' && (
            <>
              {eventsSection}
              {journalSection}
            </>
          )}
        </>
      )}
      <p className="ai-chat__summary-takeaway">{takeaway}</p>
    </div>
  )
}

export function AiChatModal({ onClose, expandFrom = null }) {
  const { addTask, updateTask, removeTask, addEvent, updateEvent, removeEvent, restoreItem, tags, tasks, events, tasksOn, eventsOn } =
    useSchedule()
  const { pushError } = useToast()
  const { settings } = useSettings()
  // The AI route only serves confirmed addresses (api/_lib/auth.js).
  const { emailVerified, user } = useAuth()
  // Only this one word of the account's name is ever sent, to greet someone by.
  const firstName = firstNameOf(user?.displayName)
  const now = useNow()
  // The journal seam, mounted only while the chat is open: the metadata list
  // offers append/remove targets, the actions write. A second metadata
  // listener while the Journal page is also mounted is Firestore-deduped
  // underneath, and this unmounts with the dialog.
  const { notes: journalNotes } = useJournalNotes()
  const journalActions = useJournalActions()

  const panelRef = useRef(null)
  const inputRef = useRef(null)
  // A disabled box can't take focus, so until the email address is confirmed
  // the dialog opens on its first focusable control instead of leaving focus
  // behind in the page underneath.
  useModalA11y(panelRef, { onClose, initialFocusRef: emailVerified ? inputRef : undefined })

  /* Opened from the floating Ask AI button, the panel expands out of the
     button itself: a FLIP from the rect captured on click to the panel's
     own layout box. Layout offsets (not getBoundingClientRect) so the
     phone sheet's rise transform cannot skew the maths. Only the button
     passes `expandFrom`; the palette and the centre + open with the plain
     entrance. Skipped entirely under reduced motion, where the sheet-rise
     is already off. */
  useLayoutEffect(() => {
    if (!expandFrom) return undefined
    const panel = panelRef.current
    if (!panel || typeof panel.animate !== 'function') return undefined
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = panel
    if (!offsetWidth || !offsetHeight || !expandFrom.width || !expandFrom.height) return undefined
    const dx = expandFrom.left - offsetLeft
    const dy = expandFrom.top - offsetTop
    const previousOrigin = panel.style.transformOrigin
    panel.style.transformOrigin = '0 0'
    const animation = panel.animate(
      [
        {
          transform: `translate(${dx}px, ${dy}px) scale(${expandFrom.width / offsetWidth}, ${expandFrom.height / offsetHeight})`,
          opacity: 0.35,
        },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    )
    const restore = () => {
      panel.style.transformOrigin = previousOrigin
    }
    animation.onfinish = restore
    return () => {
      animation.cancel()
      restore()
    }
  }, [expandFrom])

  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const scrollRef = useRef(null)

  // A chat follows the conversation: the newest message, or the typing
  // indicator where the answer is about to appear, is always in view.
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, busy])

  // One line to start, growing with what is typed up to a cap, then scrolling.
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    if (el.scrollHeight) el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [draft])

  /** `extra` carries what a message can offer beyond its words: `undo`, on
      the line that reports a batch of changes, and `pending`, on the line
      that asks before a batch that deletes anything. */
  function say(role, content, extra) {
    setMessages((prev) => [...prev, { role, content, ...extra }])
  }

  function patchMessage(index, patch) {
    setMessages((prev) => prev.map((m, i) => (i === index ? { ...m, ...patch } : m)))
  }

  /** The way back from a batch, right under the line that reports it. It used to
      be a toast saying the same sentence a second time, over the top of the
      dialog (and, on a phone, over its own Close). One place now: the message. */
  async function undoMessage(index) {
    const target = messages[index]
    if (!target?.undo || target.undoing || target.undone) return
    patchMessage(index, { undoing: true })
    const ok = await target.undo()
    patchMessage(index, ok ? { undone: true, undoing: false } : { undoing: false })
  }

  /** The answer to "Remove these?" — once, from whichever button is pressed. */
  async function resolvePending(index, confirmed) {
    const target = messages[index]
    if (!target?.pending || target.resolved) return
    patchMessage(index, { resolved: confirmed ? 'confirmed' : 'kept' })
    if (!confirmed) {
      say('assistant', 'Okay — nothing changed.')
      return
    }
    setBusy(true)
    try {
      await applyAndReport(target.pending, target.rows, target.skipped)
    } finally {
      setBusy(false)
    }
  }

  function startOver() {
    setMessages([])
    setDraft('')
    inputRef.current?.focus()
  }

  function pickSuggestion(text) {
    setDraft(text)
    inputRef.current?.focus()
  }

  /** Real free time across the WHOLE day, not narrowed to Settings' working
      hours the way planningSlots (autoSchedule.js) narrows it for "Plan my
      day" — that narrowing is right for a heuristic quietly auto-packing
      tasks into a "reasonable" window, but wrong here: someone typing
      "gym monday 7am" is stating an explicit, deliberate time, not asking
      the AI to invent one within office hours. Bypassing planningSlots and
      calling freeSlots directly (0-1440 minus whatever's already busy) was
      the actual fix for an early time silently coming back as "no time
      set" whenever it fell outside a configured working-hours window. */
  /** What is already on a day with a start time: its tasks and its timed
      single-day events (a multi-day or all-day event holds no particular
      hour). The free-time windows are the gaps between these, and a stated
      time is checked against them for a clash. */
  function timedItemsOn(key) {
    return [
      ...tasksOn(key),
      ...eventsOn(key).filter((e) => Number.isFinite(e.startMin) && e.startDate === e.endDate),
    ]
  }

  function buildWeekSlots() {
    const slots = []
    for (let i = 0; i < LOOKAHEAD_DAYS; i += 1) {
      const key = addDays(now.key, i)
      const fromMin = i === 0 ? now.min : 0
      const daySlots = freeSlots(timedItemsOn(key), fromMin, MINUTES_PER_DAY, 1)
      for (const slot of daySlots.slice(0, MAX_SLOTS_PER_DAY)) {
        slots.push({ date: key, startMin: slot.startMin, endMin: slot.endMin })
      }
    }
    return slots
  }

  /** Titles, tags, and durations from this account's own recent tasks — the
      same fields, same cap, and same privacy stance (no notes, no
      checklists) as TaskEditor.jsx's own history payload for
      /api/enrich-task. Lets the model favor how THIS person has actually
      tagged similar work before, rather than guessing from a tag's name
      alone — see the tagId guidance in api/ai-schedule.js's own system
      instruction. */
  function buildHistory() {
    return [...tasks]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, MAX_HISTORY)
      .map((t) => ({ title: t.title, tagId: t.tagId, durationMin: t.durationMin, startMin: t.startMin }))
  }

  /** The real, currently-open tasks an update/remove is allowed to target —
      done and deleted tasks are excluded, since "cancel the gym task"
      cannot honestly mean one already finished or already gone. Server-side
      (api/ai-schedule.js) drops any taskId that isn't in this same list, so
      the model can never act on an id it invented. */
  function buildExistingTasks() {
    return tasks
      .filter((t) => !t.done)
      .sort((a, b) => (a.date ?? '9999-99-99').localeCompare(b.date ?? '9999-99-99'))
      .slice(0, MAX_EXISTING)
      .map((t) => ({ id: t.id, title: t.title, date: t.date, startMin: t.startMin, durationMin: t.durationMin, tagId: t.tagId }))
  }

  /** The upcoming events an update/remove may target — the event twin of
      buildExistingTasks. Still running (its end day has not passed) counts
      as upcoming, so a conference already under way can be moved. Repeating
      events ride along flagged `repeating`: visible to the model so it can
      talk about them, but the server never lists them as targets (v1 leaves
      series/occurrence changes to the editor). Titles, dates, times and tags
      only — an event's notes stay on the device. */
  function buildExistingEvents() {
    return events
      // A repeating document's anchor day may be long past while its
      // occurrences are still ahead, so recurrence alone keeps it listed
      // (flagged, never a target); a one-off event counts only while its
      // span has not ended.
      .filter((e) => e.startDate && ((e.endDate ?? e.startDate) >= now.key || e.recurrence))
      .sort((a, b) => a.startDate.localeCompare(b.startDate) || (a.startMin ?? 0) - (b.startMin ?? 0))
      .slice(0, MAX_EXISTING)
      .map((e) => ({
        id: e.id,
        title: e.title,
        startDate: e.startDate,
        endDate: e.endDate,
        startMin: e.startMin,
        endMin: e.endMin,
        tagId: e.tagId,
        repeating: Boolean(e.recurrence),
      }))
  }

  /** Recent events' titles, tags and lengths — the same slice of history the
      route reads for tasks, so an event is tagged the way this person has
      actually filed similar ones. */
  function buildEventHistory() {
    return [...events]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, MAX_HISTORY)
      .map((e) => ({ title: e.title, tagId: e.tagId, durationMin: e.durationMin, startMin: e.startMin }))
  }

  /** The journal notes an append/remove may target — metadata only (title,
      day, excerpt), most recently edited first, trashed notes excluded by
      useJournalNotes. The server drops any noteId not in this same list. */
  function buildExistingNotes() {
    return [...journalNotes]
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .slice(0, MAX_EXISTING_NOTES)
      .map((n) => ({ id: n.id, title: n.title, dayKey: n.dayKey, excerpt: n.excerpt }))
  }

  /** Plain-line outlines of the most recent notes, read from the local cache
      only: a body never downloaded on this device is skipped (its excerpt in
      the metadata list above still identifies it), rather than a chat turn
      waiting on the network to read someone's journal. Drawings and images
      contribute nothing — noteOutline only ever returns text lines. */
  /** One note's cached outline, or null when its body is not on this device
      (or not readable as a document) — the metadata excerpt still offers
      the note in both builders below. */
  async function readCachedOutline(note, { chars = NOTE_OUTLINE_CHARS, cacheOnly = true } = {}) {
    const uid = user?.uid
    if (!uid) return null
    try {
      const snap = cacheOnly
        ? await getDoc(bodyRef(db, uid, note.id), { source: 'cache' })
        : await getDoc(bodyRef(db, uid, note.id))
      if (!snap.exists()) return null
      const body = normalizeNoteBody(snap.data())
      if (!body.valid) return null
      const outline = noteOutline(JSON.parse(body.json), chars)
      return outline ? { id: note.id, text: outline } : null
    } catch {
      return null
    }
  }

  /** Notes with undated ones mapped onto their last-edited day, so a period
      report sees writing touched then — most journal notes carry no day at
      all, and a day-key-only filter made them invisible to reports. Only
      the mapped copy is used for summary/outline selection; the metadata
      offered to the model keeps the note's real (possibly null) day. */
  function mappedJournalNotes() {
    const dayKeyOf = (timestamp) => {
      if (!Number.isFinite(timestamp)) return null
      const d = new Date(timestamp)
      const pad = (n) => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    }
    return journalNotes.map((n) => (n.dayKey ? n : { ...n, dayKey: dayKeyOf(n.updatedAt) }))
  }

  async function buildNoteOutlines() {
    const recent = [...journalNotes]
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .slice(0, MAX_NOTE_OUTLINES)
    const outlines = []
    for (const note of recent) {
      const outline = await readCachedOutline(note)
      if (outline) outlines.push(outline)
    }
    return outlines
  }

  /** Outlines for a report's advice pass, selected the way the prompt asked:
      notes touched within the period (undated mapped to their edited day),
      only day-bound notes, or simply the most recent writing. Reports may
      read bodies from the network — the user just asked for their journal
      to be read — where ordinary chat turns stay cache-only. */
  async function buildPeriodOutlines(panel, noteScope = 'period') {
    const mapped = mappedJournalNotes()
    let selected
    if (noteScope === 'recent') {
      selected = [...journalNotes].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    } else if (noteScope === 'day') {
      selected = journalNotes.filter((n) => n.dayKey && n.dayKey >= panel.from && n.dayKey <= panel.to)
    } else {
      selected = mapped
        .filter((n) => n.dayKey && n.dayKey >= panel.from && n.dayKey <= panel.to)
        .sort((a, b) => a.dayKey.localeCompare(b.dayKey))
    }
    const outlines = []
    for (const note of selected.slice(0, 10)) {
      const outline = await readCachedOutline(note, { chars: 3000, cacheOnly: false })
      if (outline) outlines.push(outline)
    }
    return outlines
  }

  /** The reply's items as rows (aiChatChanges.js), judged against the plan as it is
      right now — so an idea added a minute after it was offered is checked for a
      clash with what is on the day by then, not when it was suggested. */
  function rowsFor(items) {
    return describeChanges(items, { tasks, events, notes: journalNotes, tags, dayItems: timedItemsOn, today: now.key, nowMin: now.min })
  }

  /** One note's body, read fresh for an append — never from the metadata
      list's excerpt. A body that isn't on this device (never opened here, no
      connection) throws rather than appends to an assumed empty note: saving
      over a document we could not read would erase the writing we could not
      see, which is the one failure this feature must never have. */
  async function readNoteForAppend(noteId) {
    const uid = user?.uid
    if (!uid || !journalActions) throw new Error('Journal is not available.')
    const snap = await getDoc(bodyRef(db, uid, noteId))
    if (!snap.exists()) throw new Error('That note could not be read on this device.')
    const body = normalizeNoteBody(snap.data())
    if (!body.valid) throw new Error('That note could not be read on this device.')
    let doc
    try {
      doc = JSON.parse(body.json)
    } catch {
      throw new Error('That note could not be read on this device.')
    }
    if (!doc || typeof doc !== 'object') throw new Error('That note could not be read on this device.')
    return { body, doc }
  }

  /** Sequential, not Promise.all — a partial failure part-way through is far
      easier to reason about (and to undo) than an unknown subset of
      concurrent writes having landed, the same choice acceptPlan already
      makes for a day-plan's several writes (TodayView.jsx). Draft/patch
      fields are built one at a time from the already-sanitized item, never
      spread — addTask/updateTask do not strip a stray deletedAt
      (ScheduleContext.jsx), so passing anything through unfiltered is never
      safe regardless of which layer already checked it.

      Returns enough about what happened to build one undo that reverses
      the whole batch: a created item is undone by removing it; a removed
      item (already a soft delete) is undone by restoring it; an updated
      item is undone by writing back whatever it looked like immediately
      before this patch, captured from live data right before the write.
      Each entry carries its kind, so a batch mixing tasks and events undoes
      each through its own remove/restore/update. */
  async function applyItems(items, outcome) {
    // Filled in as it goes, not returned at the end: a write that fails part way
    // throws, and what had already landed must still be reported and undoable —
    // returning the lists would have lost them with the throw.
    const { created, removed, updated } = outcome

    for (const item of items) {
      const kind = item.kind === 'event' ? 'event' : item.kind === 'note' ? 'note' : 'task'
      if (item.action === 'remove') {
        if (kind === 'note') {
          if (!journalActions) throw new Error('Journal is not available.')
          await journalActions.trashNote(item.noteId)
        } else if (kind === 'event') await removeEvent(item.eventId)
        else await removeTask(item.taskId)
        removed.push({ kind, id: kind === 'note' ? item.noteId : kind === 'event' ? item.eventId : item.taskId })
        continue
      }

      if (kind === 'note' && item.action === 'update') {
        // Append only: read the body as it stands right now, add the new
        // blocks at the end, and snapshot the whole previous body so Undo
        // restores it byte for byte. Existing writing is never in the patch.
        if (!journalActions) throw new Error('Journal is not available.')
        const note = journalNotes.find((n) => n.id === item.noteId)
        if (!note) throw new Error('That note is no longer in your journal.')
        const { body, doc } = await readNoteForAppend(item.noteId)
        const appended = appendBlocksToDoc(doc, item.blocks)
        if (appended === doc) throw new Error('That note could not be read on this device.')
        const json = JSON.stringify(appended)
        const summary = summarizeDoc(appended)
        await journalActions.saveNote(item.noteId, {
          json,
          title: note?.title ?? '',
          excerpt: summary.excerpt,
          hasDrawing: summary.hasDrawing,
          bytes: bodyBytes(json),
        })
        const beforeSummary = summarizeDoc(doc)
        updated.push({
          kind,
          id: item.noteId,
          previousBody: {
            json: body.json,
            title: note?.title ?? '',
            excerpt: note?.excerpt ?? beforeSummary.excerpt,
            hasDrawing: beforeSummary.hasDrawing,
            bytes: bodyBytes(body.json),
          },
        })
        continue
      }

      if (item.action === 'update') {
        const pool = kind === 'event' ? events : tasks
        const id = kind === 'event' ? item.eventId : item.taskId
        const before = pool.find((entry) => entry.id === id)
        if (kind === 'event') await updateEvent(id, item.patch)
        else await updateTask(id, item.patch)
        if (before) {
          const reverse = Object.fromEntries(Object.keys(item.patch).map((key) => [key, before[key] ?? null]))
          updated.push({ kind, id, reverse })
        }
        continue
      }

      if (kind === 'note') {
        if (!journalActions) throw new Error('Journal is not available.')
        const document = docFromBlocks(item.blocks)
        const createdRef = journalActions.createNote({
          title: item.title,
          dayKey: item.dayKey ?? null,
          doc: document,
          excerpt: summarizeDoc(document).excerpt,
        })
        await createdRef.committed
        created.push({ kind, id: createdRef.id })
        continue
      }

      if (kind === 'event') {
        const ref = await addEvent({
          title: item.title,
          startDate: item.startDate,
          endDate: item.endDate,
          startMin: item.startMin,
          endMin: item.endMin,
          tagId: item.tagId,
          notes: item.notes ?? '',
        })
        created.push({ kind, id: ref.id })
        continue
      }

      const ref = await addTask({
        title: item.title,
        date: item.date,
        startMin: item.startMin,
        durationMin: item.durationMin,
        tagId: item.tagId,
        notes: item.notes ?? '',
        priority: item.priority,
      })
      created.push({ kind, id: ref.id })
    }
  }

  /** Applies a batch and reports it: one line saying how many, the rows saying
      what, and one Undo for all of it. `rows` and `skipped` describe the reply
      (aiChatChanges.js); both are optional so a caller with only items still works.

      `text` is the assistant's own sentence about what it did, shown as the line
      when EVERYTHING landed; a batch that stopped part way is described by the
      count instead, because the sentence was written for all of it. `onUndone`
      runs after a successful Undo (an idea that was added becomes addable again).
      Returns how many changes landed. */
  async function applyAndReport(items, rows = [], skipped = 0, text = null, onUndone = null) {
    const outcome = { created: [], removed: [], updated: [] }
    try {
      await applyItems(items, outcome)
    } catch (caught) {
      console.error('Could not apply everything AI proposed.', caught)
      pushError('Could not finish all of those. Some may have gone through.')
    }

    const { created, removed, updated } = outcome
    const total = created.length + removed.length + updated.length

    // Whatever landed (even a partial batch from the catch above) is
    // worth one confirmation line in the transcript — there's a record
    // of it even though the modal now stays open; closing used to BE that
    // confirmation — and one undo for the whole batch, never one per item,
    // offered on that same line.
    if (total > 0) {
      const bits = []
      if (created.length) bits.push(`created ${created.length}`)
      if (updated.length) bits.push(`updated ${updated.length}`)
      if (removed.length) bits.push(`removed ${removed.length}`)
      const summary = `Done — ${bits.join(', ')}.`
      // Items are applied in order and a failure stops the loop, so what landed
      // is the first `total` of them: the list never claims more than happened.
      const applied = rows.slice(0, total)

      say('assistant', text && total === items.length ? text : summary, {
        rows: applied,
        skipped,
        // What the assistant did, in words, for the NEXT request: without it the
        // model sees "Done — created 1." and nothing to match "make that 8pm" to.
        context: [summary, changesContext(applied)].filter(Boolean).join('\n'),
        // Resolves to whether it worked, so the message can say "Undone" (or
        // keep its button) honestly.
        undo: async () => {
          try {
            for (const { kind, id } of created) {
              if (kind === 'note') await journalActions.trashNote(id)
              else if (kind === 'event') await removeEvent(id)
              else await removeTask(id)
            }
            for (const { kind, id } of removed) {
              if (kind === 'note') await journalActions.restoreNote(id)
              else await restoreItem(kind, id)
            }
            for (const entry of updated) {
              if (entry.kind === 'note') await journalActions.saveNote(entry.id, entry.previousBody)
              else if (entry.kind === 'event') await updateEvent(entry.id, entry.reverse)
              else await updateTask(entry.id, entry.reverse)
            }
            onUndone?.()
            return true
          } catch (caught) {
            console.error('Could not undo the AI-applied changes.', caught)
            pushError('Could not undo all of those.')
            return false
          }
        },
      })
    }
    return total
  }

  /** What the route reads of a conversation: words only. The messages in state also
      carry rows, undo functions, ideas and the batch awaiting a yes, none of which
      the route reads — and an assistant turn says what it DID (its context), not
      just that it did. A line that only reported a failure is left out entirely:
      it is not something the assistant said. */
  function conversationOf(list) {
    return list.filter((m) => !m.failed).map(modelMessage)
  }

  async function send(event) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || busy || !emailVerified) return

    const nextMessages = [...messages, { role: 'user', content: text }]
    setMessages(nextMessages)
    setDraft('')
    await ask(nextMessages)
  }

  /** Pass two of a report: the panel's exact figures, digested to lines,
      plus the period's journal outlines, go back to the route for advice —
      what to do more of, less of, and watch — with concrete suggestions as
      Add-able items. A failure leaves the panel standing and offers Try
      again for the advice alone (`retryReport` on the failed line), never
      re-running pass one. */
  async function askReportAdvice(panel, conversation, noteScope = 'period') {
    setBusy(true)
    try {
      const result = await aiScheduleAi({
        messages: conversationOf(conversation),
        firstName,
        today: now.key,
        nowMin: now.min,
        weekStartsOn: settings.weekStartsOn,
        tags: tags.map((t) => ({ id: t.id, name: t.name })),
        slots: buildWeekSlots(),
        history: buildHistory(),
        existingTasks: buildExistingTasks(),
        eventHistory: buildEventHistory(),
        existingEvents: buildExistingEvents(),
        existingNotes: buildExistingNotes(),
        noteOutlines: await buildPeriodOutlines(panel, noteScope),
        reportDigest: summaryDigest(panel),
      })

      if (result?.status !== 'report' || typeof result.reply !== 'string' || !result.reply.trim()) {
        say('assistant', FAILED_MESSAGE, { failed: true, retryReport: { panel, conversation, noteScope } })
        return
      }

      const advice = result.reply.trim()
      const adviceItems = Array.isArray(result.items) ? result.items : []
      if (adviceItems.length > 0) {
        const rows = rowsFor(adviceItems)
        say('assistant', advice, {
          suggestions: adviceItems,
          rows,
          added: [],
          context: [advice, ideasContext(rows)].join('\n'),
        })
      } else {
        say('assistant', advice)
      }
    } finally {
      setBusy(false)
    }
  }

  /** Puts a conversation to the route and shows what comes back: words (a reply), a
      change (an act), or a few ideas to choose from (a suggestion). Used by Send
      and by Try again, which asks the same thing a second time. */
  async function ask(conversation) {
    setBusy(true)

    try {
      const result = await aiScheduleAi({
        messages: conversationOf(conversation),
        firstName,
        today: now.key,
        nowMin: now.min,
        weekStartsOn: settings.weekStartsOn,
        tags: tags.map((t) => ({ id: t.id, name: t.name })),
        slots: buildWeekSlots(),
        history: buildHistory(),
        existingTasks: buildExistingTasks(),
        eventHistory: buildEventHistory(),
        existingEvents: buildExistingEvents(),
        existingNotes: buildExistingNotes(),
        noteOutlines: await buildNoteOutlines(),
      })

      // Nothing came back (offline, a timeout, Gemini busy). Said as a person
      // would, with a way to ask again — not as a status line, and not sent to the
      // model next turn (see conversationOf).
      if (!result) {
        say('assistant', FAILED_MESSAGE, { failed: true })
        return
      }

      // `question` is what a server from before replies had a clarifying question
      // called; a page and the API can be different versions for a moment around a
      // deploy, so it is still read rather than shown as a failure.
      const text = [result.reply, result.question].find((value) => typeof value === 'string' && value.trim()) ?? ''
      const items = Array.isArray(result.items) ? result.items : []

      if (result.status === 'suggest' && items.length > 0) {
        // Ideas change nothing: they wait, each with its own Add. What was offered
        // goes back to the model as words, marked as not added yet.
        const rows = rowsFor(items)
        const intro = text || 'Here are a few ideas for you.'
        say('assistant', intro, {
          suggestions: items,
          rows,
          added: [],
          context: [intro, ideasContext(rows)].join('\n'),
        })
        return
      }

      if (
        result.status === 'summarize' &&
        result.summary &&
        typeof result.summary.from === 'string' &&
        typeof result.summary.to === 'string'
      ) {
        // The route named the period; the figures are computed here from the
        // real schedule (summarizePeriod), so the panel is exact whatever
        // the model said — its reply is only the introduction above it.
        const panel = summarizePeriod({
          from: result.summary.from,
          to: result.summary.to,
          tasksOn,
          eventsOn,
          tags,
          notes: mappedJournalNotes(),
          today: now.key,
        })
        const intro = text || 'Here is your summary.'
        say('assistant', intro, {
          summary: { ...panel, mode: result.summary.mode, focus: result.summary.focus ?? 'mixed' },
          context: [intro, panel.takeaway].join('\n'),
        })
        // Pass two, automatic: the panel above already stands on exact
        // figures, so the advice call runs behind it while the typing dots
        // show. Its conversation carries the panel as the assistant's words
        // (intro + takeaway), exactly as a follow-up turn would see it.
        await askReportAdvice(
          panel,
          [
            ...conversation,
            { role: 'assistant', content: intro, context: [intro, panel.takeaway].join('\n') },
          ],
          result.summary.noteScope ?? 'period',
        )
        return
      }

      if (result.status !== 'act' || items.length === 0) {
        if (text) say('assistant', text)
        else say('assistant', FAILED_MESSAGE, { failed: true })
        return
      }

      // Described BEFORE anything is applied: an update shows what a task was
      // from the task as it is now, and a clash is judged against today's plan.
      const skipped = Number.isInteger(result.skipped) ? result.skipped : 0
      const rows = rowsFor(items)

      /* Deleting is the one thing a misread request (or a task title that
         reads like an instruction) can do that matters, so a batch with any
         removal waits for a yes. Everything else applies straight away, with
         Undo. The same list that will report the change is shown first, so the
         yes is to what is about to happen, not to a count. */
      const removals = items.filter((item) => item.action === 'remove')
      if (removals.length > 0) {
        const names = removals.map((item) => {
          const found =
            item.kind === 'note'
              ? journalNotes.find((n) => n.id === item.noteId)
              : item.kind === 'event'
                ? events.find((e) => e.id === item.eventId)
                : tasks.find((t) => t.id === item.taskId)
          const fallback = item.kind === 'note' ? 'a note' : item.kind === 'event' ? 'an event' : 'a task'
          return `“${found?.title ?? fallback}”`
        })
        const countOf = (kind) => removals.filter((item) => (item.kind ?? 'task') === kind).length
        const what = [
          countOf('task') > 0 ? plural(countOf('task'), 'task') : null,
          countOf('event') > 0 ? plural(countOf('event'), 'event') : null,
          countOf('note') > 0 ? plural(countOf('note'), 'note') : null,
        ]
          .filter(Boolean)
          .join(' and ')
        const others = items.length - removals.length
        say(
          'assistant',
          `Remove ${what}: ${names.join(', ')}?${
            others > 0 ? ` I’ll also make the ${plural(others, 'other change')} you asked for.` : ''
          }`,
          { pending: items, rows, skipped },
        )
        return
      }

      await applyAndReport(items, rows, skipped, text || null)
    } finally {
      setBusy(false)
    }
  }

  /** Try again under a failure: the same conversation, asked a second time. Only the
      newest line offers it — an older one's moment has passed. */
  async function retry(index) {
    const target = messages[index]
    if (!target?.failed || target.retried || busy || !emailVerified) return
    patchMessage(index, { retried: true })
    // A failed advice pass retries only itself — the panel above it stands.
    if (target.retryReport) {
      await askReportAdvice(
        target.retryReport.panel,
        target.retryReport.conversation,
        target.retryReport.noteScope,
      )
      return
    }
    await ask(messages.slice(0, index))
  }

  /** Which of a message's ideas have been added: marked when added, and unmarked if
      that Add is undone, so an idea taken back can be taken again. */
  function setAdded(index, ids, added) {
    setMessages((prev) =>
      prev.map((m, i) => {
        if (i !== index) return m
        return { ...m, added: added ? [...new Set([...m.added, ...ids])] : m.added.filter((n) => !ids.includes(n)) }
      }),
    )
  }

  /** Add one idea, or several (Add all). Each becomes a real task only here, on a
      tap, reported and undoable like any other change. */
  async function addIdeas(index, which) {
    const target = messages[index]
    if (!target?.suggestions || busy) return
    const todo = which.filter((n) => !target.added.includes(n))
    if (todo.length === 0) return
    const items = todo.map((n) => target.suggestions[n])

    setBusy(true)
    try {
      const text = items.length === 1 ? `Added “${items[0].title}”.` : null
      const landed = await applyAndReport(items, rowsFor(items), 0, text, () => setAdded(index, todo, false))
      // Items land in order and a failure stops the loop, so the first `landed`.
      setAdded(index, todo.slice(0, landed), true)
    } finally {
      setBusy(false)
    }
  }

  const canSend = emailVerified && !busy && draft.trim().length > 0

  return (
    <div
      className="modal modal--sheet"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div ref={panelRef} className="modal__panel ai-chat" role="dialog" aria-modal="true" aria-label="Ask AI">
        <div className="modal__head">
          <h2 className="modal__title">Ask AI</h2>
          <div className="modal__head-actions">
            {messages.length > 0 && (
              <button type="button" className="ghost-button ghost-button--sm" onClick={startOver} disabled={busy}>
                New chat
              </button>
            )}
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
              <CloseIcon />
            </button>
          </div>
        </div>

        <div ref={scrollRef} className="ai-chat__scroll">
          {messages.length === 0 && (
            <div className="ai-chat__empty">
              <Mark large />
              <h3 className="ai-chat__greeting">{greetingFor(now.min, firstName)}</h3>
              {emailVerified ? (
                <p className="ai-chat__sub">
                  Ask me to add, move or clear tasks and events, to write in your journal, to explain how anything in
                  Cadence works — or for ideas when you're stuck. I'll check before deleting anything.
                </p>
              ) : (
                /* In place of the sentence above, and in a warning's clothes
                   rather than the same faint grey: nothing can be sent until
                   the address is confirmed, so this empty state is all there is
                   to see — the greyed box below is what it explains. */
                <VerifyNotice id={VERIFY_NOTICE_ID}>
                  Confirm your email address to use AI — the link is in the email we sent when you signed up.
                </VerifyNotice>
              )}
              <ul className="ai-chat__suggestions" aria-label="Examples">
                {SUGGESTIONS.map((text) => (
                  <li key={text}>
                    <button
                      type="button"
                      className="filter-chip"
                      onClick={() => pickSuggestion(text)}
                      disabled={!emailVerified}
                    >
                      {text}
                    </button>
                  </li>
                ))}
              </ul>
              <p className="field__hint ai-chat__disclosure">{AI_DISCLOSURE}</p>
            </div>
          )}

          {/* Always present, so a screen reader is already listening when the
              first message lands. */}
          <div className="ai-chat__transcript" role="log" aria-live="polite">
            {messages.map((m, i) =>
              m.role === 'user' ? (
                // Index as key is safe here: this list only ever appends, in
                // order, for the lifetime of one modal instance — nothing is
                // ever inserted, removed, or reordered.
                // eslint-disable-next-line react/no-array-index-key
                <div key={i} className="ai-chat__turn ai-chat__turn--user">
                  <p className="ai-chat__bubble">{m.content}</p>
                </div>
              ) : (
                // eslint-disable-next-line react/no-array-index-key
                <div key={i} className="ai-chat__turn ai-chat__turn--assistant">
                  <Mark />
                  <div className="ai-chat__body">
                    <p className="ai-chat__text">{m.content}</p>
                    {m.rows?.length > 0 && !m.suggestions && <ChangeList rows={m.rows} undone={m.undone} />}
                    {m.summary && <SummaryPanel summary={m.summary} />}
                    {m.suggestions && (
                      <>
                        <ChangeList
                          rows={m.rows}
                          idea={{ added: m.added, disabled: busy, onAdd: (n) => addIdeas(i, [n]) }}
                        />
                        {m.suggestions.length - m.added.length >= 2 && (
                          <button
                            type="button"
                            className="ghost-button ghost-button--sm"
                            onClick={() => addIdeas(i, m.suggestions.map((_, n) => n))}
                            disabled={busy}
                          >
                            {m.added.length === 0 ? 'Add all' : 'Add the rest'}
                          </button>
                        )}
                      </>
                    )}
                    {m.failed && !m.retried && i === messages.length - 1 && (
                      <button
                        type="button"
                        className="ghost-button ghost-button--sm"
                        onClick={() => retry(i)}
                        disabled={busy || !emailVerified}
                      >
                        Try again
                      </button>
                    )}
                    {skippedNote(m.skipped) && <p className="ai-chat__skipped">{skippedNote(m.skipped)}</p>}
                    {m.pending &&
                      (m.resolved ? null : (
                        <span className="ai-chat__confirm">
                          <button
                            type="button"
                            className="danger-button danger-button--sm"
                            onClick={() => resolvePending(i, true)}
                            disabled={busy}
                          >
                            Remove
                          </button>
                          <button
                            type="button"
                            className="ghost-button ghost-button--sm"
                            onClick={() => resolvePending(i, false)}
                            disabled={busy}
                          >
                            Keep
                          </button>
                        </span>
                      ))}
                    {m.undo &&
                      (m.undone ? (
                        <p className="ai-chat__undone">Undone.</p>
                      ) : (
                        <button
                          type="button"
                          className="ghost-button ghost-button--sm ai-chat__undo"
                          onClick={() => undoMessage(i)}
                          disabled={m.undoing}
                        >
                          Undo
                        </button>
                      ))}
                  </div>
                </div>
              ),
            )}
            {busy && (
              <div className="ai-chat__turn ai-chat__turn--assistant" role="status">
                <Mark />
                <span className="ai-chat__typing" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="visually-hidden">Thinking…</span>
              </div>
            )}
          </div>
        </div>

        {/* The one place to write: no label (the placeholder and the heading
            above already say what it is), no footer. Closing is the head's
            ×, not a second button down here. */}
        <form className="ai-chat__composer" onSubmit={send}>
          <div className="ai-chat__box">
            <textarea
              ref={inputRef}
              className="ai-chat__input"
              rows={1}
              value={draft}
              maxLength={MAX_MESSAGE_CHARS}
              disabled={!emailVerified}
              aria-describedby={emailVerified ? undefined : VERIFY_NOTICE_ID}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends, Shift+Enter still writes a newline — the
                // usual chat-box convention, and the one place in this app
                // a textarea's Enter key means something other than a line
                // break.
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send(e)
                }
              }}
              placeholder={
                !emailVerified
                  ? 'Confirm your email address first'
                  : messages.length === 0
                    ? 'Ask about your day…'
                    : 'Reply…'
              }
              aria-label="Message"
            />
            <button type="submit" className="ai-chat__send" aria-label="Send" disabled={!canSend}>
              <ArrowUpIcon />
            </button>
          </div>
          {/* Only near the limit: a counter on every message is noise, but a
              box that silently stops taking text is worse. */}
          {draft.length > MAX_MESSAGE_CHARS - COUNT_FROM && (
            <p className="ai-chat__count" role="status">
              {plural(MAX_MESSAGE_CHARS - draft.length, 'character')} left
            </p>
          )}
        </form>
      </div>
    </div>
  )
}
