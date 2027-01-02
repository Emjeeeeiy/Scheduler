import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  bestDayOfWeek,
  dayStats,
  focusByTag,
  focusStatsFor,
  isSeriesTemplate,
  openBlockers,
  overdueTasks,
  rangeStats,
  rollUpTags,
  summarize,
  summarizePeriod,
  summaryDigest,
  tagBreakdown,
  upcomingTasks,
} from '@cadence/shared/stats.js'
import { weekdayOf } from '@cadence/shared/date.js'

const timed = (id, date, startMin, durationMin, done = false, tagId = null) => ({
  id,
  date,
  startMin,
  durationMin,
  done,
  tagId,
  createdAt: 0,
})

const allDay = (id, date, done = false) => ({
  id,
  date,
  startMin: null,
  durationMin: 30,
  done,
  tagId: null,
  createdAt: 0,
})

describe('dayStats', () => {
  it('counts only timed tasks toward planned hours', () => {
    // An all-day item is a commitment to a day, not to a span of hours —
    // folding it into the totals would make "planned" meaningless.
    const stats = dayStats([timed('a', '2026-08-24', 540, 60), allDay('b', '2026-08-24')])
    assert.equal(stats.plannedMin, 60)
    assert.equal(stats.count, 2)
  })

  it('tracks completion separately from planning', () => {
    const stats = dayStats([
      timed('a', '2026-08-24', 540, 60, true),
      timed('b', '2026-08-24', 660, 30),
    ])
    assert.equal(stats.plannedMin, 90)
    assert.equal(stats.completedMin, 60)
    assert.equal(stats.remainingMin, 30)
    assert.equal(stats.doneCount, 1)
    assert.equal(stats.openCount, 1)
  })

  it('is all zeroes for an empty day', () => {
    const stats = dayStats([])
    assert.equal(stats.plannedMin, 0)
    assert.equal(stats.count, 0)
  })
})

describe('summarize', () => {
  it('reports an empty range as undefined, not 0%', () => {
    // Averaging an empty day in as zero would quietly punish deliberate rest.
    const totals = summarize(rangeStats(() => [], ['2026-08-24', '2026-08-25']))
    assert.equal(totals.completionRate, null)
    assert.equal(totals.hourRate, null)
  })

  it('adds up a range', () => {
    const byDate = new Map([
      ['2026-08-24', [timed('a', '2026-08-24', 540, 60, true)]],
      ['2026-08-25', [timed('b', '2026-08-25', 540, 60)]],
    ])
    const totals = summarize(
      rangeStats((key) => byDate.get(key) ?? [], ['2026-08-24', '2026-08-25']),
    )
    assert.equal(totals.plannedMin, 120)
    assert.equal(totals.completedMin, 60)
    assert.equal(totals.completionRate, 0.5)
    assert.equal(totals.hourRate, 0.5)
  })
})

describe('tagBreakdown', () => {
  const tags = [{ id: 'work', name: 'Work', color: 'var(--tag-blue)' }]

  it('reports untagged work rather than dropping it', () => {
    const rows = tagBreakdown(
      [timed('a', '2026-08-24', 540, 120, false, 'work'), timed('b', '2026-08-24', 700, 60)],
      tags,
    )
    assert.equal(rows.length, 2)
    assert.equal(rows[0].tag.name, 'Work') // largest first
    assert.equal(rows[1].tag.name, 'Untagged')
  })

  it('survives a tag id with no matching tag doc', () => {
    const rows = tagBreakdown([timed('a', '2026-08-24', 540, 60, false, 'ghost')], [])
    assert.equal(rows.length, 1)
    assert.equal(rows[0].plannedMin, 60)
  })
})

describe('overdueTasks', () => {
  it('finds open tasks whose day has passed', () => {
    const out = overdueTasks(
      [
        timed('past-open', '2026-08-20', 540, 60),
        timed('past-done', '2026-08-20', 600, 60, true),
        timed('today', '2026-08-24', 540, 60),
        timed('future', '2026-08-25', 540, 60),
        { id: 'inbox', date: null, startMin: null, durationMin: 30, done: false, createdAt: 0 },
      ],
      '2026-08-24',
    )
    assert.deepEqual(
      out.map((t) => t.id),
      ['past-open'],
    )
  })

  it('never piles up a repeating task’s own anchor document', () => {
    // Missing Tuesday's run is not work left behind; it is a day of a habit
    // that comes back on its own, not something for the overdue list to carry.
    const out = overdueTasks(
      [{ ...timed('habit', '2026-08-20', 540, 60), recurrence: { days: [0, 1, 2, 3, 4, 5, 6] } }],
      '2026-08-24',
    )
    assert.equal(out.length, 0)
  })
})

describe('isSeriesTemplate', () => {
  it('is true only for a rule document, not one of its expanded days', () => {
    const rule = { recurrence: { days: [1] } }
    assert.equal(isSeriesTemplate(rule), true)
    assert.equal(isSeriesTemplate({ ...rule, occurrenceDate: '2026-08-24' }), false)
    assert.equal(isSeriesTemplate({ recurrence: null }), false)
  })
})

describe('upcomingTasks', () => {
  it('skips blocks that have already finished today', () => {
    const out = upcomingTasks(
      [
        timed('done-earlier', '2026-08-24', 8 * 60, 60), // ends 09:00
        timed('in-progress', '2026-08-24', 9 * 60 + 30, 60), // ends 10:30
        timed('later', '2026-08-24', 14 * 60, 60),
        timed('tomorrow', '2026-08-25', 9 * 60, 60),
      ],
      '2026-08-24',
      10 * 60, // it is 10:00
      5,
    )
    assert.deepEqual(
      out.map((t) => t.id),
      ['in-progress', 'later', 'tomorrow'],
    )
  })

  it('honours the limit', () => {
    const out = upcomingTasks(
      [
        timed('a', '2026-08-25', 540, 60),
        timed('b', '2026-08-26', 540, 60),
        timed('c', '2026-08-27', 540, 60),
      ],
      '2026-08-24',
      0,
      2,
    )
    assert.equal(out.length, 2)
  })
})

describe('focusStatsFor', () => {
  const sessions = [
    { date: '2026-08-24', minutes: 25, tagId: 'work' },
    { date: '2026-08-24', minutes: 25, tagId: 'work' },
    { date: '2026-08-25', minutes: 25, tagId: 'personal' },
    { date: '2026-09-01', minutes: 25, tagId: null },
  ]

  it('sums minutes and counts rounds within the given day keys', () => {
    assert.deepEqual(focusStatsFor(sessions, ['2026-08-24']), { minutes: 50, count: 2 })
    assert.deepEqual(focusStatsFor(sessions, ['2026-08-24', '2026-08-25']), { minutes: 75, count: 3 })
  })

  it('is zero for a range with nothing in it', () => {
    assert.deepEqual(focusStatsFor(sessions, ['2020-01-01']), { minutes: 0, count: 0 })
    assert.deepEqual(focusStatsFor([], ['2026-08-24']), { minutes: 0, count: 0 })
  })
})

describe('focusByTag', () => {
  it('groups minutes by tag, largest first, reporting untagged rather than dropping it', () => {
    const sessions = [
      { tagId: 'work', minutes: 25 },
      { tagId: 'work', minutes: 25 },
      { tagId: 'personal', minutes: 10 },
      { tagId: null, minutes: 90 },
    ]
    const rows = focusByTag(sessions, [{ id: 'work', name: 'Work' }, { id: 'personal', name: 'Personal' }])
    assert.deepEqual(
      rows.map((r) => [r.tag.name, r.minutes]),
      [['Untagged', 90], ['Work', 50], ['Personal', 10]],
    )
  })
})

describe('openBlockers', () => {
  const all = [
    timed('a', '2026-08-24', 540, 60, false),
    timed('b', '2026-08-24', 600, 60, true),
  ]

  it('is empty when a task has no blockers', () => {
    assert.deepEqual(openBlockers({ blockedBy: [] }, all), [])
    assert.deepEqual(openBlockers({}, all), [])
  })

  it('only reports blockers that still exist and are not done', () => {
    const blocked = openBlockers({ blockedBy: ['a', 'b', 'missing'] }, all)
    assert.deepEqual(
      blocked.map((t) => t.id),
      ['a'],
    )
  })

  it('is empty once every blocker is done', () => {
    assert.deepEqual(openBlockers({ blockedBy: ['b'] }, all), [])
  })
})

describe('rollUpTags', () => {
  const TAGS = [
    { id: 'work', name: 'Work', parentId: null },
    { id: 'deep', name: 'Deep work', parentId: 'work' },
    { id: 'deeper', name: 'Deeper still', parentId: 'deep' },
    { id: 'home', name: 'Home', parentId: null },
  ]

  it('folds a child into its parent instead of listing both', () => {
    const rows = tagBreakdown(
      [
        timed('a', '2026-08-24', 540, 60, false, 'work'),
        timed('b', '2026-08-24', 600, 30, false, 'deep'),
      ],
      TAGS,
    )
    const rolled = rollUpTags(rows, TAGS)
    assert.equal(rolled.length, 1)
    assert.equal(rolled[0].tag.name, 'Work')
    assert.equal(rolled[0].plannedMin, 90)
    assert.equal(rolled[0].count, 2)
  })

  it('climbs the whole chain, not just one level', () => {
    const rows = tagBreakdown([timed('a', '2026-08-24', 540, 45, false, 'deeper')], TAGS)
    const rolled = rollUpTags(rows, TAGS)
    assert.equal(rolled[0].id, 'work')
    assert.equal(rolled[0].plannedMin, 45)
  })

  it('leaves a top-level tag and untagged work alone', () => {
    const rows = tagBreakdown(
      [timed('a', '2026-08-24', 540, 60, false, 'home'), timed('b', '2026-08-24', 600, 30)],
      TAGS,
    )
    const rolled = rollUpTags(rows, TAGS)
    assert.deepEqual(
      rolled.map((r) => r.tag.name).sort(),
      ['Home', 'Untagged'],
    )
  })

  it('sums completed minutes alongside planned', () => {
    const rows = tagBreakdown(
      [
        timed('a', '2026-08-24', 540, 60, true, 'work'),
        timed('b', '2026-08-24', 600, 60, false, 'deep'),
      ],
      TAGS,
    )
    assert.equal(rollUpTags(rows, TAGS)[0].completedMin, 60)
  })

  it('terminates on a cycle rather than climbing forever', () => {
    // ScheduleContext already breaks loops before anything gets here, but a
    // pure module callable on any list should not hang on bad input.
    const looped = [
      { id: 'a', name: 'A', parentId: 'b' },
      { id: 'b', name: 'B', parentId: 'a' },
    ]
    const rows = tagBreakdown([timed('t', '2026-08-24', 540, 30, false, 'a')], looped)
    const rolled = rollUpTags(rows, looped)
    assert.equal(rolled.length, 1)
    assert.equal(rolled[0].plannedMin, 30)
  })

  it('is sorted largest first, like tagBreakdown itself', () => {
    const rows = tagBreakdown(
      [
        timed('a', '2026-08-24', 540, 15, false, 'work'),
        timed('b', '2026-08-24', 600, 120, false, 'home'),
      ],
      TAGS,
    )
    assert.deepEqual(
      rollUpTags(rows, TAGS).map((r) => r.tag.name),
      ['Home', 'Work'],
    )
  })
})

describe('bestDayOfWeek', () => {
  // Weekdays are derived through weekdayOf rather than hardcoded, for the
  // same reason date.js warns against `new Date('YYYY-MM-DD')` — the shape of
  // a key says nothing about which day it lands on.
  const row = (key, count, doneCount) => ({ key, count, doneCount, plannedMin: 0, completedMin: 0 })

  it('picks the weekday that finishes the largest share of its work', () => {
    const rows = [
      row('2026-08-24', 2, 2),
      row('2026-08-31', 2, 2),
      row('2026-08-25', 2, 0),
      row('2026-09-01', 2, 0),
    ]
    const best = bestDayOfWeek(rows)
    assert.equal(best.day, weekdayOf('2026-08-24'))
    assert.equal(best.rate, 1)
  })

  it('ignores a weekday with too little history to mean anything', () => {
    const rows = [row('2026-08-24', 1, 1), row('2026-08-25', 4, 3)]
    assert.equal(bestDayOfWeek(rows).day, weekdayOf('2026-08-25'))
  })

  it('is null when no weekday clears the minimum', () => {
    assert.equal(bestDayOfWeek([row('2026-08-24', 1, 1)]), null)
    assert.equal(bestDayOfWeek([]), null)
  })

  it('aggregates a weekday across the range rather than ranking single days', () => {
    // One hit and three misses on the same weekday is 25%, not a perfect day
    // sitting beside a bad one.
    assert.equal(bestDayOfWeek([row('2026-08-24', 1, 1), row('2026-08-31', 3, 0)]).rate, 0.25)
  })
})

describe('summarizePeriod', () => {
  // 2026-08-24 is a Monday (see the prompt tests in apiHandlers.test.jsx).
  const TAGS = [
    { id: 'work', name: 'Work', color: 'var(--color-tag-blue)' },
    { id: 'health', name: 'Health', color: 'var(--color-tag-red)' },
  ]
  const byDay = (map) => (key) => map[key] ?? []
  const conference = {
    id: 'e1',
    title: 'Conference',
    startDate: '2026-08-25',
    endDate: '2026-08-26',
    startMin: null,
    durationMin: null,
    tagId: null,
  }

  it('totals a past-to-today range, with events kept out of the task figures', () => {
    const tasksOn = byDay({
      '2026-08-23': [timed('p', '2026-08-23', 540, 60, true)],
      '2026-08-24': [
        timed('a', '2026-08-24', 540, 60, true, 'work'),
        timed('b', '2026-08-24', 660, 30, false, 'work'),
      ],
      '2026-08-25': [allDay('c', '2026-08-25')],
      '2026-08-26': [timed('d', '2026-08-26', 540, 120, true, 'health')],
    })
    const eventsOn = byDay({
      '2026-08-25': [conference],
      '2026-08-26': [
        conference,
        { id: 'e2', title: 'Dentist', startDate: '2026-08-26', endDate: '2026-08-26', startMin: 840, durationMin: 60, tagId: null },
      ],
    })
    const summary = summarizePeriod({
      from: '2026-08-24',
      to: '2026-08-26',
      tasksOn,
      eventsOn,
      tags: TAGS,
      today: '2026-08-26',
    })

    assert.equal(summary.direction, 'current')
    assert.equal(summary.total.count, 4)
    assert.equal(summary.total.doneCount, 2)
    assert.equal(summary.total.plannedMin, 210)
    assert.equal(summary.total.completedMin, 180)
    assert.equal(summary.total.completionRate, 0.5)
    // The previous equal period (Aug 21–23) completed its only task, so the
    // delta is 50 points down from 100%.
    assert.equal(summary.previous.count, 1)
    assert.equal(summary.delta.completionPoints, -50)
    assert.deepEqual(summary.busiestDay, { key: '2026-08-26', plannedMin: 120, count: 1 })
    // Monday's open task and Tuesday's all-day task are both still open.
    assert.equal(summary.overdueCount, 2)
    // Today: 15h window − 2h task − 1h timed event = 12h free.
    assert.equal(summary.freeMin, 720)
    assert.equal(summary.byTag[0].tag.name, 'Health')
    assert.equal(summary.byTag[0].plannedMin, 120)
    // The multi-day conference appears on two days but is one event, and it
    // is nowhere in the task totals above.
    assert.equal(summary.events.count, 2)
    assert.equal(summary.events.list[0].title, 'Conference')
    assert.match(summary.takeaway, /You completed 2 of 4 tasks \(50%\)/)
    assert.match(summary.takeaway, /50 points down/)
  })

  it('reads a future range ahead: scheduled load, no completion', () => {
    const tasksOn = byDay({ '2026-08-27': [timed('f', '2026-08-27', 600, 60)] })
    const summary = summarizePeriod({
      from: '2026-08-27',
      to: '2026-08-28',
      tasksOn,
      eventsOn: () => [],
      tags: TAGS,
      today: '2026-08-26',
    })
    assert.equal(summary.direction, 'future')
    assert.equal(summary.total.count, 1)
    assert.deepEqual(summary.busiestDay, { key: '2026-08-27', plannedMin: 60, count: 1 })
    assert.equal(summary.freeMin, 840 + 900)
    assert.equal(summary.overdueCount, 0)
    assert.match(summary.takeaway, /You have 1 task scheduled \(1h planned\)/)
  })

  it('scales a tag weekly goal to the period length, and leaves goal-less tags null', () => {
    const goalTags = [
      { id: 'health', name: 'Health', color: 'var(--color-tag-red)', goalMinutes: 180 },
      { id: 'work', name: 'Work', color: 'var(--color-tag-blue)' },
    ]
    const summary = summarizePeriod({
      from: '2026-08-24',
      to: '2026-08-30',
      tasksOn: byDay({
        '2026-08-24': [timed('a', '2026-08-24', 540, 60, true, 'health'), timed('b', '2026-08-24', 660, 60, false, 'work')],
      }),
      eventsOn: () => [],
      tags: goalTags,
      today: '2026-08-30',
    })
    const health = summary.byTag.find((r) => r.tag.name === 'Health')
    const work = summary.byTag.find((r) => r.tag.name === 'Work')
    assert.equal(health.goalMin, 180) // one week, the goal as-is
    assert.equal(work.goalMin, null)

    const long = summarizePeriod({
      from: '2026-08-24',
      to: '2026-09-22',
      tasksOn: byDay({ '2026-08-24': [timed('a', '2026-08-24', 540, 60, true, 'health')] }),
      eventsOn: () => [],
      tags: goalTags,
      today: '2026-09-22',
    })
    assert.equal(long.byTag.find((r) => r.tag.name === 'Health')?.goalMin, 771)
  })

  it('collects journal notes by their day, in day order, capped', () => {
    const notes = [
      { id: 'n2', title: 'Second', dayKey: '2026-08-26' },
      { id: 'n1', title: 'First', dayKey: '2026-08-24' },
      { id: 'n0', title: 'Before', dayKey: '2026-08-20' },
      { id: 'n9', title: 'Undated', dayKey: null },
    ]
    const summary = summarizePeriod({
      from: '2026-08-24',
      to: '2026-08-26',
      tasksOn: () => [],
      eventsOn: () => [],
      tags: TAGS,
      notes,
      today: '2026-08-26',
    })
    assert.equal(summary.journal.count, 2)
    assert.deepEqual(summary.journal.list.map((n) => n.id), ['n1', 'n2'])
  })

  it('reports an empty past range as nothing to summarize, rate undefined', () => {
    const summary = summarizePeriod({
      from: '2026-08-24',
      to: '2026-08-25',
      tasksOn: () => [],
      eventsOn: () => [],
      tags: TAGS,
      today: '2026-08-26',
    })
    assert.equal(summary.direction, 'past')
    assert.equal(summary.total.count, 0)
    assert.equal(summary.total.completionRate, null)
    assert.equal(summary.busiestDay, null)
    assert.match(summary.takeaway, /Nothing was scheduled/)
  })
})

describe('summaryDigest', () => {
  it('renders the computed figures as lines the advice pass can quote', () => {
    const summary = summarizePeriod({
      from: '2026-08-24',
      to: '2026-08-30',
      tasksOn: (key) =>
        key === '2026-08-24'
          ? [timed('a', '2026-08-24', 540, 120, true, 'health'), timed('b', '2026-08-24', 660, 60, false, 'work')]
          : [],
      eventsOn: (key) =>
        key === '2026-08-25'
          ? [{ id: 'e1', title: 'Dentist', startDate: '2026-08-25', endDate: '2026-08-25', startMin: 840, durationMin: 60, tagId: null }]
          : [],
      tags: [
        { id: 'health', name: 'Health', color: 'var(--color-tag-red)', goalMinutes: 180 },
        { id: 'work', name: 'Work', color: 'var(--color-tag-blue)' },
      ],
      notes: [{ id: 'n1', title: 'Exercise log', dayKey: '2026-08-24' }],
      today: '2026-08-30',
    })
    const digest = summaryDigest(summary)
    assert.match(digest, /Period: 2026-08-24 to 2026-08-30 \(7 days, current\)/)
    assert.match(digest, /Tasks: 2 planned \(3h planned\), 1 done \(2h done\), 50% complete, 1 still open/)
    assert.match(digest, /- Health: 2h planned, 2h done \(goal 3h for this period\)/)
    assert.match(digest, /Events \(1\): Dentist \(2026-08-25, 2:00 PM\)/)
    assert.match(digest, /Journal notes in this period \(1\): “Exercise log” \(2026-08-24\)/)
    assert.match(digest, /Takeaway: You completed 1 of 2 tasks/)
  })

  it('is empty for no summary', () => {
    assert.equal(summaryDigest(null), '')
  })

  it('names real completed and open task titles, and labels free time a total', () => {
    const summary = summarizePeriod({
      from: '2026-08-24',
      to: '2026-08-25',
      tasksOn: (key) =>
        key === '2026-08-24'
          ? [
              { ...timed('a', '2026-08-24', 540, 60, true, 'work'), title: 'Ship report' },
              { ...timed('b', '2026-08-24', 660, 60, false, 'work'), title: 'Book flights' },
            ]
          : [],
      eventsOn: () => [],
      tags: [{ id: 'work', name: 'Work', color: 'var(--color-tag-blue)' }],
      today: '2026-08-26',
    })
    const digest = summaryDigest(summary)
    assert.match(digest, /Completed tasks: “Ship report”/)
    assert.match(digest, /Still open: “Book flights”/)
  })

  it('labels free time as a period total, not a per-day window', () => {
    const summary = summarizePeriod({
      from: '2026-08-27',
      to: '2026-08-28',
      tasksOn: () => [],
      eventsOn: () => [],
      tags: [],
      today: '2026-08-26',
    })
    assert.match(summaryDigest(summary), /total across the period/)
  })
})
