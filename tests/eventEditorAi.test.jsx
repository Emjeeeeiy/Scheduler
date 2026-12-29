/* EventEditor's AI enrichment — the event twin of taskEditorEnrichment's
 * contract: Apply all fills only fields still empty (a note the person
 * already typed is never overwritten, and its AI twin is not even offered),
 * the tag suggestion applies only on its own "Use X?" tap, and an
 * unverified account is told where the suggestions would have been and
 * asked nothing. Schedule/Settings/Auth contexts are mocked, and
 * enrichEventAi directly — aiClient.test.jsx covers the fetch contract.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEditor } from '../src/components/editors/EventEditor.jsx'
import { enrichEventAi } from '../src/lib/aiClient.js'

vi.mock('../src/state/ToastContext.jsx', () => ({
  useToast: () => ({ pushError: vi.fn(), pushSuccess: vi.fn(), pushUndo: vi.fn() }),
}))

vi.mock('../src/state/SettingsContext.jsx', () => ({
  useSettings: () => ({ settings: { workingHours: null } }),
}))

vi.mock('../src/state/ScheduleContext.jsx', () => ({
  useSchedule: () => ({
    addEvent: vi.fn(),
    updateEvent: vi.fn(),
    removeEvent: vi.fn(),
    restoreItem: vi.fn(),
    tags: [{ id: 'health', name: 'Health' }],
    events: [],
    tasksOn: () => [],
    eventsOn: () => [],
  }),
}))

vi.mock('../src/lib/aiClient.js', () => ({
  enrichEventAi: vi.fn(),
}))

const mockAuth = { emailVerified: true, resendVerification: vi.fn(async () => true) }
vi.mock('../src/state/AuthContext.jsx', () => ({
  useAuth: () => mockAuth,
}))

const AI_RESULT = {
  tagId: 'health',
  durationMin: 60,
  startMin: 9 * 60,
  notes: 'AI note that must never appear',
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-15T09:00:00'))
  enrichEventAi.mockResolvedValue(AI_RESULT)
  mockAuth.emailVerified = true
  mockAuth.resendVerification.mockReset()
  mockAuth.resendVerification.mockResolvedValue(true)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function typeTitle(value) {
  fireEvent.change(screen.getByLabelText('Title'), { target: { value } })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500)
  })
}

describe('EventEditor — AI enrichment', () => {
  it('offers only the fields still empty, and Apply all never touches a note already written', async () => {
    render(<EventEditor editor={{ mode: 'create', draft: {} }} onClose={vi.fn()} />)

    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'My own note' } })
    await typeTitle('Dentist appointment')

    expect(screen.getByText('AI suggestions')).toBeTruthy()
    expect(screen.queryByText('AI note that must never appear')).toBeNull()

    fireEvent.click(screen.getByText('Apply all'))

    expect(screen.getByLabelText('Notes').value).toBe('My own note')
    expect(screen.getByLabelText(/Start time/).value).toBe('09:00')
    // The suggested length becomes the form's end time, not a silent hour.
    expect(screen.getByLabelText(/End time/).value).toBe('10:00')
  })

  it('offers the tag on its own button, and takes it only when tapped', async () => {
    render(<EventEditor editor={{ mode: 'create', draft: {} }} onClose={vi.fn()} />)
    await typeTitle('Dentist appointment')

    const useTag = screen.getByRole('button', { name: 'Use Health?' })
    expect(useTag).toBeTruthy()
    fireEvent.click(useTag)
    // Taken: the empty tag field now holds the suggestion, so it is gone.
    expect(screen.queryByRole('button', { name: 'Use Health?' })).toBeNull()
  })

  it('shows nothing when enrichEventAi cannot be reached', async () => {
    enrichEventAi.mockResolvedValue(null)
    render(<EventEditor editor={{ mode: 'create', draft: {} }} onClose={vi.fn()} />)
    await typeTitle('Dentist appointment')
    expect(screen.queryByText('AI suggestions')).toBeNull()
  })
})

describe('EventEditor — before the email address is confirmed', () => {
  it('says suggestions are off where they would have appeared, and asks the server nothing', async () => {
    mockAuth.emailVerified = false
    render(<EventEditor editor={{ mode: 'create', draft: {} }} onClose={vi.fn()} />)
    await typeTitle('Dentist appointment')

    expect(screen.getByText(/Confirm your email address to get AI suggestions/, { exact: false })).toBeTruthy()
    expect(enrichEventAi).not.toHaveBeenCalled()
    expect(screen.queryByText('AI suggestions')).toBeNull()
  })
})
