import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { occurrenceId } from '@cadence/shared/recurrence.js'
import { occurrenceMoveSplit, seriesMoveQuestion } from '../src/lib/seriesDragScope.js'

// 2026-08-24 is a Monday; 2026-08-25 a Tuesday, 2026-08-26 a Wednesday.
const TUE = '2026-08-25'
const WED = '2026-08-26'
const series = {
  id: 's1',
  title: 'Club night',
  recurrence: { freq: 'weekly', days: [2], anchor: '2026-08-24', until: null },
}
const getSeries = (id) => (id === 's1' ? series : null)

describe('occurrenceMoveSplit', () => {
  it('targets a repeating occurrence dropped on another weekday', () => {
    const target = occurrenceMoveSplit({ id: occurrenceId('s1', TUE), getSeries, toKey: WED })
    assert.equal(target.seriesId, 's1')
    assert.equal(target.fromKey, TUE)
    assert.deepEqual(target.recurrence.days, [3])
  })

  it('leaves a same-weekday drop alone — the silent detach stays the answer there', () => {
    assert.equal(
      occurrenceMoveSplit({ id: occurrenceId('s1', TUE), getSeries, toKey: '2026-09-01' }),
      null,
    )
  })

  it('leaves ordinary documents, unknown series and bad targets alone', () => {
    assert.equal(occurrenceMoveSplit({ id: 'plain-task', getSeries, toKey: WED }), null)
    assert.equal(occurrenceMoveSplit({ id: occurrenceId('gone', TUE), getSeries, toKey: WED }), null)
    assert.equal(occurrenceMoveSplit({ id: occurrenceId('s1', TUE), getSeries, toKey: null }), null)
    assert.equal(occurrenceMoveSplit({ id: occurrenceId('s1', TUE), getSeries: null, toKey: WED }), null)
  })
})

describe('seriesMoveQuestion', () => {
  it('names the old pattern, the new one and its first day', () => {
    const target = occurrenceMoveSplit({ id: occurrenceId('s1', TUE), getSeries, toKey: WED })
    const question = seriesMoveQuestion(target, 'event')
    assert.equal(question.title, 'Move “Club night”?')
    assert.match(question.message, /every tuesday/)
    assert.match(question.message, /every wednesday/)
    assert.match(question.message, /Wed, Aug 26/)
    assert.match(question.message, /everything before it stays as it was/)
  })
})
