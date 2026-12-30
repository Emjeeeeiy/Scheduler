import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { firebaseReady, missingConfigKeys } from './firebase.js'
import { AuthProvider, useAuth } from './state/AuthContext.jsx'
import { ScheduleProvider, useSchedule } from './state/ScheduleContext.jsx'
import { ToastProvider, useToast } from './state/ToastContext.jsx'
import { SettingsProvider, useSettings } from './state/SettingsContext.jsx'
import { ThemeProvider } from './state/ThemeContext.jsx'
import { DayNotesProvider } from './state/DayNotesContext.jsx'
import { usePersistentState } from './lib/usePersistentState.js'
import { ROUTES, routeFromPath } from './lib/appPath.js'
import { BACK_RANK, useBackLayer } from './lib/useBackLayer.js'
import { useLiveFavicon } from './lib/liveFavicon.js'
import { useReminderSync } from './lib/useReminderSync.js'
import { hadSession, lastView, LAST_VIEW_KEY } from './lib/sessionHint.js'
import {
  addDays,
  durationLabel,
  formatMonthLabel,
  formatWeekLabel,
  isValidKey,
  minToShortLabel,
  relativeDayLabel,
  shiftMonth,
  todayKey,
} from '@cadence/shared/date.js'
import { parseQuickAdd } from '@cadence/shared/parseQuickAdd.js'
import { parseTaskAi } from './lib/aiClient.js'
import { SetupNotice } from './components/shell/SetupNotice.jsx'
import { NotFound } from './components/shell/NotFound.jsx'
import { VerifyEmailBanner } from './components/shell/VerifyEmailBanner.jsx'
import { LoginPage } from './components/auth/LoginPage.jsx'
import { RegisterPage } from './components/auth/RegisterPage.jsx'
import { Landing } from './components/landing/Landing.jsx'
import { InstallPage } from './components/landing/InstallPage.jsx'
import { Dashboard } from './components/views/Dashboard.jsx'
import { TodayView } from './components/views/TodayView.jsx'
import { TodoModal } from './components/calendar/TodoModal.jsx'
import { WeekGrid } from './components/views/WeekGrid.jsx'
import { MonthCalendar } from './components/views/MonthCalendar.jsx'
import { ReviewView } from './components/views/ReviewView.jsx'
import { FocusMode } from './components/views/FocusMode.jsx'
import { TaskEditor } from './components/editors/TaskEditor.jsx'
import { EventEditor } from './components/editors/EventEditor.jsx'
import { ItemDetail } from './components/editors/ItemDetail.jsx'
import { DEFAULT_SETTINGS_SECTION, isSettingsSection } from './components/settings/sections.js'
import { ItemManager } from './components/editors/ItemManager.jsx'
import { NotificationBell } from './components/shell/NotificationBell.jsx'
import { AccountMenu } from './components/shell/AccountMenu.jsx'
import { CreateSheet } from './components/shell/CreateSheet.jsx'
import { ToastStack } from './components/shell/ToastStack.jsx'
import { ErrorBoundary } from './components/shell/ErrorBoundary.jsx'
import { SettingsView } from './components/views/SettingsView.jsx'
import { CommandPalette } from './components/shell/CommandPalette.jsx'
import { AiChatModal } from './components/shell/AiChatModal.jsx'
import { SeriesScopeProvider } from './components/shell/SeriesScopeDialog.jsx'
import { AgendaModal } from './components/calendar/AgendaModal.jsx'
import { SessionSkeleton } from './components/shell/SessionSkeleton.jsx'
import { ViewSkeleton } from './components/shell/ViewSkeleton.jsx'
import {
  BulbIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  DashboardIcon,
  DayIcon,
  FocusIcon,
  InboxIcon,
  JournalIcon,
  ListIcon,
  LogOutIcon,
  MonthIcon,
  PlusIcon,
  RepeatIcon,
  SearchIcon,
  SettingsIcon,
  SpanIcon,
  TagIcon,
  TrendIcon,
  WarningIcon,
  WeekIcon,
} from './components/icons.jsx'
/* Split from one 4,500+ line app.css into per-area files, in the exact order
   the original file's sections appeared — cascade order still matters (see
   the note in WeekGrid.jsx about a ≤900px override needing to come after an
   earlier one at equal specificity), so these have to stay in this sequence,
   not alphabetical or by import convenience. */
import './styles/shell.css'
import './styles/auth.css'
import './styles/landing.css'
import './styles/dashboard.css'
import './styles/focus.css'
import './styles/calendar.css'
import './styles/modals.css'
import './styles/toggles-responsive.css'
import './styles/icon-motion.css'
import './styles/chart-motion.css'
import './styles/calendar-dnd.css'
import './styles/review.css'
import './styles/not-found.css'

/* The Journal is its own chunk: the rich-text editor is by far the heaviest
   thing in the app, and most visits never open it. `loadJournal` is shared so
   the idle prefetch below and the lazy import resolve to the very same module. */
const loadJournal = () =>
  import('./components/views/JournalView.jsx').then((module) => ({ default: module.JournalView }))
let JournalView = lazy(loadJournal)

/* React.lazy remembers a failed import for good, so a plain re-render would fail
   the same way. A fresh lazy() makes the next attempt actually ask the network. */
const retryJournal = () => {
  JournalView = lazy(loadJournal)
}

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', Icon: DashboardIcon },
  { id: 'schedule', label: 'Schedule', Icon: MonthIcon },
  { id: 'focus', label: 'Focus', Icon: FocusIcon },
  { id: 'journal', label: 'Journal', Icon: JournalIcon },
]

/** The schedule page's four sub-views, and the tab shown for each. */
/* Words only: four short labels need no pictograms to be told apart, and an icon
   on each made the one bordered control in the header the busiest thing in it. */
const SCHEDULE_TABS = [
  { id: 'today', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'review', label: 'Review' },
]
const SCHEDULE_VIEWS = SCHEDULE_TABS.map((tab) => tab.id)

/** Whether `value` names a page the shell can actually render. The same
    predicate decides what `?view=` in a manifest shortcut is allowed to ask
    for, what a remembered page is allowed to revive, and — by living in one
    place — keeps those two from drifting apart. Note that 'schedule' is a nav
    entry but never a view id: the sidebar routes it to whichever of Day/Week/
    Month/Review is already open. */
const isViewId = (value) =>
  value === 'dashboard' ||
  value === 'focus' ||
  value === 'journal' ||
  value === 'settings' ||
  SCHEDULE_VIEWS.includes(value)

/** How many matching tasks (and, separately, events) the palette's search
    offers. A cap rather than a scroll: past a handful, refining the query is
    faster than reading further down a list. */
const SEARCH_LIMIT = 6

/** How many drill-downs Back remembers. Far more than anyone chains by hand; the
    cap only stops a pathological loop (Day ⇄ Month, over and over) growing it. */
const TRAIL_LIMIT = 20

/* Which surface this address names, read once at import like `launch`
 * below. There is still no router — `/` is the landing, `/login` and
 * `/register` the auth pages, `/app` the signed-in shell, and anything
 * else the 404 — but Vercel rewrites every unknown path to index.html
 * (vercel.json), so without this check a mistyped or stale link would
 * silently open the landing and never say it was wrong. Only the pathname
 * is judged: `?view=` and `?new=` are launch parameters, not addresses. */
const currentRoute =
  typeof window !== 'undefined' ? routeFromPath(window.location.pathname) : ROUTES.LANDING
const missingPath =
  currentRoute === ROUTES.NOT_FOUND && typeof window !== 'undefined'
    ? window.location.pathname
    : null

/* How the app was launched, read once at import — on `/app` only. Links
 * minted before the app moved off `/` still carry `?view=` / `?new=` on
 * the root, and the landing's signed-in forward preserves that query
 * string into `/app`, where this reader picks it up; clearing it here, on
 * the landing, would delete the very parameters being forwarded.
 *
 * The manifest's home-screen shortcuts (see public/manifest.webmanifest)
 * land on a URL — `/app?new=task` — rather than in the app's own state.
 * These are launch parameters in the strictest sense: they cannot change
 * without a fresh load, which is exactly why this is read here and used to
 * seed useState directly rather than applied from an effect. An effect
 * would render once with the wrong view and then correct itself, and would
 * have to guard against re-running.
 *
 * The query string is cleared immediately, so a reload — or reopening a
 * closed tab — does not fire the same shortcut a second time. */
const launch = (() => {
  if (typeof window === 'undefined' || currentRoute !== ROUTES.APP) return {}
  const params = new URLSearchParams(window.location.search)
  const wants = params.get('new')
  const view = params.get('view')
  if (!wants && !view) return {}
  window.history.replaceState({}, '', window.location.pathname)
  return {
    create: wants === 'task' || wants === 'event' ? wants : null,
    view: isViewId(view) ? view : null,
  }
})()

/** The page a session opens on, and it is three different questions:
      1. An explicit request — the "Focus" home-screen shortcut (?view=). A
         deliberate instruction, so it beats anything remembered.
      2. A returning session — you were here, keep your place. Only ever
         reachable because noteSession(null) clears the key on sign-out, which
         is what separates a refresh from a fresh sign-in without having to ask
         the auth layer which of the two it was doing.
      3. Neither — open the door: the configured landing view.
    That third case is every genuine sign-in, which is how the landing view
    keeps doing its job without ever hijacking a refresh.
    Shared by the shell and by the gate's skeleton so they can't disagree: a
    skeleton that drew the landing view and then swapped to last session's page
    would be exactly the jump these exist to remove. */
function openingView(landingView) {
  return launch.view ?? rememberedView() ?? landingView
}

/** The remembered page, but only if it's still one we can render — a stored
    value can be from an older build, or edited by hand, and the alternative is
    a shell with no page in it. */
function rememberedView() {
  const stored = lastView()
  return isViewId(stored) ? stored : null
}

/** Which views carry a date cursor, and how far one arrow press moves it.
    Review shares Week's own step — a retrospective moves one week at a time,
    the same cursor Day/Week/Month already share rather than a second one. */
const DATE_NAV = {
  today: (key, n) => addDays(key, n),
  week: (key, n) => addDays(key, n * 7),
  month: (key, n) => shiftMonth(key, n),
  review: (key, n) => addDays(key, n * 7),
}

function AppShell() {
  const { loading, error, templates, tasks, events } = useSchedule()
  const { settings } = useSettings()
  const { push, pushError, dismiss } = useToast()
  // AI runs on our servers, which only serve a confirmed email address. The
  // palette says so on the entries that use it, instead of letting them fail.
  const { emailVerified } = useAuth()
  const shortcuts = settings.shortcuts
  // Keeps the server's reminder schedule current so push still arrives with the
  // app closed or signed out. A no-op until this device turns push on.
  useReminderSync()

  /* Fetch the Journal once the app has settled, so it opens at once — and opens
     at all offline, because the service worker caches a chunk the first time it
     is fetched. Left alone on Save-Data or while offline: on a metered
     connection the person should choose to spend it by opening the page. */
  useEffect(() => {
    if (!navigator.onLine || navigator.connection?.saveData) return undefined
    const schedule = window.requestIdleCallback ?? ((callback) => setTimeout(callback, 2500))
    const cancel = window.cancelIdleCallback ?? clearTimeout
    const handle = schedule(() => loadJournal().catch(() => {}), { timeout: 8000 })
    return () => cancel(handle)
  }, [])

  /* Which page you land on — see openingView above. Persisted rather than held
     in memory so that a refresh resumes here instead of bouncing to the
     dashboard; the persistence is a no-op on a genuine sign-in, because the
     key was cleared when the previous session ended. */
  const [view, setView] = usePersistentState(
    LAST_VIEW_KEY,
    openingView(settings.landingView),
    () => openingView(settings.landingView),
  )
  /* Keeping your place across a refresh is useful; being dropped on yesterday
     when you open the app the next morning is not. So a cursor restored from a
     previous session snaps forward — but that correction belongs to the
     *restore*, which is why it lives in `revive` and not in a derived value.
     Deriving it (`storedKey < todayKey() ? todayKey() : storedKey`) re-ran on
     every render and silently undid every backward step: the arrow wrote
     yesterday to storage, the next render clamped it straight back. That is
     why Previous did nothing in any view, and why Dashboard's "Go to" on an
     overdue day could never land on the day it named.

     isValidKey also stops a corrupt stored value reaching addDays and
     formatWeekLabel, which previously took whatever localStorage held. */
  const [focusKey, setFocusKey] = usePersistentState('cadence-app:focus', todayKey, (stored) =>
    isValidKey(stored) && stored >= todayKey() ? stored : todayKey(),
  )

  /* The phone's Back button (see lib/backStack.js), in two layers of the shell's
     own. From a tab other than the home one, Back goes home — the landing view,
     Dashboard unless chosen otherwise — and only from home does it leave the app;
     one stray Back must not close the app from a tab you merely tapped into.
     And a *drill-down* — a day opened from the month, a month from the mini
     calendar, a day's note from a calendar — remembers where it came from, so
     Back returns there rather than skipping to home.

     Switching tabs is not a drill-down: it is a move sideways, so it forgets the
     trail (`goTo`) and does not build one. Stepping the date with the arrows adds
     nothing either; they are the same place seen a day later. */
  const home = isViewId(settings.landingView) ? settings.landingView : 'dashboard'
  const [trail, setTrail] = useState([])
  // The ref is the source of truth inside a handler: two Back presses can land
  // before React has re-rendered, and each must see what the other did.
  const trailRef = useRef([])
  const commitTrail = useCallback((next) => {
    trailRef.current = next
    setTrail(next)
  }, [])

  /** A move sideways: to another tab or page. */
  const goTo = useCallback(
    (next) => {
      if (trailRef.current.length) commitTrail([])
      setView(next)
    },
    [commitTrail, setView],
  )

  /** A move into the detail of where you are: Back returns here. Without a `key`
      the date stays as it is (the Journal's day note). */
  const drill = useCallback(
    (next, key) => {
      const samePlace = next === view && (key === undefined || key === focusKey)
      if (!samePlace) {
        commitTrail([...trailRef.current, { view, focusKey }].slice(-TRAIL_LIMIT))
      }
      if (key !== undefined) setFocusKey(key)
      setView(next)
    },
    [view, focusKey, commitTrail, setFocusKey, setView],
  )

  const popTrail = useCallback(() => {
    const entry = trailRef.current[trailRef.current.length - 1]
    if (!entry) return false
    commitTrail(trailRef.current.slice(0, -1))
    setFocusKey(entry.focusKey)
    setView(entry.view)
    return true
  }, [commitTrail, setFocusKey, setView])

  /* The trail is keyed by its length so that each step back is its own layer and
     so its own history entry: one Back press, one step. The home layer sits
     below it (rank), so a drill-down always unwinds before home is offered. */
  useBackLayer(trail.length > 0 ? trail.length : null, popTrail, BACK_RANK.trail)
  useBackLayer(
    view !== home ? 'away' : null,
    () => {
      goTo(home)
      return true
    },
    BACK_RANK.tab,
  )
  /* Seeded straight from the launch parameters when the app was opened
     through a "New task"/"New event" shortcut — the same shape openCreate
     and openCreateEvent build below. */
  const [editor, setEditor] = useState(() => {
    if (launch.create === 'task') return { mode: 'create', kind: 'task', draft: { date: todayKey() } }
    if (launch.create === 'event') {
      return {
        mode: 'create',
        kind: 'event',
        draft: { startDate: todayKey(), endDate: todayKey() },
      }
    }
    return null
  })
  /* Which category of the Settings page is open, and — on a phone, where the
     page is a list of categories and then the chosen one's screen — whether that
     screen is showing. Persisted so a reload stays put, and held here, not inside
     the page, so the ways in can choose: "Settings" opens the list, while
     "Account" in the avatar menu and "Open Tags" in the palette name a category
     and go straight to its screen. (Beside a desktop's panel the second is moot.) */
  const [settingsSection, setSettingsSection] = usePersistentState(
    'cadence-app:settings-section',
    DEFAULT_SETTINGS_SECTION,
    (stored) => (isSettingsSection(stored) ? stored : DEFAULT_SETTINGS_SECTION),
  )
  const [settingsDetail, setSettingsDetail] = usePersistentState(
    'cadence-app:settings-detail',
    false,
    (stored) => stored === true,
  )
  const openSettings = useCallback(
    (section) => {
      const named = isSettingsSection(section)
      if (named) setSettingsSection(section)
      setSettingsDetail(named)
      goTo('settings')
    },
    [setSettingsSection, setSettingsDetail, goTo],
  )
  const [itemsOpen, setItemsOpen] = useState(false)
  const [todoOpen, setTodoOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  // Where the floating Ask AI button was when it opened the chat, so the
  // panel can expand out of it (AiChatModal's FLIP); cleared on close and
  // untouched by the palette/centre-+ entries, which open without it.
  const [aiOrigin, setAiOrigin] = useState(null)
  // The bottom bar's centre + (phones): the sheet of things to start.
  const [createOpen, setCreateOpen] = useState(false)
  // What the Journal should do the moment it is showing ('new' = start a note).
  const [journalIntent, setJournalIntent] = useState(null)
  // Bumped to retry a Journal chunk that failed to load (see retryJournal).
  const [journalAttempt, setJournalAttempt] = useState(0)
  // Which of the three "what's on" palette commands (Today / This week /
  // This month) opened AgendaModal, or null when it's closed — one modal,
  // parameterised, rather than three near-identical booleans.
  const [agendaRange, setAgendaRange] = useState(null)
  // Bumped (never read for its value) to tell TodayView "run Plan my day
  // now" from the command palette, which has no other way to reach into a
  // view it isn't rendering yet — see the palette's 'plan-my-day' action and
  // TodayView's own effect watching this prop.
  const [planSignal, setPlanSignal] = useState(0)
  // Any one of these being open is "a modal is up" for the purposes of the
  // global keyboard shortcuts below — stacking a second one on top (Cmd+K
  // while an editor is open, `n` while the palette has focus) is exactly
  // the kind of thing useModalA11y's single-dialog focus trap doesn't
  // expect.
  const modalOpen =
    Boolean(editor) ||
    itemsOpen ||
    todoOpen ||
    paletteOpen ||
    aiOpen ||
    createOpen ||
    Boolean(agendaRange)

  /* The editor is one slot holding either kind. `kind` decides which component
     renders; `draft`/`task`/`event` carries what it starts from. `mode` adds a
     third state beyond create/edit: clicking a task or event anywhere in the
     calendar or dashboard opens it read-only first — 'view' — and only the
     detail panel's own Edit button (startEditing, below) promotes it to a
     real 'edit'. A few entry points that are already an explicit "Edit"
     affordance (the series shortcut inside TaskEditor, the Item Index's own
     Edit button) skip the view step and go straight to 'edit', since asking
     "view or edit?" after someone already chose Edit would be a second click
     for nothing. */
  const openCreate = useCallback(
    (draft = {}) => setEditor({ mode: 'create', kind: 'task', draft }),
    [],
  )
  const openEdit = useCallback((task) => setEditor({ mode: 'view', kind: 'task', task }), [])
  const openEditEvent = useCallback(
    (event) => setEditor({ mode: 'view', kind: 'event', event }),
    [],
  )
  const editTaskDirect = useCallback(
    (task) => setEditor({ mode: 'edit', kind: 'task', task }),
    [],
  )
  const editEventDirect = useCallback(
    (event) => setEditor({ mode: 'edit', kind: 'event', event }),
    [],
  )
  /* `updated` is ItemDetail's own live-resolved copy of what it was showing
     — usually identical to what this modal opened with, but not always: a
     checklist tick or a pin made from that read-only stop can detach a
     repeating task's occurrence into a new document entirely (see
     ItemDetail's `handoff`), and the editor has to open on THAT document,
     not on the original occurrence frozen in `current.task`/`current.event`
     at the moment this whole thing was opened. */
  const startEditing = useCallback((updated) => {
    setEditor((current) => {
      if (!current || current.mode !== 'view') return current
      const key = current.kind === 'event' ? 'event' : 'task'
      return { ...current, mode: 'edit', [key]: updated ?? current[key] }
    })
  }, [])
  const openCreateEvent = useCallback(
    (draft = {}) => setEditor({ mode: 'create', kind: 'event', draft }),
    [],
  )
  const closeEditor = useCallback(() => setEditor(null), [])

  /* The index hands off to the same editors every other surface opens, and
     stands down while one is up: two stacked modals would put two Escape
     handlers on the window and close both on one press. Its own row already
     carries an explicit Edit button, so — like the series shortcut below —
     it opens straight into 'edit' rather than the view step. */
  const editFromIndex = useCallback(
    (task) => {
      setItemsOpen(false)
      editTaskDirect(task)
    },
    [editTaskDirect],
  )
  const editEventFromIndex = useCallback(
    (event) => {
      setItemsOpen(false)
      editEventDirect(event)
    },
    [editEventDirect],
  )

  /* Switching kind mid-create keeps the day you had already chosen — that is
     usually the reason you opened the editor from a particular cell, and
     making you pick it again would be the only thing the switch cost you. */
  const changeEditorKind = useCallback((kind) => {
    setEditor((current) => {
      if (!current || current.mode !== 'create' || current.kind === kind) return current
      const draft = current.draft ?? {}
      if (kind === 'event') {
        const startDate = draft.date ?? draft.startDate ?? null
        return {
          mode: 'create',
          kind: 'event',
          draft: {
            title: draft.title,
            startDate,
            endDate: startDate,
            startMin: draft.startMin ?? null,
            tagId: draft.tagId ?? null,
          },
        }
      }
      return {
        mode: 'create',
        kind: 'task',
        draft: {
          title: draft.title,
          date: draft.startDate ?? draft.date ?? null,
          startMin: draft.startMin ?? null,
          tagId: draft.tagId ?? null,
        },
      }
    })
  }, [])

  /* Opening a day or a month from somewhere else is a drill-down: Back returns to
     where you were (see `drill`). */
  const focusDay = useCallback((key) => drill('today', key), [drill])

  const focusMonth = useCallback((key) => drill('month', key), [drill])

  /* A day's page in the Journal: the one already written for it, or a new one.
     Left as an intent, like the palette's "New note" — the Journal may not be
     loaded yet, and it is the Journal that knows which note a day has (it
     waits for its list before deciding, so a day never gets a second note).
     The way back is the note's own day band, which calls focusDay. */
  const openDayNote = useCallback(
    (key) => {
      drill('journal')
      setJournalIntent({ kind: 'day', dayKey: key })
    },
    [drill],
  )

  const step = DATE_NAV[view]

  useEffect(() => {
    function onKeyDown(event) {
      /* Cmd/Ctrl+K checked first, and deliberately ahead of the "typing in a
         field" guard below — a command palette that only opens when focus
         happens to be somewhere inert is not a very useful shortcut. It
         still won't stack on top of another modal (same reasoning as every
         other shortcut here), and pressing it again while the palette is
         already open closes it — a plain toggle. */
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        // The Journal's editor answers Ctrl/Cmd+K itself (insert link) and has
        // already prevented the default by the time it reaches here.
        if (event.defaultPrevented) return
        if (modalOpen && !paletteOpen) return
        event.preventDefault()
        setPaletteOpen((v) => !v)
        return
      }

      // Never steal keys from a field the user is typing in.
      const tag = event.target.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target.isContentEditable) {
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (modalOpen) return

      // Holding a key repeats it; without this, leaning on `n` stacks modals.
      if (event.repeat) return

      const onDatedView = view === 'today' || view === 'week' || view === 'month'

      /* Matched against the bindings rather than hardcoded keys. Compared
         case-insensitively for single letters so a rebind to a capital
         still fires from an unshifted press — the arrow keys, whose names
         are multi-character, are unaffected by lowercasing. */
      const pressed = event.key.length === 1 ? event.key.toLowerCase() : event.key
      const bound = (id) => {
        const key = shortcuts[id]
        return key && (key.length === 1 ? key.toLowerCase() : key) === pressed
      }

      if (bound('newTask')) {
        event.preventDefault()
        openCreate(onDatedView ? { date: focusKey } : {})
      } else if (bound('newEvent')) {
        event.preventDefault()
        openCreateEvent(
          onDatedView
            ? { startDate: focusKey, endDate: focusKey }
            : { startDate: todayKey(), endDate: todayKey() },
        )
      } else if (bound('jumpToday')) {
        event.preventDefault()
        setFocusKey(todayKey())
      } else if (bound('prevDate') && step) {
        event.preventDefault()
        setFocusKey(step(focusKey, -1))
      } else if (bound('nextDate') && step) {
        event.preventDefault()
        setFocusKey(step(focusKey, 1))
      } else if (bound('dayNote')) {
        // The day on screen when there is one, the same rule as `n` and `e`.
        event.preventDefault()
        openDayNote(onDatedView ? focusKey : todayKey())
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [modalOpen, paletteOpen, view, focusKey, step, shortcuts, openCreate, openCreateEvent, openDayNote, setFocusKey])

  const dateLabel = useMemo(() => {
    if (view === 'week' || view === 'review') return formatWeekLabel(focusKey, settings.weekStartsOn)
    if (view === 'month') return formatMonthLabel(focusKey)
    return relativeDayLabel(focusKey)
  }, [view, focusKey, settings.weekStartsOn])

  /* The day "Open the day's journal note" means: the one on screen in Day,
     Week or Month, today anywhere else (Review's cursor is a week, not a day). */
  const dayNoteKey = view === 'today' || view === 'week' || view === 'month' ? focusKey : todayKey()

  /* Built from the same handlers the sidebar buttons and keyboard shortcuts
     already call — a palette entry can't drift from what its equivalent
     button does, because there is no separate implementation to drift. */
  const paletteActions = useMemo(
    () => [
      // First row of the default list, not hidden until searched: opening
      // the palette is how a phone/tablet user (no Ctrl/Cmd+K) discovers
      // what the app can do, and the AI entry point belongs in that
      // discovery list alongside "New task" and "Go to Day".
      {
        id: 'ai-chat',
        label: 'AI',
        // Still opens the chat when unconfirmed: that is where the explanation
        // and the "Resend email" button are.
        hint: emailVerified ? 'Describe it, AI schedules it' : 'Confirm your email to use',
        Icon: BulbIcon,
        onRun: () => setAiOpen(true),
      },
      { id: 'view-dashboard', label: 'Go to Dashboard', Icon: DashboardIcon, onRun: () => goTo('dashboard') },
      { id: 'view-day', label: 'Go to Day', Icon: DayIcon, onRun: () => goTo('today') },
      { id: 'view-week', label: 'Go to Week', Icon: WeekIcon, onRun: () => goTo('week') },
      { id: 'view-month', label: 'Go to Month', Icon: MonthIcon, onRun: () => goTo('month') },
      { id: 'view-review', label: 'Go to Review', Icon: TrendIcon, onRun: () => goTo('review') },
      { id: 'view-focus', label: 'Go to Focus', Icon: FocusIcon, onRun: () => goTo('focus') },
      { id: 'view-journal', label: 'Go to Journal', Icon: JournalIcon, onRun: () => goTo('journal') },
      {
        id: 'new-note',
        label: 'New note',
        hint: 'Journal',
        Icon: JournalIcon,
        // Left as an intent rather than done here: the Journal may not be
        // loaded yet, and it creates the note once it is.
        onRun: () => {
          goTo('journal')
          setJournalIntent('new')
        },
      },
      {
        id: 'day-note',
        label: "Open the day's journal note",
        // Which day, said up front: the one on screen in Day/Week/Month (the
        // same rule the `j` shortcut uses), today anywhere else.
        hint: relativeDayLabel(dayNoteKey),
        Icon: JournalIcon,
        onRun: () => openDayNote(dayNoteKey),
      },
      // Distinct from "Go to Day/Week/Month" above: those navigate the app to
      // a view, these open a quick read-only peek at what's scheduled without
      // leaving whichever view you're already on. AgendaModal does the actual
      // work; this just picks which of its three ranges to open.
      { id: 'agenda-today', label: "Today's agenda", Icon: DayIcon, onRun: () => setAgendaRange('today') },
      { id: 'agenda-week', label: "This week's agenda", Icon: WeekIcon, onRun: () => setAgendaRange('week') },
      { id: 'agenda-month', label: "This month's agenda", Icon: MonthIcon, onRun: () => setAgendaRange('month') },
      {
        id: 'plan-my-day',
        label: 'Plan my day',
        Icon: DayIcon,
        onRun: () => {
          goTo('today')
          setPlanSignal((n) => n + 1)
        },
      },
      {
        id: 'new-task',
        label: 'New task',
        hint: shortcuts.newTask,
        Icon: PlusIcon,
        onRun: () => openCreate(SCHEDULE_VIEWS.includes(view) ? { date: focusKey } : {}),
      },
      {
        id: 'new-event',
        label: 'New event',
        hint: shortcuts.newEvent,
        Icon: SpanIcon,
        onRun: () =>
          openCreateEvent(
            SCHEDULE_VIEWS.includes(view)
              ? { startDate: focusKey, endDate: focusKey }
              : { startDate: todayKey(), endDate: todayKey() },
          ),
      },
      { id: 'jump-today', label: 'Jump to today', hint: shortcuts.jumpToday, Icon: ClockIcon, onRun: () => setFocusKey(todayKey()) },
      { id: 'open-todo', label: 'Open To-do', Icon: InboxIcon, onRun: () => setTodoOpen(true) },
      { id: 'open-tags', label: 'Open Tags', Icon: TagIcon, onRun: () => openSettings('tags') },
      { id: 'open-items', label: 'Open All items', Icon: ListIcon, onRun: () => setItemsOpen(true) },
      { id: 'open-settings', label: 'Open Settings', Icon: SettingsIcon, onRun: () => openSettings() },
      // One entry per saved template (TaskEditor's "Save as template") —
      // opens the same create form "New task" does, just pre-filled, so a
      // template is reviewed before it becomes a real task rather than
      // silently created.
      ...templates.map((template) => ({
        id: `template-${template.id}`,
        label: `New: ${template.title}`,
        hint: 'template',
        Icon: PlusIcon,
        onRun: () =>
          openCreate({
            title: template.title,
            tagId: template.tagId,
            durationMin: template.durationMin,
            priority: template.priority,
            date: SCHEDULE_VIEWS.includes(view) ? focusKey : undefined,
          }),
      })),
    ],
    [
      view,
      focusKey,
      dayNoteKey,
      templates,
      shortcuts,
      emailVerified,
      openCreate,
      openCreateEvent,
      openDayNote,
      openSettings,
      setFocusKey,
      goTo,
    ],
  )

  /* Typing "lunch with Ana tomorrow 1pm" into the palette offers to create
     exactly that. The parse is only ever used to PRE-FILL the create form —
     never to save straight from here — so a misread date is one glance away
     from being corrected rather than something discovered days later.

     Offered only when the text yields something the plain "New task" action
     wouldn't have: a date, a time, or a length. Without that, this would be
     a second, noisier copy of "New task" on every keystroke.

     Returns an ARRAY, not one action or null — this box re-filters on every
     keystroke, so parseQuickAdd's regex rules stay the only thing that runs
     per keystroke, same as always. When they find nothing, the array holds
     one extra explicit action instead — "Parse with AI" — that only fires
     on an actual click. That's deliberate, not a smaller version of the
     same idea: a network call firing on every keystroke here would make a
     fast UI feel slow, and an explicit click means no debounce, no surprise
     latency, no request spent on a query nobody meant to finish typing. */
  const quickAdd = useCallback(
    (query) => {
      const text = query.trim()
      if (text.length < 3) return []

      // A command's label already contains everything typed so far — typing
      // "plan m" toward "Plan my day", not just the whole phrase verbatim,
      // is still unambiguously reaching for that command, not asking to
      // create a task titled "plan m". Without this check, the create-form
      // offer below (built first, so it leads the list) would still
      // out-rank the real command on Enter for as long as someone is midway
      // through typing it: this is the exact bug that surfaced Phase 8 in
      // the first place, typing toward "plan my day" and landing on a
      // create form instead of running the planner.
      //
      // Substring containment only — not CommandPalette's own looser
      // subsequence fallback (matches() in CommandPalette.jsx), which would
      // suppress far too much ordinary typing: "gy" is a subsequence of
      // "Go to Day" purely by coincidence, but "gy" is never a substring of
      // it. A real command's label containing exactly what was typed is a
      // rare, strong signal; happening to contain the same letters in order
      // is common and means nothing. Either way this is self-correcting:
      // once the real title grows past whatever a label contains, this
      // stops matching and quick-add resumes normally.
      if (paletteActions.some((action) => action.label.toLowerCase().includes(text.toLowerCase()))) return []

      const parsed = parseQuickAdd(text, { today: todayKey() })
      const foundSomething =
        parsed.title && (parsed.date !== null || parsed.startMin !== null || parsed.durationMin !== null)

      if (foundSomething) {
        const when = [
          parsed.date && relativeDayLabel(parsed.date),
          parsed.startMin !== null && minToShortLabel(parsed.startMin),
          parsed.durationMin !== null && durationLabel(parsed.durationMin),
        ]
          .filter(Boolean)
          .join(' · ')

        return [
          {
            id: 'quick-add',
            label: `Create "${parsed.title}"`,
            hint: when,
            Icon: PlusIcon,
            onRun: () =>
              openCreate({
                title: parsed.title,
                date: parsed.date ?? undefined,
                startMin: parsed.startMin ?? undefined,
                durationMin: parsed.durationMin ?? undefined,
              }),
          },
        ]
      }

      // Instant, no network: opens the create form with exactly this text as
      // the title, which is enough on its own — TaskEditor's own AI
      // enrichment (time, tag, checklist, notes) takes over automatically
      // the moment the form is open, the same as if this title had been
      // typed there directly. Offered for a single word too ("gym",
      // "dentist") — a short, plain title with no obvious date/time is
      // exactly enrichment's target case, not something that needs a
      // sentence to work.
      const offers = [
        {
          id: 'new-task-ai',
          label: `New task: "${text}"`,
          hint: 'AI fills the rest',
          Icon: PlusIcon,
          onRun: () => openCreate({ title: text }),
        },
      ]

      // "Parse with AI" pulls an explicit date/time out of a sentence —
      // there is nothing of the kind for it to find in one word, so it
      // stays gated on a space the way it always has, unlike the offer
      // above.
      if (text.includes(' ')) {
        offers.push({
          id: 'quick-add-ai',
          label: `Parse "${text}" with AI`,
          hint: emailVerified ? 'AI' : 'Confirm your email to use',
          Icon: PlusIcon,
          onRun: async () => {
            // Same "never a dead end" fallback as a failed call, but saying the
            // real reason, and without a request the server will only refuse.
            if (!emailVerified) {
              openCreate({ title: text })
              pushError('AI needs a confirmed email address — opened with your text as the title.')
              return
            }
            const waitingToastId = push('Asking AI…', { tone: 'success', durationMs: 15000 })
            const result = await parseTaskAi({ text, today: todayKey() })
            dismiss(waitingToastId)

            if (!result || !result.title.trim()) {
              // Never a dead end: whatever happened, the form still opens
              // with exactly what was typed as the title. Checking the
              // trimmed title (not just truthiness) matters here — a phrase
              // that isn't really a task title at all (e.g. "plan my day",
              // now caught earlier anyway) can come back with a real but
              // blank string rather than a missing one.
              openCreate({ title: text })
              if (!result) pushError('Could not reach AI — opened with your text as the title.')
              return
            }
            // An event the sentence describes opens the event form, prefilled
            // the same way — including with no day found, since the form is
            // where the person supplies one. Anything else is a task, as the
            // parser has always returned.
            if (result.kind === 'event') {
              openCreateEvent({
                title: result.title,
                startDate: result.date ?? undefined,
                endDate: result.endDate ?? result.date ?? undefined,
                startMin: result.startMin ?? undefined,
                endMin: result.endMin ?? undefined,
              })
              return
            }
            openCreate({
              title: result.title,
              date: result.date ?? undefined,
              startMin: result.startMin ?? undefined,
              durationMin: result.durationMin ?? undefined,
            })
          },
        })
      }

      return offers
    },
    [openCreate, openCreateEvent, push, pushError, dismiss, paletteActions, emailVerified],
  )

  /* Global search, folded into the palette rather than given a surface of
     its own: "find that thing" and "go do that thing" are the same reflex,
     and every task and event is already in memory — this is a filter over
     what ScheduleContext holds, not a query.

     Called only once the query is worth acting on. A single character
     matches most of an account and would bury the fixed actions above under
     a wall of rows the moment anyone starts typing. */
  const searchItems = useCallback(
    (query) => {
      const needle = query.trim().toLowerCase()
      if (needle.length < 2) return []
      const found = []
      for (const task of tasks) {
        if (found.length >= SEARCH_LIMIT) break
        if (!task.title.toLowerCase().includes(needle)) continue
        found.push({
          id: `search-task-${task.id}`,
          label: task.title,
          hint: task.recurrence ? 'repeats' : (task.date ?? 'inbox'),
          Icon: task.recurrence ? RepeatIcon : DayIcon,
          onRun: () => openEdit(task),
        })
      }
      for (const item of events) {
        if (found.length >= SEARCH_LIMIT * 2) break
        if (!item.title.toLowerCase().includes(needle)) continue
        found.push({
          id: `search-event-${item.id}`,
          label: item.title,
          hint: item.recurrence ? 'repeats' : item.startDate,
          Icon: SpanIcon,
          onRun: () => openEditEvent(item),
        })
      }
      return found
    },
    [tasks, events, openEdit, openEditEvent],
  )

  return (
    <div className="app-shell">
      <SeriesScopeProvider>
      <aside className="sidebar">
        <div className="sidebar__brand">
          <ClockIcon className="brand__mark" />
          <span className="brand__name">Cadence</span>
        </div>

        {/* One entry point, not two stacked buttons — a task is the far more
            common case, so it's what this opens directly. Reaching for an
            event instead costs exactly one click once the form is open,
            via the same Task/Event EditorKindToggle every create form
            already carries for "I opened the wrong kind" — there was never
            a need for a second door into the same room. */}
        <button
          type="button"
          className="primary-button primary-button--outlined sidebar__new-task"
          onClick={() => openCreate({})}
        >
          <PlusIcon className="button-icon" />
          <span className="sidebar__new-label">New task</span>
        </button>

        <nav className="sidebar__nav" aria-label="Views">
          {NAV_ITEMS.map((item, index) => {
            const active = item.id === 'schedule' ? SCHEDULE_VIEWS.includes(view) : view === item.id
            // The Schedule entry mirrors whichever of Day/Week/Month/Review
            // is actually open rather than a fixed calendar glyph — the
            // sidebar then says not just "you're in Schedule" but which
            // page of it, the same distinction SCHEDULE_TABS already draws
            // in the view switcher itself.
            const Icon =
              item.id === 'schedule' && active
                ? (SCHEDULE_TABS.find((tab) => tab.id === view)?.Icon ?? item.Icon)
                : item.Icon
            return (
              <Fragment key={item.id}>
                <button
                  type="button"
                  className={`sidebar__link${active ? ' sidebar__link--active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  title={item.label}
                  onClick={() => goTo(item.id === 'schedule' ? (SCHEDULE_VIEWS.includes(view) ? view : 'today') : item.id)}
                >
                  <Icon className="sidebar__icon" />
                  <span className="sidebar__label">{item.label}</span>
                </button>
                {/* The centre of the phone's bottom bar, between the second tab and
                    the third: where a thumb rests, and the one place that starts
                    anything. In the same <nav> so there is one DOM at every
                    width; from 901px it is not drawn (the sidebar's own
                    "New task" button is the desktop's). Not a .sidebar__link, so
                    it is no tab: no label in the tab row, never current. */}
                {index === 1 && (
                  <button
                    type="button"
                    className="sidebar__create"
                    aria-haspopup="dialog"
                    title="Create"
                    onClick={() => setCreateOpen(true)}
                  >
                    <PlusIcon className="sidebar__create-icon" />
                    <span className="visually-hidden">Create</span>
                  </button>
                )}
              </Fragment>
            )
          })}
        </nav>

        {/* The things that open a manager rather than change the view —
            grouped so the rule dividing them from the nav is drawn once, and
            so they move together when the nav leaves for the bottom bar on a
            narrow screen. */}
        <div className="sidebar__tools">
          {/* title= carries the label for a mouse on a narrow window, where
              these go icon-only and the text is left to screen readers.
              Ctrl/Cmd+K already opens the palette on a real keyboard — this
              exists for the phone/tablet case that has no such key, though
              it's shown everywhere rather than hidden above the mobile
              breakpoint: one visible entry point is worth more than a
              shortcut nobody's discovered yet. */}
          <button
            type="button"
            className="sidebar__link"
            title="Command palette (Ctrl/Cmd+K)"
            onClick={() => setPaletteOpen(true)}
          >
            <SearchIcon className="sidebar__icon" />
            <span className="sidebar__label">Search</span>
          </button>
          {/* --mobile-hide: these four (and New task, above) move into the
              avatar's dropdown below the mobile breakpoint instead — see
              AccountMenu.jsx and its own --mobile-only rows — since a
              crowded, horizontally-scrolling top bar was worse than one
              more tap through a menu already sitting right there. Search
              stays put above: it wasn't part of that ask, and losing the
              one visible entry point to the palette on a device with no
              Ctrl/Cmd+K would be a real loss, not just tidying. */}
          <button
            type="button"
            className="sidebar__link sidebar__link--mobile-hide"
            title="To-do"
            onClick={() => setTodoOpen(true)}
          >
            <InboxIcon className="sidebar__icon" />
            <span className="sidebar__label">To-do</span>
          </button>
          <button
            type="button"
            className="sidebar__link sidebar__link--mobile-hide"
            title="All items"
            onClick={() => setItemsOpen(true)}
          >
            <ListIcon className="sidebar__icon" />
            <span className="sidebar__label">All items</span>
          </button>
          <button
            type="button"
            className={`sidebar__link sidebar__link--mobile-hide${view === 'settings' ? ' sidebar__link--active' : ''}`}
            aria-current={view === 'settings' ? 'page' : undefined}
            title="Settings"
            onClick={() => openSettings()}
          >
            <SettingsIcon className="sidebar__icon" />
            <span className="sidebar__label">Settings</span>
          </button>
        </div>

        <div className="sidebar__spacer" />

        {/* Signing out used to be a hidden second meaning of clicking your own
            avatar — undiscoverable, and one stray click from ending the
            session. It gets its own labelled row above the footer rule; the
            avatar below opens the full Account modal (photo, sign-in method,
            delete account) instead of a quick sign-out shortcut, so this is
            the one-click way out again now that the avatar is a heavier
            door. */}
        {/* <button
          type="button"
          className="sidebar__link sidebar__signout"
          title="Log out"
          onClick={signOut}
        >
          <LogOutIcon className="sidebar__icon" />
          <span className="sidebar__label">Log out</span>
        </button> */}

        <div className="sidebar__footer">
          <NotificationBell onEdit={openEdit} />
          <AccountMenu
            onOpenTodo={() => setTodoOpen(true)}
            onOpenItems={() => setItemsOpen(true)}
            onOpenSettings={() => openSettings()}
            onOpenAccount={() => openSettings('account')}
          />
        </div>
      </aside>

      <div className={`app-content${view === 'journal' ? ' app-content--wide' : ''}`}>
        {/* Settings, the Journal and Focus carry their own titles; the shell's "Today"
            label above them would name a page that isn't about today (and, in the
            Journal, sit beside a "Today" button that means something else). The
            header stays, empty, so the page starts below the top-right account
            cluster on a desktop (see `.app__header:empty`). */}
        <header className={`app__header${step ? ' app__header--schedule' : ''}`}>
          {view === 'settings' || view === 'journal' || view === 'focus' ? null : step ? (
            <>
              <div className="date-nav">
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Previous"
                  onClick={() => setFocusKey(step(focusKey, -1))}
                >
                  <ChevronLeftIcon />
                </button>
                <span className="date-nav__label">{dateLabel}</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Next"
                  onClick={() => setFocusKey(step(focusKey, 1))}
                >
                  <ChevronRightIcon />
                </button>
                {focusKey !== todayKey() && (
                  <button type="button" className="ghost-button" onClick={() => setFocusKey(todayKey())}>
                    Today
                  </button>
                )}
              </div>

              <div className="view-tabs" role="tablist" aria-label="Schedule view">
                {SCHEDULE_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={view === tab.id}
                    className={`view-tabs__tab${view === tab.id ? ' view-tabs__tab--active' : ''}`}
                    onClick={() => goTo(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="date-nav date-nav--static">
              <span className="date-nav__label">{relativeDayLabel(todayKey())}</span>
            </div>
          )}
        </header>

        {error && (
          <p className="banner banner--error" role="alert">
            <WarningIcon className="banner__icon" /> {error}
          </p>
        )}

        <VerifyEmailBanner />

        <main className="app__main">
          {/* Skeleton, not a line of text: the view is already chosen, so the
              wait can be drawn in that page's own layout and the swap lands on
              the right shapes. See ViewSkeleton.jsx. */}
          {loading ? <ViewSkeleton view={view} /> : (
            <>
              {view === 'dashboard' && (
                <Dashboard
                  onFocusDay={focusDay}
                  onFocusMonth={focusMonth}
                  onEdit={openEdit}
                  onCreate={openCreate}
                  onOpenDayNote={openDayNote}
                />
              )}
              {view === 'today' && (
                <TodayView
                  focusKey={focusKey}
                  planSignal={planSignal}
                  onEdit={openEdit}
                  onCreate={openCreate}
                  onEditEvent={openEditEvent}
                  onCreateEvent={openCreateEvent}
                  onOpenDayNote={openDayNote}
                />
              )}
              {view === 'week' && (
                <WeekGrid
                  focusKey={focusKey}
                  onEdit={openEdit}
                  onCreate={openCreate}
                  onEditEvent={openEditEvent}
                  onCreateEvent={openCreateEvent}
                  onFocusDay={focusDay}
                />
              )}
              {view === 'month' && (
                <MonthCalendar
                  focusKey={focusKey}
                  onFocusDay={focusDay}
                  onOpenDayNote={openDayNote}
                  onCreate={openCreate}
                  onEdit={openEdit}
                  onEditEvent={openEditEvent}
                />
              )}
              {view === 'review' && <ReviewView focusKey={focusKey} />}
              {view === 'settings' && (
                <SettingsView
                  section={settingsSection}
                  onSectionChange={setSettingsSection}
                  detail={settingsDetail}
                  onDetailChange={setSettingsDetail}
                />
              )}
              {/* Always mounted, just hidden off-screen when another view is
                  showing — a running round has to keep counting down while
                  you check the schedule, not restart from 25:00 the moment
                  you tab away and back. */}
              <div hidden={view !== 'focus'}>
                <FocusMode onEdit={openEdit} />
              </div>
              {/* Mounted only while open, unlike Focus: it holds no running
                  timer, and keeping an editor alive off-screen would keep a
                  Firestore listener and an autosave timer alive with it. */}
              {view === 'journal' && (
                <ErrorBoundary
                  key={`journal-${journalAttempt}`}
                  fallback={() => (
                    <div className="empty">
                      <p>The Journal couldn’t load. Check your connection and try again.</p>
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => {
                          retryJournal()
                          setJournalAttempt((n) => n + 1)
                        }}
                      >
                        Try again
                      </button>
                    </div>
                  )}
                >
                  <Suspense fallback={<ViewSkeleton view="journal" label="Loading your journal" />}>
                    <JournalView
                      intent={journalIntent}
                      onIntentHandled={() => setJournalIntent(null)}
                      onFocusDay={focusDay}
                      onEdit={openEdit}
                      onEditEvent={openEditEvent}
                    />
                  </Suspense>
                </ErrorBoundary>
              )}
            </>
          )}
        </main>
      </div>

      {editor && editor.mode === 'view' && (
        <ItemDetail editor={editor} onClose={closeEditor} onEdit={startEditing} />
      )}

      {/* Keyed so that stepping from one day of a repeating task to the rule
          behind it rebuilds the form rather than keeping the old day's state.
          The kind is part of the key too, so switching Task/Event mid-create
          mounts the other form fresh instead of reusing the first one's state. */}
      {editor && editor.mode !== 'view' && editor.kind === 'event' && (
        <EventEditor
          key={editor.mode === 'edit' ? `event-${editor.event.id}` : 'create-event'}
          editor={editor}
          onClose={closeEditor}
          onChangeKind={changeEditorKind}
        />
      )}
      {editor && editor.mode !== 'view' && editor.kind !== 'event' && (
        <TaskEditor
          key={editor.mode === 'edit' ? editor.task.id : 'create-task'}
          editor={editor}
          onClose={closeEditor}
          onEditTask={editTaskDirect}
          onChangeKind={changeEditorKind}
        />
      )}
      {todoOpen && (
        <TodoModal onClose={() => setTodoOpen(false)} onEdit={openEdit} onCreate={openCreate} />
      )}
      {itemsOpen && (
        <ItemManager
          onClose={() => setItemsOpen(false)}
          onEdit={editFromIndex}
          onEditEvent={editEventFromIndex}
        />
      )}
      {agendaRange && (
        <AgendaModal
          range={agendaRange}
          onClose={() => setAgendaRange(null)}
          onEdit={openEdit}
          onEditEvent={openEditEvent}
          onFocusDay={focusDay}
          onOpenDayNote={openDayNote}
        />
      )}
      {paletteOpen && (
        <CommandPalette
          actions={paletteActions}
          searchItems={searchItems}
          quickAdd={quickAdd}
          onClose={() => setPaletteOpen(false)}
        />
      )}
      {aiOpen && (
        <AiChatModal
          expandFrom={aiOrigin}
          onClose={() => {
            setAiOpen(false)
            setAiOrigin(null)
          }}
        />
      )}
      {createOpen && (
        <CreateSheet
          onClose={() => setCreateOpen(false)}
          // The same day rule as the `n` and `e` keys and the palette: on a dated
          // page the new item starts on the day on screen, anywhere else on today.
          onNewTask={() => openCreate(SCHEDULE_VIEWS.includes(view) ? { date: focusKey } : {})}
          onNewEvent={() =>
            openCreateEvent(
              SCHEDULE_VIEWS.includes(view)
                ? { startDate: focusKey, endDate: focusKey }
                : { startDate: todayKey(), endDate: todayKey() },
            )
          }
          onNewNote={() => {
            goTo('journal')
            setJournalIntent('new')
          }}
          onAskAi={() => setAiOpen(true)}
          emailVerified={emailVerified}
        />
      )}
      {/* The floating Ask AI (styles in shell.css, lifted clear of the tab
          bar at ≤900px in toggles-responsive.css): in the corner of the
          Dashboard, Schedule, Focus and Journal pages at every width — not
          Settings, whose pinned bars it would sit over — and not rendered
          at all while a dialog is up, the same `modalOpen` the shortcuts
          respect, so it never sits under a sheet competing with it. Opens
          the same chat the palette and the centre + open, expanding out of
          this button (AiChatModal FLIPs from the rect captured here). */}
      {!modalOpen &&
        settings.askAiButton !== false &&
        (view === 'dashboard' ||
          view === 'focus' ||
          view === 'journal' ||
          SCHEDULE_VIEWS.includes(view)) && (
        <button
          type="button"
          className="ask-ai-fab"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect()
            setAiOrigin({ left: rect.left, top: rect.top, width: rect.width, height: rect.height })
            setAiOpen(true)
          }}
        >
          <BulbIcon className="ask-ai-fab__icon" />
          <span>Ask AI</span>
        </button>
      )}
      </SeriesScopeProvider>
    </div>
  )
}

/** The app's auth gate, at `/app`: config first (in App), then the
    session, then the shell. Signed out no longer renders a form here —
    /login is a real address now — so the gate forwards there and renders
    nothing while the navigation happens. */
function Gate() {
  const { user, loading } = useAuth()
  const { settings } = useSettings()
  /* Snapshot once per mount: a visit that *started* with a session hint is a
     returning user, and the skeleton covers Firebase restoring it. Without
     the hint there is almost certainly no session coming, so the wait is a
     blank page rather than a loader flashing on the way to /login. */
  const [returning] = useState(() => hadSession())

  useEffect(() => {
    if (!loading && !user) window.location.replace('/login')
  }, [loading, user])

  if (loading) {
    if (!returning) return null
    /* The page this wait belongs to: the same resolution the shell will make
       once it's up, so the skeleton is already the right shape. A manifest
       shortcut or a schedule sub-tab can still override it, and the shell
       simply re-renders into the new page when it does. */
    return <SessionSkeleton view={openingView(settings.landingView)} />
  }

  if (!user) return null

  return (
    <ScheduleProvider>
      <DayNotesProvider>
        <AppShell />
      </DayNotesProvider>
    </ScheduleProvider>
  )
}

/** The mirror gate for the public surfaces (`/`, `/login`, `/register`):
    a signed-in visitor is forwarded to the app — the landing keeps any
    launch query it was handed (`/?view=focus` from before the move becomes
    `/app?view=focus`), the auth pages go straight to `/app` — and a
    returning session waits on a blank page rather than flashing marketing
    or a form it is about to leave. Rendered only to signed-out visitors
    once the check resolves; before that (no session hint) the page itself
    is shown, exactly as the old gate showed the sign-in form. */
function PublicGate({ children, signedInTo }) {
  const { user, loading } = useAuth()
  const [returning] = useState(() => hadSession())

  useEffect(() => {
    if (!loading && user) window.location.replace(signedInTo)
  }, [loading, user, signedInTo])

  if (loading && returning) {
    return <div className="auth-shell auth-shell--page" aria-hidden="true" />
  }

  return children
}

/** Keeps the browser-tab icon's clock hands at the actual local time (see
    lib/liveFavicon.js). A hook, so a null-rendering component — called
    unconditionally here rather than inside Gate/AppShell so the tab clock
    ticks on the sign-in screen too, before any session exists. */
function LiveFavicon() {
  useLiveFavicon()
  return null
}

export default function App() {
  /* Before the Firebase check and the gate on purpose: a broken link needs
     neither a project nor a session, and must not ask for a sign-in first. The
      theme provider is still here so a first visit lands on light like everywhere. */
  if (missingPath) {
    return (
      <ErrorBoundary>
        <LiveFavicon />
        <ThemeProvider>
          <NotFound path={missingPath} />
        </ThemeProvider>
      </ErrorBoundary>
    )
  }

  /* The public surfaces. The landing and install pages render even with
     Firebase unconfigured — a marketing page that 500s on missing env vars
     helps nobody — but the auth pages without a project can only fail, so
     they keep the setup notice. AuthProvider here is inert without a
     config (its listener never attaches and `loading` starts false), which
     is what lets those pages stand on their own. Settings and Schedule
     stay unmounted: neither surface reads them. */
  if (currentRoute !== ROUTES.APP) {
    if (!firebaseReady && currentRoute !== ROUTES.LANDING && currentRoute !== ROUTES.INSTALL) {
      return <SetupNotice missing={missingConfigKeys} />
    }
    const signedInTo =
      currentRoute === ROUTES.LANDING
        ? `/app${typeof window !== 'undefined' ? window.location.search : ''}`
        : '/app'
    return (
      <ErrorBoundary>
        <LiveFavicon />
        <ThemeProvider>
          <ToastProvider>
            <AuthProvider>
              {/* /install stands outside PublicGate on purpose: a signed-in
                  visitor sends themselves there to install Cadence on this
                  (new) device, and forwarding them to /app would eat the
                  errand. It reads the session only to label its buttons. */}
              {currentRoute === ROUTES.INSTALL ? (
                <InstallPage />
              ) : (
                <PublicGate signedInTo={signedInTo}>
                  {currentRoute === ROUTES.LANDING ? (
                    <Landing />
                  ) : currentRoute === ROUTES.LOGIN ? (
                    <LoginPage />
                  ) : (
                    <RegisterPage />
                  )}
                </PublicGate>
              )}
            </AuthProvider>
            <ToastStack />
          </ToastProvider>
        </ThemeProvider>
      </ErrorBoundary>
    )
  }

  if (!firebaseReady) return <SetupNotice missing={missingConfigKeys} />

  return (
    <ErrorBoundary>
      <LiveFavicon />
      {/* Above every screen, not inside one: the theme is a property of the
          session, so it can't depend on which view happens to be mounted. */}
      <ThemeProvider>
        <ToastProvider>
          <SettingsProvider>
            <AuthProvider>
              <Gate />
            </AuthProvider>
          </SettingsProvider>
          <ToastStack />
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  )
}
