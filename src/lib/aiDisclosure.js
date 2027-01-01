/* Said wherever AI is offered, so nobody has to find it in a privacy page: what
   leaves the device when an AI feature runs, and who sees it. The routes are
   in api/ (suggest-tag, parse-task, enrich-task, plan-day, ai-schedule,
   note-tasks).

   The Journal is where the text someone WROTE can leave the device, in two
   places, both said where they happen: "Plan it" sends the note's lines (or
   the selected ones) — never its images or drawings — only when pressed, to
   note-tasks; and Ask AI sends journal titles, short excerpts and plain-text
   outlines of the most recent notes with each chat turn, so it can answer
   from and append to them — likewise never images or drawings. */
export const AI_DISCLOSURE =
  'AI features send task and event titles (and, in Ask AI, your messages, the first word of your name, your upcoming events’ titles, times and tags — never their notes — and your journal notes’ titles, short excerpts and plain-text outlines of recent notes, never images or drawings) to Google Gemini. In the Journal, pressing Plan it also sends that note’s text (or your selection) — never its images or drawings. A report’s advice pass also sends a digest of the period’s totals computed on your device from that same data. On its free tier, Google may use what it is sent to improve its products.'

/** The shorter line for the Plan it button's tooltip and panel: just the Journal's
    part, where the person is deciding whether to press it. */
export const NOTE_AI_DISCLOSURE =
  'With AI, Plan it sends this note’s text (or your selection) to Google Gemini — never images or drawings.'
