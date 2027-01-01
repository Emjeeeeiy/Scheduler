/* Journal notes — the shapes, limits and pure helpers behind the Journal page.
 *
 * Everything that crosses the Firestore boundary is normalized here, for the
 * same reason normalize.js does it for tasks: a half-written or hand-edited
 * document must never blank out the list, and a note body from a newer build
 * must never be silently rewritten by an older one. The editor itself (TipTap)
 * lives in the web app; this file only knows about plain data.
 *
 * A note is two documents. The metadata (title, excerpt, paper, flags) is small
 * and listened to as a collection, which is what keeps the list light. The body
 * is a ProseMirror document stored as ONE JSON string and read only for the
 * note that is open. A string rather than a nested map because Firestore
 * rejects arrays directly inside arrays and caps nesting at twenty levels —
 * a rich-text tree (lists in lists, tables) hits both — and because a string
 * has an exact byte size to budget against before a write is attempted.
 */

import { formatFullDayLabel, isValidKey, minToLabel } from './date.js'

export const SCHEMA_VERSION = 1

export const TITLE_MAX = 200
export const EXCERPT_MAX = 1000

/* Firestore refuses a document over 1 MiB. The body doc is the JSON string plus
   a few small fields, so these leave a wide margin: past SOFT the editor warns,
   past HARD it refuses to save and keeps the text on screen instead of
   truncating it. */
export const BODY_SOFT_LIMIT = 750_000
export const BODY_HARD_LIMIT = 950_000

/* Images in a note are stored inside the note, as raster data URIs, and never
   as a remote URL: honouring `<img src="https://…">` would make opening a note
   fetch from someone else's server — a tracking pixel, or a picture that
   changes after it was saved. The editor refuses anything else when HTML is
   pasted (src/components/journal/extensions/image.js); stripRemoteImages
   below applies the same rule to a body loaded from storage or a backup file,
   which reaches the editor as JSON and never passes through that check. */
const DATA_IMAGE = /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/

export const isDataImage = (src) => typeof src === 'string' && DATA_IMAGE.test(src)

/** A fresh object every call — a shared constant would let one note's editor
    mutate the starting point of the next. */
export function emptyDoc() {
  return { type: 'doc', content: [{ type: 'paragraph' }] }
}

/* ---------------------------------------------------------------- paper -- */

export const PAPER_PATTERNS = [
  'plain',
  'lined',
  'dots',
  'grid',
  'graph',
  'isodots',
  'isogrid',
  'hex',
  'cross',
  'staff',
  'handwriting',
  'cornell',
]

export const PAPER_SPACING = { min: 12, max: 64, default: 24 }
export const PAPER_WEIGHTS = [1, 1.5, 2]
export const MARGIN_STYLES = ['none', 'single', 'double']
export const OPACITY_RANGE = { min: 0.1, max: 1 }

/** Dots on the theme's own paper: the same quiet motif as the app shell, and
    the one that follows light/dark without the note ever storing a colour. */
export function defaultPaper() {
  return {
    pattern: 'dots',
    paperColor: 'theme',
    patternColor: 'auto',
    patternOpacity: 1,
    spacing: PAPER_SPACING.default,
    weight: 1,
    margin: 'none',
    marginColor: 'auto',
    snap: false,
  }
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

/** '#abc' / '#AABBCC' -> '#aabbcc', or null for anything that is not a colour.
    Only hex is ever stored: it is what <input type="color"> speaks, and it
    can be injected into a style attribute without escaping concerns. */
export function normalizeHex(value) {
  if (typeof value !== 'string') return null
  const v = value.trim().toLowerCase()
  if (!HEX.test(v)) return null
  return v.length === 4 ? `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}` : v
}

const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi)

function closest(options, value) {
  return options.reduce((best, option) =>
    Math.abs(option - value) < Math.abs(best - value) ? option : best,
  )
}

/** `fallback` is what a missing or invalid field becomes — the account's
    default paper when one is set, the built-in default otherwise. */
export function normalizePaper(raw, fallback = defaultPaper()) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const margin =
    source.margin === true
      ? 'single'
      : source.margin === false
        ? 'none'
        : MARGIN_STYLES.includes(source.margin)
          ? source.margin
          : fallback.margin
  return {
    pattern: PAPER_PATTERNS.includes(source.pattern) ? source.pattern : fallback.pattern,
    paperColor:
      source.paperColor === 'theme'
        ? 'theme'
        : (normalizeHex(source.paperColor) ?? fallback.paperColor),
    patternColor:
      source.patternColor === 'auto'
        ? 'auto'
        : (normalizeHex(source.patternColor) ?? fallback.patternColor),
    patternOpacity: Number.isFinite(source.patternOpacity)
      ? clamp(source.patternOpacity, OPACITY_RANGE.min, OPACITY_RANGE.max)
      : fallback.patternOpacity,
    spacing: Number.isFinite(source.spacing)
      ? clamp(Math.round(source.spacing), PAPER_SPACING.min, PAPER_SPACING.max)
      : fallback.spacing,
    weight: Number.isFinite(source.weight) ? closest(PAPER_WEIGHTS, source.weight) : fallback.weight,
    margin,
    marginColor:
      source.marginColor === 'auto'
        ? 'auto'
        : (normalizeHex(source.marginColor) ?? fallback.marginColor),
    snap: typeof source.snap === 'boolean' ? source.snap : fallback.snap,
  }
}

/* ---------------------------------------------------------------- notes -- */

const finiteOr = (value, fallback) => (Number.isFinite(value) ? value : fallback)

export function normalizeNote(id, raw, fallbackPaper) {
  const createdAt = finiteOr(raw?.createdAt, 0)
  return {
    id,
    title: typeof raw?.title === 'string' ? raw.title.slice(0, TITLE_MAX) : '',
    excerpt: typeof raw?.excerpt === 'string' ? raw.excerpt.slice(0, EXCERPT_MAX) : '',
    dayKey: isValidKey(raw?.dayKey) ? raw.dayKey : null,
    pinned: raw?.pinned === true,
    hasDrawing: raw?.hasDrawing === true,
    bytes: Math.max(0, finiteOr(raw?.bytes, 0)),
    paper: normalizePaper(raw?.paper, fallbackPaper),
    createdAt,
    updatedAt: finiteOr(raw?.updatedAt, createdAt),
    deletedAt: Number.isFinite(raw?.deletedAt) ? raw.deletedAt : null,
  }
}

/** What the list and the editor header call a note. An empty title is a normal
    state (a note starts that way), not an error. */
export function noteDisplayTitle(note) {
  return note.title.trim() || 'Untitled'
}

/** Pinned first, then most recently edited, then id so two notes saved in the
    same millisecond keep a stable order between renders. */
export function sortNotes(notes) {
  return [...notes].sort(
    (a, b) =>
      Number(b.pinned) - Number(a.pinned) ||
      b.updatedAt - a.updatedAt ||
      a.id.localeCompare(b.id),
  )
}

/** Title or excerpt contains every word of the query, in any order. */
export function matchesQuery(note, query) {
  const words = String(query ?? '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return true
  const haystack = `${note.title} ${note.excerpt}`.toLowerCase()
  return words.every((word) => haystack.includes(word))
}

/** The live (not trashed) note that was created for `dayKey`, if any — what the
    "Today" button opens instead of making a second note for the same day. */
export function findNoteForDay(notes, dayKey) {
  return notes.find((note) => note.dayKey === dayKey && note.deletedAt === null) ?? null
}

/** Every day that has a live note, mapped to the note findNoteForDay would open
    for it — the first one in `notes` order, so the calendar's mark and the
    Journal can never disagree about which note a day means. Two notes for one
    day (an import, or two devices pressing Today offline) are harmless: the
    other one is still in the list, just not the day's. Pass the list sorted
    (sortNotes) for "first" to mean pinned, then most recently edited. */
export function notesByDay(notes) {
  const byDay = new Map()
  for (const note of notes) {
    if (note.deletedAt !== null || !isValidKey(note.dayKey) || byDay.has(note.dayKey)) continue
    byDay.set(note.dayKey, note)
  }
  return byDay
}

/** What a new note for a day starts as. The title is only a starting label —
    renaming the note never unlinks it, because the day is `dayKey`. */
export function dayNoteDraft(dayKey) {
  return { title: formatFullDayLabel(dayKey), dayKey }
}

/** The day a note's plan lands on: the note's own day if it is today or later,
    otherwise today. A plan never goes into the past, and a note with no day
    (or one for a day long gone) plans onto today. */
export function planningDay(dayKey, today) {
  return isValidKey(dayKey) && dayKey >= today ? dayKey : today
}

/* ----------------------------------------------------------------- body -- */

function isDocShape(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    value.type === 'doc' &&
    (value.content === undefined || Array.isArray(value.content))
  )
}

/** The body document as stored -> something the editor can be started from.
    `valid` is false for a body that exists but cannot be read as a document,
    and `supported` is false for one written by a newer build. In both cases the
    editor opens read-only and never autosaves, so the stored text is not
    replaced by an empty or partial version of itself. A body doc that simply
    does not exist yet is valid and empty. */
export function normalizeNoteBody(raw) {
  const schemaVersion = Number.isInteger(raw?.schemaVersion) ? raw.schemaVersion : SCHEMA_VERSION
  let json = typeof raw?.json === 'string' ? raw.json : ''
  let doc = null
  if (json) {
    try {
      const parsed = JSON.parse(json)
      if (isDocShape(parsed)) doc = parsed
    } catch {
      /* falls through to valid: false */
    }
  }
  if (doc) {
    // Only re-serialized when something was actually removed, so an ordinary
    // note's stored string is passed through untouched.
    const safe = stripRemoteImages(doc)
    if (safe.stripped > 0) {
      doc = safe.doc
      json = JSON.stringify(doc)
    }
  }
  return {
    json,
    doc: doc ?? emptyDoc(),
    valid: json === '' || doc !== null,
    supported: schemaVersion <= SCHEMA_VERSION,
    schemaVersion,
    updatedAt: finiteOr(raw?.updatedAt, 0),
  }
}

/* Nodes that end a line of prose — a space is added after each so "one" and
   "two" in separate paragraphs never read as "onetwo" in the excerpt. */
const BLOCK_NODES = new Set([
  'paragraph',
  'heading',
  'blockquote',
  'codeBlock',
  'listItem',
  'taskItem',
  'tableRow',
  'tableCell',
  'tableHeader',
  'horizontalRule',
])
const MAX_DEPTH = 64

/** The document without any image whose `src` is not a raster data URI (see
    isDataImage). Never mutates its input. `stripped` counts what was removed;
    a subtree deeper than MAX_DEPTH is dropped too (no real note nests that
    deep), so nothing below it goes unchecked. */
export function stripRemoteImages(doc) {
  let stripped = 0

  function clean(node, depth) {
    if (!node || typeof node !== 'object' || !Array.isArray(node.content)) return node
    if (depth >= MAX_DEPTH) {
      stripped += 1
      return { ...node, content: [] }
    }
    const content = []
    for (const child of node.content) {
      if (child?.type === 'image' && !isDataImage(child?.attrs?.src)) {
        stripped += 1
        continue
      }
      content.push(clean(child, depth + 1))
    }
    return { ...node, content }
  }

  const cleaned = clean(doc, 0)
  return { doc: stripped > 0 ? cleaned : doc, stripped }
}

/** One pass over the document: the plain-text excerpt the list shows and
    searches, and whether it holds a drawing or an image. Drawings and images
    contribute no text. A depth cap keeps a pathological document from
    overflowing the stack. */
export function summarizeDoc(doc, { limit = EXCERPT_MAX } = {}) {
  let text = ''
  let hasDrawing = false
  let hasImage = false
  // Stop building the string once it is comfortably past the limit; the walk
  // continues only to find drawings and images.
  const room = limit * 2

  function walk(node, depth) {
    if (!node || typeof node !== 'object' || depth > MAX_DEPTH) return
    if (node.type === 'drawing') {
      hasDrawing = true
      return
    }
    if (node.type === 'image') {
      hasImage = true
      return
    }
    if (node.type === 'text') {
      if (typeof node.text === 'string' && text.length < room) text += node.text
      return
    }
    if (node.type === 'hardBreak') {
      if (text.length < room) text += ' '
      return
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) walk(child, depth + 1)
    }
    if (BLOCK_NODES.has(node.type) && text.length < room) text += ' '
  }

  walk(doc, 0)
  return {
    excerpt: text.replace(/\s+/g, ' ').trim().slice(0, limit),
    hasDrawing,
    hasImage,
  }
}

export function plainTextOf(doc, limit = EXCERPT_MAX) {
  return summarizeDoc(doc, { limit }).excerpt
}

/* ------------------------------------------------------------- planning -- */

/** How much of a note "Plan it" will ever send for reading. The server caps its
    input at the same figure (api/_lib/aiInput.js, CAPS.noteText) — this is the
    client keeping to it, cut at a line so the last thing read is never half a
    sentence. */
export const OUTLINE_MAX = 8000

const OUTLINE_SKIP = new Set(['drawing', 'image'])

const squash = (text) => text.replace(/\s+/g, ' ').trim()

/** The text of an inline run (a paragraph or heading), as one line. Drawings and
    images contribute nothing. */
function inlineText(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > MAX_DEPTH || OUTLINE_SKIP.has(node.type)) return ''
  if (node.type === 'text') return typeof node.text === 'string' ? node.text : ''
  if (node.type === 'hardBreak') return ' '
  if (!Array.isArray(node.content)) return ''
  return node.content.map((child) => inlineText(child, depth + 1)).join('')
}

/** A note as [{ kind, text }] in reading order: 'text' (a paragraph or heading),
    'item' (a bullet or numbered item) and 'todo' (an UNCHECKED checklist item).
    A checked item's own line is left out — it is done, not a thing to plan — but
    anything nested under it is still read, since an unchecked item inside a
    ticked one is still open. Drawings and images are skipped. */
function outlineEntries(doc) {
  const entries = []

  function walk(node, depth) {
    if (!node || typeof node !== 'object' || depth > MAX_DEPTH || OUTLINE_SKIP.has(node.type)) return
    const children = Array.isArray(node.content) ? node.content : []

    if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'codeBlock') {
      const text = squash(inlineText(node))
      if (text) entries.push({ kind: 'text', text })
      return
    }

    if (node.type === 'listItem' || node.type === 'taskItem') {
      // "paragraph block*": the first paragraph is the item's own line, whatever
      // follows it (a nested list) is read in turn.
      const [first, ...rest] = children
      const hasOwn = first?.type === 'paragraph'
      const text = hasOwn ? squash(inlineText(first)) : ''
      if (text && !(node.type === 'taskItem' && node.attrs?.checked === true)) {
        entries.push({ kind: node.type === 'taskItem' ? 'todo' : 'item', text })
      }
      for (const child of hasOwn ? rest : children) walk(child, depth + 1)
      return
    }

    // doc, lists, quotes, tables, rows and cells: just look inside.
    for (const child of children) walk(child, depth + 1)
  }

  walk(doc, 0)
  return entries
}

/** What "Plan it" reads: the note as plain lines — `- ` before a bullet, `[ ] `
    before an unchecked checklist item — so the structure the writer used (which
    of these is a to-do) survives, where plainTextOf would flatten it to one
    run. Cut at a line before `limit`; a single line longer than that is cut
    itself, rather than sending nothing. */
export function noteOutline(doc, limit = OUTLINE_MAX) {
  const lines = []
  let size = 0
  for (const { kind, text } of outlineEntries(doc)) {
    const line = kind === 'todo' ? `[ ] ${text}` : kind === 'item' ? `- ${text}` : text
    const cost = line.length + (lines.length > 0 ? 1 : 0)
    if (size + cost > limit) {
      if (lines.length === 0) lines.push(line.slice(0, limit))
      break
    }
    lines.push(line)
    size += cost
  }
  return lines.join('\n')
}

/** The unchecked checklist items, as plain text, in order — what "Plan it" can
    propose with no network at all, because the writer already made them a list. */
export function uncheckedTaskLines(doc) {
  return outlineEntries(doc)
    .filter((entry) => entry.kind === 'todo')
    .map((entry) => entry.text)
}

/** A day's items as note content, for "Copy the day into the note": the events
    as a bullet list, then the tasks as a checklist (ticked if done). Blocks, not
    a document, so they can be inserted at the cursor. A timed item reads
    `9:00 AM — Title`; an all-day one is just its title.

    The em dash is deliberate and so is the plain title: these lines are
    checklist items, and "Plan it" reads checklists. `9:00 AM — Stand-up` parses
    back to the title "Stand-up" at 9:00, which matches the task already on the
    day and is held back as a duplicate; any other separator, or a bracketed time,
    leaves stray punctuation in the title and would propose it all over again.
    Empty when the day has nothing. */
export function dayCopyContent({ tasks = [], events = [] } = {}) {
  const line = (item) => {
    const title = String(item?.title ?? '').trim() || 'Untitled'
    return Number.isFinite(item?.startMin) ? `${minToLabel(item.startMin)} — ${title}` : title
  }
  const paragraph = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })

  const blocks = []
  if (events.length > 0) {
    blocks.push({
      type: 'bulletList',
      content: events.map((event) => ({ type: 'listItem', content: [paragraph(line(event))] })),
    })
  }
  if (tasks.length > 0) {
    blocks.push({
      type: 'taskList',
      content: tasks.map((task) => ({
        type: 'taskItem',
        attrs: { checked: task.done === true },
        content: [paragraph(line(task))],
      })),
    })
  }
  return blocks
}

/* ------------------------------------------------------- AI-written blocks -- */

/* The blocks Ask AI writes into a note, as plain data — the wire shape
   between the model (sanitized server-side in api/ai-schedule.js) and the
   editor's document tree. A block is `{ type, text }` where type is
   'heading' | 'paragraph' | 'bullet' | 'todo'; anything else, or an empty
   text, is skipped here as well as upstream, so a malformed block can never
   become an invalid node. Consecutive bullets/todos group into one list,
   the shape the editor itself writes. */
function blocksToNodes(blocks) {
  const nodes = []
  const paragraphOf = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const text = typeof block?.text === 'string' ? block.text.trim() : ''
    if (!text) continue
    if (block.type === 'heading') {
      nodes.push({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] })
    } else if (block.type === 'bullet' || block.type === 'todo') {
      const listType = block.type === 'todo' ? 'taskList' : 'bulletList'
      const itemType = block.type === 'todo' ? 'taskItem' : 'listItem'
      const item = { type: itemType, content: [paragraphOf(text)] }
      if (block.type === 'todo') item.attrs = { checked: false }
      const last = nodes[nodes.length - 1]
      if (last?.type === listType) last.content.push(item)
      else nodes.push({ type: listType, content: [item] })
    } else if (block.type === 'paragraph') {
      nodes.push(paragraphOf(text))
    }
    // Any other type is skipped: an unknown block must never become a
    // paragraph by fallthrough.
  }
  return nodes
}

/** A whole new note's document from AI blocks — an empty doc when nothing
    usable came back, never a malformed one. */
export function docFromBlocks(blocks) {
  const content = blocksToNodes(blocks)
  return content.length ? { type: 'doc', content } : emptyDoc()
}

/** An existing document with AI blocks appended — the only edit Ask AI makes
    to a note it did not write (v1). A document still holding just its empty
    starting paragraph has that replaced rather than appended after, so a
    note created moments ago doesn't open on a blank first line. Returns the
    original document untouched when there is nothing to append. */
export function appendBlocksToDoc(doc, blocks) {
  const nodes = blocksToNodes(blocks)
  if (!nodes.length) return doc
  const existing = Array.isArray(doc?.content) ? doc.content : []
  const isEmptyStart =
    existing.length === 1 &&
    existing[0]?.type === 'paragraph' &&
    !(Array.isArray(existing[0].content) && existing[0].content.length)
  return { type: 'doc', content: [...(isEmptyStart ? [] : existing), ...nodes] }
}

const encoder = typeof TextEncoder === 'undefined' ? null : new TextEncoder()

/** UTF-8 size — what Firestore actually counts, not the string's length. */
export function bodyBytes(json) {
  if (typeof json !== 'string') return 0
  return encoder ? encoder.encode(json).length : json.length
}

/** 'ok' | 'warn' (getting large) | 'full' (refuse the save). */
export function bodyLimitState(bytes) {
  if (bytes > BODY_HARD_LIMIT) return 'full'
  if (bytes > BODY_SOFT_LIMIT) return 'warn'
  return 'ok'
}

/* --------------------------------------------------------------- backup -- */

/** The most notes one import will take. A file claiming more than this is not a
    backup of a notebook; it is a mistake or an attack on the write quota. */
export const MAX_IMPORT_NOTES = 500

/** A note as it goes into a JSON backup: what is the writer's, nothing that is
    the database's. Ids, the excerpt, the size and the drawing flag are all
    rebuilt from the body on import, so they are left out rather than trusted.
    `body` is the stored JSON string exactly as it was — even one that does not
    parse is kept, so a backup never loses text it could not read. */
export function noteToBackup(note, body) {
  return {
    title: note.title,
    dayKey: note.dayKey,
    pinned: note.pinned,
    paper: note.paper,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    deletedAt: note.deletedAt,
    schemaVersion: body.schemaVersion,
    body: body.json,
  }
}

/** One note out of a backup file -> what to write, or why it cannot be. The
    file is untrusted input (hand-edited, truncated, from another build), so it
    gets the same treatment a Firestore snapshot gets: the metadata is
    normalized, and the body must parse as a document, be one this build
    understands, and fit under the size limit — a note that does not is skipped
    and counted, never written half-valid. A note with no body at all is an empty
    note. */
export function noteFromBackup(raw, stamp) {
  if (!raw || typeof raw !== 'object') return { error: 'unreadable' }
  // A body that is there but not a string would normalize to "empty" — a note
  // that imports fine and has quietly lost its text. Refuse it instead.
  if (raw.body !== undefined && raw.body !== null && typeof raw.body !== 'string') return { error: 'unreadable' }
  const body = normalizeNoteBody({ json: raw.body, schemaVersion: raw.schemaVersion })
  if (!body.valid) return { error: 'unreadable' }
  if (!body.supported) return { error: 'newer' }
  const json = body.json || JSON.stringify(emptyDoc())
  const bytes = bodyBytes(json)
  if (bodyLimitState(bytes) === 'full') return { error: 'too-large' }

  const { id: _id, ...note } = normalizeNote('imported', raw)
  const { excerpt, hasDrawing } = summarizeDoc(body.doc)
  return {
    meta: {
      ...note,
      excerpt,
      hasDrawing,
      bytes,
      createdAt: note.createdAt || stamp,
      updatedAt: note.updatedAt || stamp,
    },
    json,
    schemaVersion: SCHEMA_VERSION,
  }
}
