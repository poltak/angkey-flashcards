import { test } from 'node:test'
import assert from 'node:assert/strict'
import { schedule } from './public/schedule.js'
const now = 1700000000000,
  day = 86400000
const rate = (grade, memory = {}, time = now) => schedule({ grade, memory, now: time })
test('initial learning steps and 90% intervals', () => {
  assert.deepEqual(
    [1, 2, 3, 4].map((g) => rate(g).due - now),
    [60000, 360000, 2 * day, 8 * day],
  )
  assert.throws(() => rate(0))
})
test('same-day success graduates and a later lapse returns to learning', () => {
  const first = rate(1)
  const good = rate(3, first, first.due)
  assert.ok(good.s > first.s && !good.learning)
  const later = rate(3, good, good.due)
  const lapse = rate(1, later, later.due)
  assert.ok(later.s > good.s && lapse.s < later.s && lapse.learning)
  assert.equal(lapse.due, later.due + 60000)
})
test('recall intervals grow with grade and stale reviews use elapsed time', () => {
  const card = rate(3)
  const intervals = [2, 3, 4].map((g) => rate(g, card, card.due).due)
  assert.ok(intervals[0] < intervals[1] && intervals[1] < intervals[2])
  assert.ok(rate(3, card, now + 20 * day).s > rate(3, card, card.due).s)
})
