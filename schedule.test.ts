import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanMemory, schedule, studyQueue, type CardMemory } from './client/schedule.ts'
const now = 1700000000000,
  day = 86400000
const rate = (grade: number, memory: CardMemory = {}, time = now) =>
  schedule({ grade, memory, now: time })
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
  const [hard, good, easy] = ([2, 3, 4] as const).map((g) => rate(g, card, card.due).due) as [
    number,
    number,
    number,
  ]
  assert.ok(hard < good && good < easy)
  assert.ok(rate(3, card, now + 20 * day).s > rate(3, card, card.due).s)
})
test('the daily limit counts new cards started today and never holds back due reviews', () => {
  const started = { id: 'started', memory: rate(3) }
  const fresh = [1, 2, 3].map((id) => ({ id, memory: {} }))
  const late = { id: 'late', memory: rate(3, {}, now - 5 * day) }
  const ids = (limit: number, time = now) =>
    studyQueue({
      cards: [...fresh, started, late] as { id: number | string; memory: CardMemory }[],
      limit,
      now: time,
    }).map((c) => c.id)
  assert.deepEqual(ids(3), ['late', 1, 2])
  assert.deepEqual(ids(1), ['late'])
  assert.deepEqual(ids(Infinity), ['late', 1, 2, 3])
  assert.deepEqual(ids(1, now + day), ['late', 1])
  assert.equal(rate(3, started.memory, now + 2 * day).first, now)
})
test('cleanMemory validates empty, current and legacy review memory', () => {
  assert.deepEqual(cleanMemory({}), {})
  const full = rate(3)
  assert.deepEqual(cleanMemory({ ...full, extra: 'ignored' }), full)
  const { first: _, ...legacy } = full
  assert.deepEqual(cleanMemory(legacy), legacy)
  for (const bad of [
    null,
    [],
    { s: 0, d: 5, last: now, learning: false, due: now },
    { s: 2, d: 11, last: now, learning: false, due: now },
    { s: 2, d: 5, last: now, first: 'bad', learning: false, due: now },
    { s: 2, d: 5, last: now, learning: 'no', due: now },
    { due: now },
  ]) {
    assert.throws(() => cleanMemory(bad), /Invalid memory/)
  }
})
