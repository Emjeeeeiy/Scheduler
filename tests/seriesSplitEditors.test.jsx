/* The scope choice in TaskEditor/EventEditor: editing one day of a series
 * defaults to that day only (the historical detach), and "This and
 * following" routes the save to splitTaskSeries/splitEventSeries with the
 * occurrence's own date as the split point — the editor never writes the
 * split itself. A series edit's "From today onward" splits at today. The
 * context writes are mocked; the pure split math is pinned in
 * recurrence.test.js. */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TaskEditor } from '../src/components/editors/TaskEditor.jsx'
import { EventEditor } from '../src/components/editors/EventEditor.jsx'

const schedule = vi.hoisted(() => ({
  addTask: vi.fn(async () => ({ id: 't-new' })),
  updateTask: vi.fn(async () => {}),
  removeTask: vi.fn(async () => {}),
  splitTaskSeries: vi.fn(async () => ({ id: 's1', newId: 's2', previous: {}, split: true })),
  addEvent: vi.fn(async () => ({ id: 'e-new' })),
  updateEvent: vi.fn(async () => {}),
  removeEvent: vi.fn(async () => {}),
  splitEventSeries: vi.fn(async () => ({ id: 'ev1', newId: 'ev2', previous: {}, split: true })),
  restoreItem: vi.fn(async () => {}),
  addTemplate: vi.fn(async () => ({ id: 'tpl' })),
  pushUndo: vi.fn(),
  pushError: vi.fn(),
  pushSuccess: vi.fn(),
}))

vi.mock('../src/state/ScheduleContext.jsx', () => ({
  DEFAULT_DURATION_MIN: 30,
  useSchedule: () => ({
    addTask: schedule.addTask,
    updateTask: schedule.updateTask,
    removeTask: schedule.removeTask,
    splitTaskSeries: schedule.splitTaskSeries,
    addEvent: schedule.addEvent,
    updateEvent: schedule.updateEvent,
    removeEvent: schedule.removeEvent,
    splitEventSeries: schedule.splitEventSeries,
    restoreItem: schedule.restoreItem,
    addTemplate: schedule.addTemplate,
    tags: [],
    tasks: [],
    events: [],
    getSeries: () => null,
    tasksOn: () => [],
    eventsOn: () => [],
  }),
}))

vi.mock('../src/state/ToastContext.jsx', () => ({
  useToast: () => ({ pushError: schedule.pushError, pushSuccess: schedule.pushSuccess, pushUndo: schedule.pushUndo }),
}))

vi.mock('../src/state/SettingsContext.jsx', () => ({
  useSettings: () => ({ settings: { weekStartsOn: 1, workingHours: null } }),
}))

const mockAuth = { emailVerified: true, resendVerification: vi.fn(async () => true) }
vi.mock('../src/state/AuthContext.jsx', () => ({
  useAuth: () => mockAuth,
}))

vi.mock('../src/lib/aiClient.js', () => ({
  enrichTaskAi: vi.fn(async () => null),
  enrichEventAi: vi.fn(async () => null),
}))

// A Tuesday (2026-08-25), ten in the morning local — the day the reported
// case is edited on.
const TUE = '2026-08-25'
const WED = '2026-08-26'
const TUESDAY_RULE = { freq: 'weekly', days: [2], anchor: '2026-08-18', until: null }

const taskOccurrence = {
  id: 's1~2026-08-25',
  seriesId: 's1',
  occurrenceDate: TUE,
  title: 'Club night',
  notes: '',
  date: TUE,
  startMin: 18 * 60,
  durationMin: 359,
  tagId: null,
  done: false,
  completedAt: null,
  priority: 'normal',
  pinned: false,
  blockedBy: [],
  subtasks: [],
  recurrence: TUESDAY_RULE,
  overrides: {},
}

const eventOccurrence = {
  id: 'ev1~2026-08-25',
  seriesId: 'ev1',
  occurrenceDate: TUE,
  title: 'Club night',
  notes: '',
  startDate: TUE,
  endDate: TUE,
  startMin: 18 * 60,
  endMin: 1439,
  durationMin: 359,
  tagId: null,
  recurrence: TUESDAY_RULE,
  overrides: {},
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-08-25T10:00:00'))
  for (const fn of Object.values(schedule)) fn.mockClear()
  schedule.splitTaskSeries.mockResolvedValue({ id: 's1', newId: 's2', previous: {}, split: true })
  schedule.splitEventSeries.mockResolvedValue({ id: 'ev1', newId: 'ev2', previous: {}, split: true })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Clicks Save (labelled "Save this day" for an occurrence) and lets the
    async save settle before the assertions read the mock calls. */
async function save() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Save( this day)?$/ }))
  })
}

describe('TaskEditor — series scope', () => {
  it('saving one day only detaches it, as before, and never splits', async () => {
    render(<TaskEditor editor={{ mode: 'edit', task: taskOccurrence }} onClose={vi.fn()} />)
    await save()
    expect(schedule.updateTask).toHaveBeenCalledTimes(1)
    expect(schedule.splitTaskSeries).not.toHaveBeenCalled()
  })

  it('"This and following" splits at the occurrence, moving the weekday with the new date', async () => {
    render(<TaskEditor editor={{ mode: 'edit', task: taskOccurrence }} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/Date/), { target: { value: WED } })
    fireEvent.click(screen.getByRole('button', { name: 'This and following' }))
    // The preview says what the split will do before it writes.
    expect(screen.getByText(/Earlier days stay as they were\. From Wed, Aug 26: every wednesday\./)).toBeTruthy()

    await save()

    expect(schedule.splitTaskSeries).toHaveBeenCalledTimes(1)
    const [id, args] = schedule.splitTaskSeries.mock.calls[0]
    expect(id).toBe('s1')
    expect(args.fromKey).toBe(TUE)
    expect(args.patch.date).toBe(WED)
    expect(args.recurrence.days).toEqual([3])
    expect(schedule.updateTask).not.toHaveBeenCalled()
    expect(schedule.pushUndo).toHaveBeenCalledTimes(1)
  })

  it('a series edit with "From today onward" splits at today, past ticks untouched by the call', async () => {
    const seriesTask = { ...taskOccurrence, id: 's1', seriesId: undefined, occurrenceDate: undefined, date: '2026-08-18' }
    render(<TaskEditor editor={{ mode: 'edit', task: seriesTask }} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'From today onward' }))
    await save()

    expect(schedule.splitTaskSeries).toHaveBeenCalledTimes(1)
    expect(schedule.splitTaskSeries.mock.calls[0][1].fromKey).toBe(TUE)
    expect(schedule.updateTask).not.toHaveBeenCalled()
  })
})

describe('EventEditor — series scope', () => {
  it('"This and following" splits the event series at the occurrence', async () => {
    render(<EventEditor editor={{ mode: 'edit', event: eventOccurrence }} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/Starts/), { target: { value: WED } })
    fireEvent.click(screen.getByRole('button', { name: 'This and following' }))
    await save()

    expect(schedule.splitEventSeries).toHaveBeenCalledTimes(1)
    const [id, args] = schedule.splitEventSeries.mock.calls[0]
    expect(id).toBe('ev1')
    expect(args.fromKey).toBe(TUE)
    expect(args.recurrence.days).toEqual([3])
    expect(schedule.updateEvent).not.toHaveBeenCalled()
    expect(schedule.pushUndo).toHaveBeenCalledTimes(1)
  })

  it('saving one day only detaches it, as before', async () => {
    render(<EventEditor editor={{ mode: 'edit', event: eventOccurrence }} onClose={vi.fn()} />)
    await save()
    expect(schedule.updateEvent).toHaveBeenCalledTimes(1)
    expect(schedule.splitEventSeries).not.toHaveBeenCalled()
  })
})
