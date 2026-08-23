/**
 * `StatsService`, driven by a real `TimerService`.
 *
 * "Today" is injected so a test can walk the clock across midnight and check
 * that buckets, pruning and the streak all behave — none of which is testable
 * against the real date.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { STATS_RETENTION_DAYS } from '@shared/constants'
import { DEFAULT_SETTINGS } from '@shared/schema/settings'
import type { Settings } from '@shared/schema/settings'
import { MINUTE_MS, SECOND_MS } from '@shared/utils/time'
import { TimerService } from '@main/services/TimerService'
import { StatsService, type StatsStore } from '@main/services/StatsService'

type IntervalHandle = ReturnType<typeof setInterval>

const silentLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never

class MemoryStore implements StatsStore {
  data = new Map<string, unknown>()
  get(key: string): unknown {
    return this.data.get(key)
  }
  set(key: string, value: unknown): void {
    this.data.set(key, value)
  }
  clear(): void {
    this.data.clear()
  }
}

class BrokenStore implements StatsStore {
  get(): unknown {
    throw new Error('EPERM')
  }
  set(): void {
    throw new Error('EPERM')
  }
  clear(): void {
    throw new Error('EPERM')
  }
}

class FakeClock {
  time = 1_800_000_000_000
  private readonly intervals = new Map<number, { fn: () => void; ms: number; nextAt: number }>()
  private nextId = 1

  now = (): number => this.time

  setInterval = (fn: () => void, ms: number): IntervalHandle => {
    const id = this.nextId++
    this.intervals.set(id, { fn, ms, nextAt: this.time + ms })
    return id as unknown as IntervalHandle
  }

  clearInterval = (handle: IntervalHandle): void => {
    this.intervals.delete(handle as unknown as number)
  }

  advance(ms: number): void {
    const target = this.time + ms
    for (;;) {
      let soonestId: number | null = null
      let soonestAt = Number.POSITIVE_INFINITY
      for (const [id, interval] of this.intervals) {
        if (interval.nextAt <= target && interval.nextAt < soonestAt) {
          soonestId = id
          soonestAt = interval.nextAt
        }
      }
      if (soonestId === null) break
      this.time = soonestAt
      const interval = this.intervals.get(soonestId)
      if (!interval) continue
      interval.nextAt = this.time + interval.ms
      interval.fn()
    }
    this.time = target
  }
}

class FakeSettings {
  readonly data: Settings
  constructor(statsEnabled = true) {
    this.data = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Settings
    this.data.stats.enabled = statsEnabled
    this.data.timer.preBreakWarningSeconds = 0
  }
  get(path: string): unknown {
    const [head, tail] = path.split('.') as [keyof Settings, string | undefined]
    const top = this.data[head]
    return tail === undefined ? top : (top as Record<string, unknown>)[tail]
  }
}

interface Harness {
  readonly stats: StatsService
  readonly timer: TimerService
  readonly clock: FakeClock
  readonly store: MemoryStore
  readonly settings: FakeSettings
  /** Moves the injected calendar day forward without touching the tick clock. */
  setDay: (isoDate: string) => void
}

function makeHarness(options: { statsEnabled?: boolean; store?: StatsStore } = {}): Harness {
  const clock = new FakeClock()
  const settings = new FakeSettings(options.statsEnabled ?? true)
  const store = (options.store ?? new MemoryStore()) as MemoryStore
  let today = new Date(2026, 4, 20, 10, 0, 0)

  const timer = new TimerService({
    getSettings: () => settings.data.timer,
    now: clock.now,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    logger: silentLogger,
  })

  const stats = new StatsService({
    settings: settings as never,
    timer,
    appVersion: '1.0.0',
    store,
    logger: silentLogger,
    now: () => today,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
  })
  stats.start()

  return {
    stats,
    timer,
    clock,
    store,
    settings,
    setDay: (isoDate) => {
      const [year, month, day] = isoDate.split('-').map(Number)
      today = new Date(year ?? 2026, (month ?? 1) - 1, day ?? 1, 10, 0, 0)
    },
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('recording breaks', () => {
  it('counts a completed break', () => {
    const { stats, timer, clock } = makeHarness()
    timer.breakNow()
    clock.advance(20 * SECOND_MS)

    expect(stats.getSummary().breaksCompleted).toBe(1)
    expect(stats.getSummary().breaksSkipped).toBe(0)
  })

  it('counts a skipped break', () => {
    const { stats, timer } = makeHarness()
    timer.breakNow()
    timer.skipBreak()

    expect(stats.getSummary().breaksSkipped).toBe(1)
  })

  it('counts a natural break separately from a taken one', () => {
    const { stats, timer } = makeHarness()
    timer.start()
    timer.notifyIdle(10 * MINUTE_MS)

    const [day] = stats.getDaily()
    expect(day?.naturalBreaks).toBe(1)
    expect(stats.getSummary().breaksCompleted).toBe(0)
  })

  it('records nothing while statistics are off', () => {
    const { stats, timer, clock } = makeHarness({ statsEnabled: false })
    timer.breakNow()
    clock.advance(20 * SECOND_MS)

    expect(stats.getSummary().breaksCompleted).toBe(0)
    expect(stats.getDaily()).toHaveLength(0)
  })
})

describe('the streak', () => {
  it('counts consecutive completed breaks', () => {
    const { stats, timer, clock } = makeHarness()
    for (let i = 0; i < 3; i += 1) {
      timer.breakNow()
      clock.advance(20 * SECOND_MS)
    }
    expect(stats.getSummary().longestStreak).toBe(3)
  })

  it('is broken by a skip, and the best run is remembered', () => {
    const { stats, timer, clock } = makeHarness()
    for (let i = 0; i < 3; i += 1) {
      timer.breakNow()
      clock.advance(20 * SECOND_MS)
    }
    timer.breakNow()
    timer.skipBreak()
    timer.breakNow()
    clock.advance(20 * SECOND_MS)

    expect(stats.getSummary().longestStreak).toBe(3)
  })
})

describe('adherence and compliance', () => {
  it('reports null before there is anything to divide', () => {
    const { stats } = makeHarness()
    expect(stats.getSummary().adherence).toBeNull()
    expect(stats.getSummary().glassesCompliance).toBeNull()
  })

  it('is completed over attempted', () => {
    const { stats, timer, clock } = makeHarness()
    for (let i = 0; i < 3; i += 1) {
      timer.breakNow()
      clock.advance(20 * SECOND_MS)
    }
    timer.breakNow()
    timer.skipBreak()

    expect(stats.getSummary().adherence).toBeCloseTo(0.75, 5)
  })

  it('divides glasses compliance by checks with a face, not by all checks', () => {
    const { stats } = makeHarness()
    const check = (faceFound: boolean, wearing: boolean | null) =>
      stats.recordGlassesCheck({
        faceFound,
        wearing,
        confidence: 0.9,
        durationMs: 300,
        cameraOnMs: 200,
      })

    check(true, true)
    check(true, false)
    // No face: knows nothing, so it must not count against the user.
    check(false, null)
    check(false, null)

    expect(stats.getSummary().glassesCompliance).toBeCloseTo(0.5, 5)
  })
})

describe('screen time', () => {
  it('banks what the timer accumulated', () => {
    const { stats, timer, clock } = makeHarness()
    timer.start()
    clock.advance(12 * MINUTE_MS)

    expect(stats.getSummary().screenTimeMs).toBe(12 * MINUTE_MS)
  })

  it('does not count the same span twice', () => {
    const { stats, timer, clock } = makeHarness()
    timer.start()
    clock.advance(5 * MINUTE_MS)
    stats.getSummary()
    clock.advance(5 * MINUTE_MS)

    expect(stats.getSummary().screenTimeMs).toBe(10 * MINUTE_MS)
  })
})

describe('days', () => {
  it('keeps a separate bucket per calendar day', () => {
    const harness = makeHarness()
    harness.timer.breakNow()
    harness.clock.advance(20 * SECOND_MS)

    harness.setDay('2026-05-21')
    harness.timer.breakNow()
    harness.clock.advance(20 * SECOND_MS)

    const daily = harness.stats.getDaily()
    expect(daily).toHaveLength(2)
    expect(daily[0]?.day).toBe('2026-05-20')
    expect(daily[1]?.day).toBe('2026-05-21')
  })

  it('returns a full window, including days with no activity', () => {
    const harness = makeHarness()
    harness.timer.breakNow()
    harness.clock.advance(20 * SECOND_MS)

    const week = harness.stats.getRecent(7)
    expect(week).toHaveLength(7)
    expect(week.at(-1)?.day).toBe('2026-05-20')
    expect(week[0]?.breaksCompleted).toBe(0)
    expect(week.at(-1)?.breaksCompleted).toBe(1)
  })

  it('drops anything past the retention window', () => {
    const harness = makeHarness()
    harness.timer.breakNow()
    harness.clock.advance(20 * SECOND_MS)
    expect(harness.stats.getDaily()).toHaveLength(1)

    // Far enough ahead that the first bucket falls out of the window.
    harness.setDay('2026-07-20')
    harness.timer.breakNow()
    harness.clock.advance(20 * SECOND_MS)

    const daily = harness.stats.getDaily()
    expect(daily).toHaveLength(1)
    expect(daily[0]?.day).toBe('2026-07-20')
  })

  it('keeps a day exactly at the edge of the window', () => {
    const harness = makeHarness()
    harness.timer.breakNow()
    harness.clock.advance(20 * SECOND_MS)

    const edge = new Date(2026, 4, 20)
    edge.setDate(edge.getDate() + STATS_RETENTION_DAYS - 1)
    harness.setDay(
      `${edge.getFullYear()}-${String(edge.getMonth() + 1).padStart(2, '0')}-${String(edge.getDate()).padStart(2, '0')}`,
    )
    harness.timer.breakNow()
    harness.clock.advance(20 * SECOND_MS)

    expect(harness.stats.getDaily()).toHaveLength(2)
  })
})

describe('persistence', () => {
  it('writes buckets to the store', () => {
    const { stats, timer, clock, store } = makeHarness()
    timer.breakNow()
    clock.advance(20 * SECOND_MS)
    stats.getSummary()

    const persisted = store.get('daily') as Record<string, { breaksCompleted: number }>
    expect(persisted['2026-05-20']?.breaksCompleted).toBe(1)
  })

  it('reads them back, streak and all', () => {
    const first = makeHarness()
    for (let i = 0; i < 2; i += 1) {
      first.timer.breakNow()
      first.clock.advance(20 * SECOND_MS)
    }
    first.stats.dispose()

    const second = makeHarness({ store: first.store })
    expect(second.stats.getSummary().breaksCompleted).toBe(2)
    expect(second.stats.getSummary().longestStreak).toBe(2)
  })

  it.each([
    ['a string', 'nonsense'],
    ['null', null],
    ['an array', []],
  ])('starts empty when the store holds %s', (_label, value) => {
    const store = new MemoryStore()
    store.set('daily', value)
    const { stats } = makeHarness({ store })
    expect(stats.getDaily()).toHaveLength(0)
  })

  it('ignores malformed buckets and keys but keeps the good ones', () => {
    const store = new MemoryStore()
    store.set('daily', {
      '2026-05-19': { breaksCompleted: 4, breaksSkipped: 1 },
      '2026-05-18': 'not a bucket',
      'not-a-date': { breaksCompleted: 99 },
      '2026-05-17': { breaksCompleted: -3, breaksSkipped: 'lots' },
    })

    const { stats } = makeHarness({ store })
    const daily = stats.getDaily()

    expect(daily.map((day) => day.day)).toEqual(['2026-05-17', '2026-05-19'])
    expect(stats.getSummary().breaksCompleted).toBe(4)
    // The out-of-range values fell back to zero rather than poisoning the total.
    expect(daily[0]?.breaksCompleted).toBe(0)
  })

  it('keeps working when the store cannot be read or written', () => {
    const { stats, timer, clock } = makeHarness({ store: new BrokenStore() })
    expect(() => {
      timer.breakNow()
      clock.advance(20 * SECOND_MS)
    }).not.toThrow()
    expect(stats.getSummary().breaksCompleted).toBe(1)
  })
})

describe('export and clear', () => {
  it('exports the summary and the history together', () => {
    const { stats, timer, clock } = makeHarness()
    timer.breakNow()
    clock.advance(20 * SECOND_MS)

    const exported = stats.export()
    expect(exported.appVersion).toBe('1.0.0')
    expect(exported.retentionDays).toBe(STATS_RETENTION_DAYS)
    expect(exported.summary.breaksCompleted).toBe(1)
    expect(exported.daily).toHaveLength(1)
  })

  it('clears everything, including the streak', () => {
    const { stats, timer, clock, store } = makeHarness()
    for (let i = 0; i < 3; i += 1) {
      timer.breakNow()
      clock.advance(20 * SECOND_MS)
    }

    stats.clear()

    expect(stats.getDaily()).toHaveLength(0)
    expect(stats.getSummary().longestStreak).toBe(0)
    expect(store.data.size).toBe(0)
  })

  it('does not resurrect screen time accumulated before the clear', () => {
    const { stats, timer, clock } = makeHarness()
    timer.start()
    clock.advance(10 * MINUTE_MS)

    stats.clear()

    expect(stats.getSummary().screenTimeMs).toBe(0)
  })
})
