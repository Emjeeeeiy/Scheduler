/* Dropping a repeating occurrence on another weekday in the Week grid asks
 * first: only this day (the historical detach via scheduleTask), this and
 * following (the series split), or cancel (nothing written). The dialog is
 * SeriesScopeDialog behind its provider; the context writes are mocked.
 * 2026-08-24 is a Monday, the 25th a Tuesday, the 26th a Wednesday. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WeekGrid } from '../src/components/views/WeekGrid.jsx'
import { SeriesScopeProvider } from '../src/components/shell/SeriesScopeDialog.jsx'
import { DRAG_TASK } from '../src/lib/dnd.js'
import { occurrenceId } from '@cadence/shared/recurrence.js'

const MON = '2026-08-24'
const TUE = '2026-08-25'
const WED = '2026-08-26'

const schedule = vi.hoisted(() => ({
  scheduleTask: vi.fn(async () => {}),
  splitTaskSeries: vi.fn(async () => ({ id: 's1', newId: 's2', previous: {}, split: true })),
  moveEvent: vi.fn(async () => {}),
  splitEventSeries: vi.fn(async () => ({ id: 'ev1', newId: 'ev2', previous: {}, split: true })),
}))

const seriesDoc = {
  id: 's1',
  title: 'Club night',
  recurrence: { freq: 'weekly', days: [2], anchor: '2026-08-18', until: null },
}

vi.mock('../src/state/ScheduleContext.jsx', () => ({
  useSchedule: () => ({
    tasksOn: () => [],
    occurrencesOn: () => [],
    eventsInRange: () => [],
    eventsOn: () => [],
    getTag: () => null,
    scheduleTask: schedule.scheduleTask,
    splitTaskSeries: schedule.splitTaskSeries,
    splitEventSeries: schedule.splitEventSeries,
    moveEvent: schedule.moveEvent,
    getSeries: (id) => (id === 's1' ? seriesDoc : null),
    getEventSeries: () => null,
  }),
}))

vi.mock('../src/state/SettingsContext.jsx', () => ({
  useSettings: () => ({ settings: { weekStartsOn: 1, workingHours: null } }),
}))

vi.mock('../src/state/ToastContext.jsx', () => ({
  useToast: () => ({ pushError: vi.fn(), pushUndo: vi.fn() }),
}))

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-08-24T12:00:00'))
  window.matchMedia = vi.fn((query) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  for (const fn of Object.values(schedule)) fn.mockClear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  delete window.matchMedia
})

async function dropOnWednesday() {
  const { container } = render(
    <SeriesScopeProvider>
      <WeekGrid focusKey={MON} onEdit={vi.fn()} onCreate={vi.fn()} onEditEvent={vi.fn()} onCreateEvent={vi.fn()} onFocusDay={vi.fn()} />
    </SeriesScopeProvider>,
  )
  const cell = container.querySelectorAll('.week__allday-cell')[2]
  expect(cell).toBeTruthy()
  await act(async () => {
    fireEvent.drop(cell, {
      dataTransfer: {
        types: [DRAG_TASK],
        getData: () => JSON.stringify({ id: occurrenceId('s1', TUE) }),
        setData: () => {},
      },
    })
  })
  return container
}

describe('WeekGrid — dropping a repeating occurrence on another weekday', () => {
  it('"This and following" splits the series at the dragged occurrence and writes nothing else', async () => {
    await dropOnWednesday()
    expect(screen.getByRole('dialog', { name: 'Move “Club night”?' })).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'This and following' }))
    })

    expect(schedule.splitTaskSeries).toHaveBeenCalledTimes(1)
    const [id, args] = schedule.splitTaskSeries.mock.calls[0]
    expect(id).toBe('s1')
    expect(args.fromKey).toBe(TUE)
    expect(args.patch).toEqual({ date: WED, startMin: null })
    expect(args.recurrence.days).toEqual([3])
    expect(schedule.scheduleTask).not.toHaveBeenCalled()
  })

  it('"Only this one" keeps the historical detach and does not split', async () => {
    await dropOnWednesday()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Only this one' }))
    })
    expect(schedule.scheduleTask).toHaveBeenCalledWith(occurrenceId('s1', TUE), { date: WED, startMin: null })
    expect(schedule.splitTaskSeries).not.toHaveBeenCalled()
  })

  it('Cancel writes nothing at all', async () => {
    await dropOnWednesday()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    })
    expect(schedule.scheduleTask).not.toHaveBeenCalled()
    expect(schedule.splitTaskSeries).not.toHaveBeenCalled()
  })
})
