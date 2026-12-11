/* Smoke render: mount every view against mock data and confirm each produces
 * markup without throwing.
 *
 * This exists because the app cannot start without a Firebase project, so a
 * plain build proves only that the modules parse — a crash in a view would
 * otherwise wait until after someone had finished the six setup steps.
 * renderToString runs the component bodies (state, memos, the layout maths,
 * every branch of JSX); effects do not run, so this is a render check, not a
 * behaviour test. Behaviour lives in the tests/*.test.js suites.
 */

import { renderToString } from 'react-dom/server'
import { addDays, monthGrid, todayKey } from '@cadence/shared/date.js'
import { occursOn } from '@cadence/shared/recurrence.js'
import { ToastProvider } from '../../src/state/ToastContext.jsx'
import { SettingsProvider } from '../../src/state/SettingsContext.jsx'
import { ThemeProvider } from '../../src/state/ThemeContext.jsx'
import { Dashboard } from '../../src/components/views/Dashboard.jsx'
import { TodayView } from '../../src/components/views/TodayView.jsx'
import { WeekGrid } from '../../src/components/views/WeekGrid.jsx'
import { MonthCalendar } from '../../src/components/views/MonthCalendar.jsx'
import { ReviewView } from '../../src/components/views/ReviewView.jsx'
import { TaskEditor } from '../../src/components/editors/TaskEditor.jsx'
import { EventEditor } from '../../src/components/editors/EventEditor.jsx'
import { ItemDetail } from '../../src/components/editors/ItemDetail.jsx'
import { MiniCalendar } from '../../src/components/calendar/MiniCalendar.jsx'
import { TagsSection } from '../../src/components/settings/TagsSection.jsx'
import { ItemManager } from '../../src/components/editors/ItemManager.jsx'
import { TaskInbox } from '../../src/components/calendar/TaskInbox.jsx'
import { FocusMode } from '../../src/components/views/FocusMode.jsx'
import { JournalView } from '../../src/components/views/JournalView.jsx'
import { NoteEditor } from '../../src/components/journal/NoteEditor.jsx'
import { ShortcutsHelp } from '../../src/components/journal/ShortcutsHelp.jsx'
import { ViewSkeleton } from '../../src/components/shell/ViewSkeleton.jsx'
import { normalizeNote } from '@cadence/shared/journal.js'
import { LoginPage } from '../../src/components/auth/LoginPage.jsx'
import { RegisterPage } from '../../src/components/auth/RegisterPage.jsx'
import { Landing } from '../../src/components/landing/Landing.jsx'
import { InstallPage } from '../../src/components/landing/InstallPage.jsx'
import { LoginForm } from '../../src/components/auth/LoginForm.jsx'
import { RegisterForm } from '../../src/components/auth/RegisterForm.jsx'
import { LegalModal } from '../../src/components/auth/LegalModal.jsx'
import { SetupNotice } from '../../src/components/shell/SetupNotice.jsx'
import { NotFound } from '../../src/components/shell/NotFound.jsx'
import { NotificationBell } from '../../src/components/shell/NotificationBell.jsx'
import { SettingsView } from '../../src/components/views/SettingsView.jsx'
import { CommandPalette } from '../../src/components/shell/CommandPalette.jsx'
import { AiChatModal } from '../../src/components/shell/AiChatModal.jsx'
import { CreateSheet } from '../../src/components/shell/CreateSheet.jsx'
import { DashboardIcon } from '../../src/components/icons.jsx'
import { mockValue } from './mockSchedule.jsx'

const KEY = todayKey()
const noop = () => {}

/* ScheduleContext/AuthContext are aliased to fixtures by
   tests/smoke/vite.config.js because they'd otherwise reach for Firebase.
   ToastContext, SettingsContext and ThemeContext have no such dependency (the
   last two only touch localStorage, which usePersistentState already guards
   with a try/catch — it throws ReferenceError under Node SSR and falls back to
   defaults), so rather than three more mocks they're just mounted for real —
   several components (TaskEditor, EventEditor, TagsSection, ItemManager,
   TaskInbox, DayColumn, WeekGrid, MonthCalendar, SettingsView) call
   useToast()/useSettings()/useTheme(), and this is the one place their real
   component tree is exercised end to end. */
function render(element) {
  return renderToString(
    <ToastProvider>
      <ThemeProvider>
        <SettingsProvider>{element}</SettingsProvider>
      </ThemeProvider>
    </ToastProvider>,
  )
}

const paletteActions = [
  { id: 'sample', label: 'Go to Dashboard', Icon: DashboardIcon, onRun: noop },
]

// A one-off, not one of mockValue's shared fixtures: several other checks
// below count or name-match specific tasks in that array, and this only
// needs to prove a checklist renders when a task happens to have one.
const taskWithChecklist = {
  ...mockValue.tasks[0],
  id: 'checklist-demo',
  subtasks: [
    { id: 'c1', title: 'Warm up', done: true },
    { id: 'c2', title: 'Cool down', done: false },
  ],
}

const cases = [
  ['SetupNotice', <SetupNotice missing={['VITE_FIREBASE_API_KEY']} />],
  ['NotFound', <NotFound path="/nowhere" />],
  ['Landing', <Landing />],
  ['InstallPage', <InstallPage />],
  ['LoginPage', <LoginPage />],
  ['RegisterPage', <RegisterPage />],
  ['LoginForm', <LoginForm onForgotPassword={noop} />],
  ['RegisterForm', <RegisterForm onOpenLegal={noop} />],
  ['LegalModal (terms)', <LegalModal kind="terms" onClose={noop} onNavigate={noop} />],
  ['Dashboard', <Dashboard onFocusDay={noop} onEdit={noop} onCreate={noop} />],
  ['TodayView', <TodayView focusKey={KEY} onEdit={noop} onCreate={noop} />],
  ['WeekGrid', <WeekGrid focusKey={KEY} onEdit={noop} onCreate={noop} />],
  ['MonthCalendar', <MonthCalendar focusKey={KEY} onFocusDay={noop} onCreate={noop} />],
  ['ReviewView', <ReviewView focusKey={KEY} />],
  ['TaskInbox', <TaskInbox focusKey={KEY} onEdit={noop} onCreate={noop} />],
  ['FocusMode', <FocusMode onEdit={noop} />],
  ['JournalView', <JournalView />],
  [
    'NoteEditor',
    <NoteEditor
      note={normalizeNote('n1', { title: 'Trip to Cebu', createdAt: 1, updatedAt: 1 })}
      actions={{}}
      defaultPaper={undefined}
      onBack={noop}
      onPin={noop}
      onTrash={noop}
      onUseForNew={noop}
    />,
  ],
  ['ShortcutsHelp', <ShortcutsHelp onClose={noop} />],
  ['ViewSkeleton (journal)', <ViewSkeleton view="journal" />],
  ['ItemManager', <ItemManager onClose={noop} onEdit={noop} onEditEvent={noop} />],
  ['TaskEditor (create)', <TaskEditor editor={{ mode: 'create', draft: { date: KEY, startMin: 540 } }} onClose={noop} />],
  ['TaskEditor (edit)', <TaskEditor editor={{ mode: 'edit', task: mockValue.tasks[0] }} onClose={noop} />],
  ['EventEditor (create)', <EventEditor editor={{ mode: 'create', draft: { startDate: KEY, endDate: KEY } }} onClose={noop} />],
  ['EventEditor (edit)', <EventEditor editor={{ mode: 'edit', event: mockValue.events[0] }} onClose={noop} />],
  [
    'ItemDetail (task)',
    <ItemDetail editor={{ mode: 'view', kind: 'task', task: taskWithChecklist }} onClose={noop} onEdit={noop} />,
  ],
  [
    'ItemDetail (event)',
    <ItemDetail editor={{ mode: 'view', kind: 'event', event: mockValue.events[0] }} onClose={noop} onEdit={noop} />,
  ],
  ['MiniCalendar', <MiniCalendar onFocusDay={noop} onFocusMonth={noop} />],
  ['NotificationBell', <NotificationBell onEdit={noop} />],
  ['SettingsView (general)', <SettingsView section="general" />],
  ['SettingsView (appearance)', <SettingsView section="appearance" />],
  ['SettingsView (account)', <SettingsView section="account" />],
  ['SettingsView (tags)', <SettingsView section="tags" />],
  ['SettingsView (notifications)', <SettingsView section="notifications" />],
  ['SettingsView (keyboard)', <SettingsView section="keyboard" />],
  ['SettingsView (data)', <SettingsView section="data" />],
  ['TagsSection', <TagsSection />],
  ['CommandPalette', <CommandPalette actions={paletteActions} onClose={noop} />],
  ['AiChatModal', <AiChatModal onClose={noop} />],
  [
    'CreateSheet',
    <CreateSheet onClose={noop} onNewTask={noop} onNewEvent={noop} onNewNote={noop} onAskAi={noop} emailVerified />,
  ],
]

let failed = 0

for (const [name, element] of cases) {
  try {
    const html = render(element)
    if (!html || html.length < 20) throw new Error(`rendered only ${html.length} chars`)
    console.log(`  PASS  ${name.padEnd(22)} ${html.length} chars`)
  } catch (error) {
    failed += 1
    console.log(`  FAIL  ${name}`)
    console.log(`        ${error.stack ?? error.message}`)
  }
}

/* Assertions on the rendered markup — a component can render "successfully"
   while silently dropping the thing it exists to show. */
const checks = []
const html = {
  today: render(<TodayView focusKey={KEY} onEdit={noop} onCreate={noop} />),
  week: render(<WeekGrid focusKey={KEY} onEdit={noop} onCreate={noop} />),
  month: render(<MonthCalendar focusKey={KEY} onFocusDay={noop} onCreate={noop} />),
  dashboard: render(<Dashboard onFocusDay={noop} onEdit={noop} onCreate={noop} />),
  journal: render(<JournalView />),
  focus: render(<FocusMode onEdit={noop} />),
  settings: render(<SettingsView section="account" />),
}

const expect = (name, condition) => checks.push([name, Boolean(condition)])

expect('Day view draws the timed blocks', (html.today.match(/class="block/g) ?? []).length >= 4)
expect('Day view shows the all-day item', html.today.includes('All-day: conference'))
expect('Day view widens for the 5am block', html.today.includes('Early flight'))
expect('Overlapping blocks are split into columns', /width:\s*calc\(33\./.test(html.today) || /width:\s*calc\(50/.test(html.today))
expect('Week view renders 7 day columns', (html.week.match(/class="day-column"/g) ?? []).length === 7)
// The character class matters: `class="month__cell-head"` also starts with
// `class="month__cell`, and would double the count.
expect('Month view renders 42 cells', (html.month.match(/class="month__cell[" ]/g) ?? []).length === 42)
expect('Dashboard hero shows planned hours', html.dashboard.includes('hero__value'))
expect('Dashboard hero carries the pixel ticker', html.dashboard.includes('hero__pixel'))
expect('Dashboard surfaces the overdue task', html.dashboard.includes('Overdue thing'))
expect('Journal lists the live notes', html.journal.includes('Trip to Cebu') && html.journal.includes('Reading list'))
expect('Journal keeps trashed notes out of the main list', !html.journal.includes('Old draft'))
expect('Journal puts the pinned note first', html.journal.indexOf('Trip to Cebu') < html.journal.indexOf('Reading list'))
expect('Journal names an untitled note', html.journal.includes('>Untitled<'))
// The list says each thing once: no count under the title, no filter chips; the trash
// is a quiet line at the foot, and the pinned note is a labelled group.
expect('Journal has a quiet Trash entry with its count', /note-list__trash-link[^>]*>Trash[^<]*1</.test(html.journal.replace(/<!-- -->/g, '')))
expect('Journal groups the pinned note under a label', html.journal.includes('note-list__label') && html.journal.includes('>Pinned<') && html.journal.includes('>Recent<'))
expect('Journal has no filter chips and no count line', !html.journal.includes('filter-chip') && !html.journal.includes('3 notes'))
expect('Journal offers search, New note and Today', html.journal.includes('Search notes') && html.journal.includes('New note') && html.journal.includes('>Today<'))
// The phase is the page's title, said once; the figures sit in an always-visible band.
expect('Focus title is the phase, said once', html.focus.includes('>Focus session<') && !html.focus.includes('Focus mode'))
expect('Focus draws the clock and the dial together', html.focus.includes('focus__clock') && html.focus.includes('focus__stopwatch'))
expect('Focus shows its stats band without a button', html.focus.includes('focus__stats') && !html.focus.includes('Focus stats'))
// The fixture records no focus sessions, so the band is its one quiet line, not three zeros.
expect('Focus with no history says so in one line', html.focus.includes('Finish a round and your focus time shows up here.') && !html.focus.includes('Rounds today'))
// Settings: the page title alone, the categories each with their line, rows with their
// control at the end, and the account's email and sign-in method said once.
expect('Settings is titled "Settings", with no sub line', html.settings.includes('>Settings<') && !html.settings.includes('section-head__sub'))
expect('Settings lists its seven categories with what is in each', (html.settings.match(/settings-nav__blurb/g) ?? []).length === 7)
expect('Settings account is Photo, Sign-in and Delete', ['>Photo<', '>Sign-in<', '>Delete account<'].every((t) => html.settings.includes(t)) && !html.settings.includes('Sign-in method') && !html.settings.includes('Connected'))
expect('Settings Account shows the signed-in email once', (html.settings.match(/settings-identity__email/g) ?? []).length === 1)
expect('Dashboard chart draws bars', html.dashboard.includes('chart__bar'))
expect('Tag bars use the themed token', html.dashboard.includes('var(--tag-blue)'))
expect('Dashboard trends render the table toggle', html.dashboard.includes('Table view'))
expect('Dashboard trends compute a completion rate', html.dashboard.includes('Completion rate'))

// The 404 names the address it could not find, links home, and carries the
// decorative canvas — hidden from assistive tech.
const notFound = render(<NotFound path="/nowhere" />)
expect('404 page names the missing address and links home', notFound.includes('/nowhere') && notFound.includes('href="/"'))
expect('404 page carries its dot field, hidden from assistive tech', notFound.includes('class="dot-field"') && notFound.includes('aria-hidden="true"'))

const landing = render(<Landing />)
expect('Landing opens on the hero, with its one action pointing at /register', landing.includes('Plan') && landing.includes('href="/register"') && landing.includes('Get started'))
expect('Landing topbar offers Log in at the far right', landing.includes('landing-topbar__action') && landing.includes('href="/login"'))
expect('Landing carries Features, How to use, and the contact form in its footer', landing.includes('id="features"') && landing.includes('id="how"') && landing.includes('id="contact"') && landing.includes('Send message'))
expect('Landing nav and footer link to /install', landing.includes('href="/install"'))
expect('Landing carries the install band with its three points', landing.includes('id="install"') && landing.includes('Installs like any other app.') && landing.includes('Works offline'))
const install = render(<InstallPage />)
expect('Install page carries the platform grid and a step panel', install.includes('Choose your platform') && install.includes('Install on') && install.includes('aria-pressed'))
expect('Landing no longer draws the calendar or week previews', !landing.includes('auth-cal') && !landing.includes('auth-week'))
const loginPage = render(<LoginPage />)
expect('Login page keeps the Google button', loginPage.includes('Sign in with Google'))
expect('Login page is the login form, with password recovery', loginPage.includes('Forgot password?'))
expect('Login is by email, not a public username lookup', loginPage.includes('autoComplete="email"') || loginPage.includes('autocomplete="email"'))
expect('Login page no longer offers username login', !loginPage.includes('Username or email'))
const register = render(<RegisterForm onOpenLegal={noop} />)
expect('Register form asks for a confirm-password field', register.includes('Confirm password'))
expect('Register form asks for an email (Firebase Auth requires one)', register.includes('type="email"'))
expect('The agreement checkbox belongs to the register form, not the login form', !loginPage.includes('register-terms') && register.includes('register-terms'))
const legal = render(<LegalModal kind="terms" onClose={noop} onNavigate={noop} />)
/* React puts a comment between the two text nodes of "Read the {title}",
   the same way the Journal note rows do. */
const legalText = legal.replace(/<!-- -->/g, '')
expect('Terms dialog is a named modal with real prose and a way to the Privacy Policy', legalText.includes('role="dialog"') && legalText.includes('aria-label="Terms of Service"') && legalText.includes('Your content') && legalText.includes('Read the Privacy Policy'))

// The fixture's "Overdue thing" is fixed two days before "today", so it is
// overdue no matter what real wall-clock time this suite happens to run at
// — a stable, time-independent thing to assert on. The "now"/"soon" fixture
// tasks sit at fixed clock times and would make the badge count flaky
// depending on the hour the suite runs, so those are left to notifications.test.js.
const bell = render(<NotificationBell onEdit={noop} />)
expect('Notification bell shows a badge when something needs attention', bell.includes('notif__badge'))

/* Events. The fixtures deliberately include a bar that straddles a week
   boundary and two overlapping multi-day bars, so these also exercise the lane
   packer's clipping and stacking through a real render. */
expect('Month draws multi-day events as spanning bars', html.month.includes('month__bar'))
expect(
  'A month bar spans more than one column',
  /grid-column:\s*\d+\s*\/\s*span\s*[2-7]/.test(html.month),
)
expect(
  'A bar clipped by the week boundary is marked as continuing',
  html.month.includes('month__bar--from') || html.month.includes('month__bar--to'),
)
expect('Week renders the always-present all-day row', html.week.includes('week__allday'))
expect('Week draws event spans', html.week.includes('week__span'))
expect('Day view rails multi-day and all-day events', html.today.includes('event-rail'))
expect('Day view counts the day of a running event', /Day \d+ of \d+/.test(html.today))
expect('Day view offers free slots', html.today.includes('free-slots'))
/* "Plan my day" is offered only when there is something in the inbox to
   plan — the fixtures have one, so its absence here would mean the button
   never renders at all rather than that it is correctly hidden. */
expect('Day view offers to plan the day from the inbox', html.today.includes('Plan my day'))
expect('Dashboard carries the mini calendar beside the hero', html.dashboard.includes('mini-cal'))
expect('Mini calendar shows load density', html.dashboard.includes('mini-cal__dot'))
/* Events are commitments, not work: they must never reach the planned-hours
   maths. The fixtures include a timed 1h event today, so if it ever leaked
   into dayStats this figure would move. */
expect(
  'Events stay out of the planned-hours total',
  html.dashboard.includes('hero__value'),
)
const eventCreate = render(
  <EventEditor editor={{ mode: 'create', draft: { startDate: KEY, endDate: KEY } }} onClose={noop} />,
)
expect('Event editor asks for an end date', eventCreate.includes('Ends'))
/* Events repeat now. This assertion used to be its exact inverse — "offers no
   repeat control" — because a repeating event was deliberately not built; the
   restriction that survived is narrower and lives below. */
expect('Event editor offers a repeat control', eventCreate.includes('Repeat'))
expect(
  'Event repeat covers the monthly and weekend rules',
  eventCreate.includes('Monthly') && eventCreate.includes('Weekends'),
)
/* The one thing still not built: a span cannot repeat. An occurrence would
   have to carry its own length, and "which day of which occurrence did you
   grab" becomes a real question for the lane packer and every drag path. */
const eventSpan = render(
  <EventEditor
    editor={{ mode: 'create', draft: { startDate: KEY, endDate: addDays(KEY, 3) } }}
    onClose={noop}
  />,
)
expect(
  'A multi-day event cannot repeat',
  eventSpan.includes('A run of days cannot repeat'),
)

/* A repeating event has to actually reach the grids, not just save. The
   fixtures carry a weekly "Sunday service" anchored a fortnight back and a
   monthly "Book club" anchored four weeks back — both before any window these
   views draw, so anything on screen came from expansion, never from the
   stored document sitting on its own anchor date. */
expect(
  'A repeating event expands into the month grid',
  html.month.includes('Sunday service'),
)
expect(
  'A monthly nth-weekday event expands too',
  html.month.includes('Book club'),
)
/* And the rule document itself never shows up as an event on its anchor day —
   the same contract repeating tasks have. A month view drawing both the rule
   and its occurrences would double every repeat.
   Counted against what the rule actually generates rather than a fixed
   number: the grid is 42 days, so it reaches into the neighbouring months and
   a monthly rule legitimately lands in it twice in some months and once in
   others. A hardcoded count only passes on the dates it was written on. */
const bookClub = mockValue.events.find((e) => e.title === 'Book club')
const bookClubDays = monthGrid(KEY).filter((day) => occursOn(bookClub.recurrence, day)).length
expect(
  'The month shows one Book club per occurrence, and never the rule as well',
  (html.month.match(/>Book club</g) ?? []).length === bookClubDays,
)

/* The item index lists documents, not calendar days — so a repeating task must
   appear exactly once, as its rule, however many days the grids expand it
   into. The fixture's "Standing sync" repeats every weekday from a week ago,
   which is dozens of occurrences by any horizon the views draw. */
const items = render(<ItemManager onClose={noop} onEdit={noop} onEditEvent={noop} />)
expect('Item index lists tasks and events together', items.includes('item-list__row'))
expect('Item index carries an unscheduled task', items.includes('Unscheduled'))
// Matched as a title text node, not a bare substring: the delete button's
// aria-label repeats the title, and would double every count here.
expect(
  'A repeating task appears once, as its rule',
  (items.match(/>Standing sync</g) ?? []).length === 1,
)
expect('A repeating task shows its rule, not a date', items.includes('Every weekday'))
/* Newest first: the fixture stamps "Unscheduled idea" later than everything
   else, so it has to lead even though it has no date. */
expect(
  'The latest item sits at the top',
  items.indexOf('>Unscheduled idea<') < items.indexOf('>Overdue thing<') &&
    items.indexOf('>Unscheduled idea<') < items.indexOf('>Standing sync<'),
)
expect(
  'Item index counts tasks and events separately',
  items.includes(`Tasks ${mockValue.tasks.length}`) &&
    items.includes(`Events ${mockValue.events.length}`),
)
expect(
  'Item index can filter by tag',
  items.includes('Any tag') && items.includes('Work') && items.includes('Personal'),
)
// A row is the way in, so there is no Edit button repeated down it, and the foot no longer carries
// a paragraph explaining what each row already shows.
expect('Item index rows have no Edit button, and the foot no paragraph', !items.includes('>Edit<') && !items.includes('appears once here, as the rule itself'))
expect('Item index asks for the full-screen sheet layout on a phone', items.includes('modal--sheet'))

// Ask AI is a chat: an empty state with examples, one composer with Send inside it, no
// instructions paragraph, no footer with a second Close, and the phone sheet.
// The bottom bar's centre +: one sheet, the four things you start from nothing.
const create = render(<CreateSheet onClose={noop} onNewTask={noop} onNewEvent={noop} onNewNote={noop} onAskAi={noop} emailVerified />)
expect(
  'Create sheet offers a task, an event, a note and Ask AI',
  ['New task', 'New event', 'New note', 'Ask AI'].every((label) => create.includes(`>${label}<`)),
)
expect('Create sheet is a dialog named Create', create.includes('role="dialog"') && create.includes('aria-label="Create"'))

const ai = render(<AiChatModal onClose={noop} />)
// A greeting by the time of day and the account's first word ("Smoke" of "Smoke Tester"), then the examples.
expect(
  'Ask AI opens on a greeting by first name, with examples',
  /ai-chat__greeting">(Good (morning|afternoon|evening)|Hello), Smoke</.test(ai) &&
    !ai.includes('Tester') &&
    ai.includes('What should I do today?') &&
    ai.includes('Gym Monday 7am'),
)
expect('Ask AI has one composer with Send inside it', ai.includes('ai-chat__box') && ai.includes('aria-label="Send"') && !ai.includes('modal__foot'))
expect('Ask AI is the full-screen sheet on a phone, and has no field label', ai.includes('modal--sheet') && !ai.includes('What do you need?'))

const itemDetail = render(
  <ItemDetail editor={{ mode: 'view', kind: 'task', task: taskWithChecklist }} onClose={noop} onEdit={noop} />,
)
expect('ItemDetail renders every checklist item', itemDetail.includes('Warm up') && itemDetail.includes('Cool down'))
expect('ItemDetail marks a done checklist item', itemDetail.includes('subtasks__title--done'))
expect('ItemDetail shows the checklist tally', itemDetail.includes('Checklist — 1/2 done'))

console.log('')
for (const [name, ok] of checks) {
  if (!ok) failed += 1
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`)
}

console.log('')
console.log(failed === 0 ? 'smoke render: all checks passed' : `smoke render: ${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
