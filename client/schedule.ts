export interface Memory {
  s: number
  d: number
  last: number
  // Cards first studied before the daily limit existed do not have this.
  first?: number | undefined
  learning: boolean
  due: number
}
// A new card has no review history yet.
export type CardMemory = Memory | { [name in keyof Memory]?: undefined }
export type Grade = 1 | 2 | 3 | 4
const isGrade = (value: unknown): value is Grade => ([1, 2, 3, 4] as unknown[]).includes(value)
const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)
export function cleanMemory(value: unknown): CardMemory {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw Error('Invalid memory')
  }
  const input = value as Record<string, unknown>
  if (!Object.keys(input).length) {
    return {}
  }
  const { s, d, last, first, learning, due } = input
  if (
    !finite(s) ||
    s <= 0 ||
    !finite(d) ||
    d < 1 ||
    d > 10 ||
    !finite(last) ||
    (first !== undefined && !finite(first)) ||
    typeof learning !== 'boolean' ||
    !finite(due)
  ) {
    throw Error('Invalid memory')
  }
  return { s, d, last, ...(first !== undefined && { first }), learning, due }
}
// FSRS-6 defaults from github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm
const w = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
  0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
] as const
const initial = (grade: Grade) => w[4] - Math.exp(w[5] * (grade - 1)) + 1
const clamp = (d: number) => Math.max(1, Math.min(10, d))
const day = 86400000
export function schedule({
  memory,
  grade,
  now = Date.now(),
}: {
  memory: CardMemory
  grade: unknown
  now?: number
}): Memory {
  if (!isGrade(grade)) {
    throw Error('Invalid rating')
  }
  let s: number,
    d: number,
    first = memory.first
  if (!memory.s) {
    first = now
    s = w[grade - 1]!
    d = clamp(initial(grade))
  } else {
    ;({ s, d } = memory)
    const elapsed = Math.max(0, Math.floor((now - memory.last) / day))
    const recall = (1 + ((0.9 ** (-1 / w[20]) - 1) * elapsed) / s) ** -w[20]
    if (!elapsed) {
      const gain = Math.exp(w[17] * (grade - 3 + w[18])) * s ** -w[19]
      s *= grade === 1 ? gain : Math.max(1, gain)
    } else if (grade === 1) {
      const lapse = w[11] * d ** -w[12] * ((s + 1) ** w[13] - 1) * Math.exp(w[14] * (1 - recall))
      s = Math.min(lapse, s / Math.exp(w[17] * w[18]))
    } else {
      const bonus = grade === 2 ? w[15] : grade === 4 ? w[16] : 1
      s *= 1 + Math.exp(w[8]) * (11 - d) * s ** -w[9] * Math.expm1(w[10] * (1 - recall)) * bonus
    }
    d = clamp(w[7] * initial(4) + (1 - w[7]) * (d - (w[6] * (grade - 3) * (10 - d)) / 9))
  }
  s = Math.max(0.001, Math.min(36500, s))
  // One short learning step. At 90% retention the interval in days equals stability.
  const minutes = grade === 1 ? 1 : grade === 2 && (!memory.last || memory.learning) ? 6 : 0
  return {
    s,
    d,
    last: now,
    first,
    learning: !!minutes,
    due: now + (minutes * 60000 || Math.max(1, Math.round(s)) * day),
  }
}
// Due reviews come first, then the new cards still allowed today. The day starts at local midnight.
export function studyQueue<T extends { hidden?: number; memory: CardMemory }>({
  cards,
  limit,
  now = Date.now(),
}: {
  cards: T[]
  limit: number
  now?: number
}): T[] {
  const today = new Date(now).setHours(0, 0, 0, 0)
  const started = cards.filter((c) => (c.memory.first ?? 0) >= today).length
  const active = cards.filter((c) => !c.hidden)
  const dueAt = (c: T) => c.memory.due ?? Infinity
  return [
    ...active.filter((c) => dueAt(c) <= now).toSorted((a, b) => dueAt(a) - dueAt(b)),
    ...active.filter((c) => !c.memory.due).slice(0, Math.max(0, limit - started)),
  ]
}
