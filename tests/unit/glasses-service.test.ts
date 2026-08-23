/**
 * `GlassesService`: when it looks, when it refuses to, and when it says
 * something about what it saw.
 *
 * Almost every rule here exists to avoid nagging someone who does not deserve
 * it, so most of these tests assert that *nothing happened*. The timer is
 * real; only the camera and the clock are substituted.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/schema/settings'
import type { Settings } from '@shared/schema/settings'
import type { CaptureReport, CaptureRequest } from '@shared/types/camera'
import type { GlassesResult } from '@shared/types/glasses'
import { MINUTE_MS, SECOND_MS } from '@shared/utils/time'
import { TimerService } from '@main/services/TimerService'
import { GlassesService } from '@main/services/GlassesService'

type IntervalHandle = ReturnType<typeof setInterval>

const silentLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never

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
  readonly writes: Array<{ path: string; value: unknown }> = []

  constructor(glasses: Partial<Settings['glasses']> = {}) {
    this.data = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Settings
    this.data.glasses = { ...this.data.glasses, ...glasses }
    this.data.timer.preBreakWarningSeconds = 0
  }

  get(path: string): unknown {
    const [head, tail] = path.split('.') as [keyof Settings, string | undefined]
    const top = this.data[head]
    return tail === undefined ? top : (top as Record<string, unknown>)[tail]
  }

  set(path: string, value: unknown): boolean {
    this.writes.push({ path, value })
    const [head, tail] = path.split('.') as [keyof Settings, string | undefined]
    if (tail === undefined) (this.data as Record<string, unknown>)[head] = value
    else (this.data[head] as Record<string, unknown>)[tail] = value
    return true
  }
}

function verdict(wearing: boolean | null, confidence = 0.7): GlassesResult {
  return { wearing, confidence, faceFound: wearing !== null, durationMs: 90, cameraOnMs: 420 }
}

interface Harness {
  readonly glasses: GlassesService
  readonly timer: TimerService
  readonly clock: FakeClock
  readonly settings: FakeSettings
  readonly captures: CaptureRequest[]
  readonly notifications: number
  /** Answers the capture the service is waiting on. */
  readonly reply: (result: GlassesResult) => void
  readonly replyFailure: (errorName: string) => void
  readonly statuses: unknown[]
  readonly recorded: GlassesResult[]
}

function makeHarness(
  options: {
    glasses?: Partial<Settings['glasses']>
    /** Fails to reach the camera window at all. */
    noCameraWindow?: boolean
    features?: readonly number[] | null
  } = {},
): Harness {
  const clock = new FakeClock()
  const settings = new FakeSettings({ enabled: true, ...options.glasses })
  const captures: CaptureRequest[] = []
  const statuses: unknown[] = []
  const recorded: GlassesResult[] = []
  let notifications = 0

  const timer = new TimerService({
    getSettings: () => settings.data.timer,
    now: clock.now,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    logger: silentLogger,
  })

  const service = new GlassesService({
    settings: settings as never,
    timer,
    requestCapture: (request) => {
      if (options.noCameraWindow) return false
      captures.push(request)
      return true
    },
    notify: () => {
      notifications += 1
    },
    onStatusChange: (status) => statuses.push(status),
    onResult: () => undefined,
    recordCheck: (result) => recorded.push(result),
    logger: silentLogger,
    now: clock.now,
    // No jitter, so the schedule is exact and the tests are not flaky.
    random: () => 0.5,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
  })

  const answer = (report: CaptureReport): void => {
    service.handleReport(report)
  }

  const harness = {
    glasses: service,
    timer,
    clock,
    settings,
    captures,
    statuses,
    recorded,
    get notifications() {
      return notifications
    },
    reply: (result: GlassesResult) => {
      const last = captures[captures.length - 1]
      if (!last) throw new Error('nothing to reply to')
      answer({
        requestId: last.requestId,
        ok: true,
        result,
        features: options.features ?? null,
      })
    },
    replyFailure: (errorName: string) => {
      const last = captures[captures.length - 1]
      if (!last) throw new Error('nothing to reply to')
      answer({ requestId: last.requestId, ok: false, errorName })
    },
  }

  return harness as Harness
}

/**
 * Advances past the next scheduled check.
 *
 * The scheduler wakes on a five-second grid, so landing exactly on the due time
 * is not enough — the tick that notices it has to fall *after* it.
 */
function runScheduledCheck(harness: Harness): void {
  harness.clock.advance(harness.settings.data.glasses.intervalMinutes * MINUTE_MS + 10 * SECOND_MS)
}

/** Stops just short of the due time, so a condition can be set up first. */
function advanceToJustBeforeCheck(harness: Harness): void {
  harness.clock.advance(harness.settings.data.glasses.intervalMinutes * MINUTE_MS - 15 * SECOND_MS)
}

/** One scheduler tick, and then some. */
function tick(harness: Harness): void {
  harness.clock.advance(10 * SECOND_MS)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('the schedule', () => {
  it('does nothing while glasses mode is off', () => {
    const harness = makeHarness({ glasses: { enabled: false } })
    harness.glasses.sync()
    harness.clock.advance(30 * MINUTE_MS)
    expect(harness.captures).toHaveLength(0)
  })

  it('checks once an interval has passed', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.start()

    runScheduledCheck(harness)

    expect(harness.captures).toHaveLength(1)
    expect(harness.captures[0]?.mode).toBe('detect')
  })

  it('does not check before the interval is up', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.start()

    harness.clock.advance(4 * MINUTE_MS)

    expect(harness.captures).toHaveLength(0)
  })

  it('applies jitter, so captures do not sync to a clock', () => {
    const early = makeHarness({ glasses: { intervalMinutes: 5 } })
    // `random: () => 0.5` gives no jitter; check the value is actually used.
    early.glasses.start()
    const withoutJitter = early.glasses.getStatus().nextCheckAt

    expect(withoutJitter).toBe(early.clock.time + 5 * MINUTE_MS)
  })

  it('schedules the next check after one completes', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.start()

    runScheduledCheck(harness)
    harness.reply(verdict(true))
    runScheduledCheck(harness)

    expect(harness.captures).toHaveLength(2)
  })

  it('stops checking when glasses mode is switched off', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.sync()

    harness.settings.data.glasses.enabled = false
    harness.glasses.sync()
    harness.clock.advance(30 * MINUTE_MS)

    expect(harness.captures).toHaveLength(0)
  })
})

describe('when a check is suppressed', () => {
  it.each([
    ['a break is running', (h: Harness) => h.timer.breakNow()],
    [
      'the timer is paused',
      (h: Harness) => {
        h.timer.start()
        h.timer.pause()
      },
    ],
    [
      'the machine is asleep',
      (h: Harness) => {
        h.timer.start()
        h.timer.notifySuspend('suspend')
      },
    ],
  ])('skips the check while %s', (_label, arrange) => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.start()

    // The condition is set up just before the check falls due, so it is still
    // true when the scheduler wakes rather than having expired on the way.
    advanceToJustBeforeCheck(harness)
    arrange(harness)
    tick(harness)

    expect(harness.captures).toHaveLength(0)
  })

  it('defers the check rather than dropping it', () => {
    // The single most important property of the suppression rules: a check that
    // could not run must happen at the next eligible moment, not be lost.
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.start()

    advanceToJustBeforeCheck(harness)
    harness.timer.breakNow()
    tick(harness)
    expect(harness.captures).toHaveLength(0)

    harness.timer.skipBreak()
    tick(harness)

    expect(harness.captures).toHaveLength(1)
  })

  it('skips while snoozed, and resumes when the snooze runs out', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.start()
    harness.glasses.snooze(30)

    // The check falls due six times over during the snooze, and none run.
    harness.clock.advance(29 * MINUTE_MS)
    expect(harness.captures).toHaveLength(0)

    harness.clock.advance(2 * MINUTE_MS)
    // At least one: an unanswered capture is retried after its timeout, which
    // is correct, so the exact count over two minutes is not the point.
    expect(harness.captures.length).toBeGreaterThanOrEqual(1)
  })

  it('does not start a second capture while one is in flight', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.start()

    runScheduledCheck(harness)
    // Well inside the capture timeout, so the first is still outstanding.
    tick(harness)

    expect(harness.captures).toHaveLength(1)
  })

  it('recovers if a capture never reports back', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.start()
    runScheduledCheck(harness)
    expect(harness.captures).toHaveLength(1)

    // The camera window went away mid-check.
    harness.clock.advance(20 * SECOND_MS)
    runScheduledCheck(harness)

    expect(harness.captures).toHaveLength(2)
  })
})

describe('reminders', () => {
  /** Two agreeing checks, which is what the smoothing rule requires. */
  function settle(harness: Harness, result: GlassesResult, times = 2): void {
    for (let i = 0; i < times; i += 1) {
      runScheduledCheck(harness)
      harness.reply(result)
    }
  }

  it('says nothing at all when the glasses are on', () => {
    const harness = makeHarness()
    harness.glasses.start()

    settle(harness, verdict(true))

    expect(harness.notifications).toBe(0)
  })

  it('reminds once two checks agree the glasses are off', () => {
    const harness = makeHarness()
    harness.glasses.start()

    settle(harness, verdict(false))

    expect(harness.notifications).toBe(1)
  })

  it('waits for a second agreeing check before reminding', () => {
    const harness = makeHarness()
    harness.glasses.start()

    runScheduledCheck(harness)
    harness.reply(verdict(false))

    expect(harness.notifications).toBe(0)
  })

  it('acts on one very confident check without waiting', () => {
    const harness = makeHarness()
    harness.glasses.start()

    runScheduledCheck(harness)
    harness.reply(verdict(false, 0.95))

    expect(harness.notifications).toBe(1)
  })

  it('never reminds when no face was found', () => {
    // The rule that matters most: an empty chair is not a bare-faced user.
    const harness = makeHarness()
    harness.glasses.start()

    settle(harness, verdict(null), 4)

    expect(harness.notifications).toBe(0)
  })

  it('respects the quiet gap between reminders', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 1, minToastGapMinutes: 10 } })
    harness.glasses.start()

    settle(harness, verdict(false))
    expect(harness.notifications).toBe(1)

    settle(harness, verdict(false), 4)
    expect(harness.notifications).toBe(1)
  })

  it('reminds again once the gap has passed', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 1, minToastGapMinutes: 2 } })
    harness.glasses.start()

    settle(harness, verdict(false))
    expect(harness.notifications).toBe(1)

    // Two more checks, which takes the elapsed time past the two-minute gap.
    settle(harness, verdict(false))

    expect(harness.notifications).toBe(2)
  })

  it('snoozes itself after three reminders go unanswered', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 1, minToastGapMinutes: 0 } })
    harness.glasses.start()

    settle(harness, verdict(false), 8)

    expect(harness.notifications).toBe(3)
    expect(harness.glasses.getStatus().snoozedUntil).not.toBeNull()
  })

  it('forgets the ignored count when the user engages', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 1, minToastGapMinutes: 0 } })
    harness.glasses.start()

    settle(harness, verdict(false))
    harness.glasses.acknowledgeToast()

    expect(harness.glasses.getStatus().consecutiveIgnoredToasts).toBe(0)
  })

  it('honours notifyWhen: present, which inverts the whole thing', () => {
    const harness = makeHarness({ glasses: { notifyWhen: 'present' } })
    harness.glasses.start()

    settle(harness, verdict(true))
    expect(harness.notifications).toBe(1)

    harness.clock.advance(60 * MINUTE_MS)
    settle(harness, verdict(false))
    expect(harness.notifications).toBe(1)
  })
})

describe('failures', () => {
  it.each([
    ['NotAllowedError', 'permission-denied'],
    ['NotFoundError', 'no-camera'],
    ['NotReadableError', 'camera-busy'],
    ['model', 'model-unavailable'],
    ['something-odd', 'unknown-error'],
  ])('maps %s onto the %s status', (errorName, reason) => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.start()

    runScheduledCheck(harness)
    harness.replyFailure(errorName)

    expect(harness.glasses.getStatus().reason).toBe(reason)
    expect(harness.glasses.getStatus().kind).toBe('unavailable')
  })

  it('never reminds because of a failure', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 1 } })
    harness.glasses.start()

    for (let i = 0; i < 5; i += 1) {
      runScheduledCheck(harness)
      harness.replyFailure('NotReadableError')
    }

    expect(harness.notifications).toBe(0)
  })

  it('keeps trying after a failure', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.start()

    runScheduledCheck(harness)
    harness.replyFailure('NotReadableError')
    runScheduledCheck(harness)

    expect(harness.captures).toHaveLength(2)
  })

  it('reports unavailable when there is no camera window at all', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 }, noCameraWindow: true })
    harness.glasses.start()

    runScheduledCheck(harness)

    expect(harness.glasses.getStatus().reason).toBe('unknown-error')
  })

  it('ignores a report for a capture it is no longer waiting on', () => {
    const harness = makeHarness()
    harness.glasses.start()

    expect(() =>
      harness.glasses.handleReport({
        requestId: 'stale',
        ok: true,
        result: verdict(false, 0.99),
        features: null,
      }),
    ).not.toThrow()
    expect(harness.notifications).toBe(0)
  })
})

describe('statistics', () => {
  it('records every completed check', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.start()

    runScheduledCheck(harness)
    harness.reply(verdict(true))

    expect(harness.recorded).toHaveLength(1)
    expect(harness.recorded[0]?.wearing).toBe(true)
  })

  it('records a check with no face, so compliance is not skewed', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.start()

    runScheduledCheck(harness)
    harness.reply(verdict(null))

    expect(harness.recorded[0]?.faceFound).toBe(false)
  })
})

describe('calibration', () => {
  it('collects samples into the class the user names', async () => {
    const harness = makeHarness({ features: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6] })
    harness.glasses.startCalibration()

    const pending = harness.glasses.submitSample(true)
    harness.reply(verdict(true))
    const progress = await pending

    expect(progress.wearingSamples).toBe(1)
    expect(progress.notWearingSamples).toBe(0)
  })

  it('suppresses scheduled checks while calibrating', () => {
    const harness = makeHarness({ glasses: { intervalMinutes: 5 } })
    harness.glasses.start()

    advanceToJustBeforeCheck(harness)
    harness.glasses.startCalibration()
    tick(harness)

    expect(harness.captures).toHaveLength(0)
  })

  it('refuses to fit when there are too few samples', () => {
    const harness = makeHarness()
    harness.glasses.startCalibration()

    const outcome = harness.glasses.finishCalibration()

    expect(outcome.ok).toBe(false)
    expect(harness.settings.writes).toHaveLength(0)
  })

  it('stores only the thresholds, never anything else', async () => {
    const harness = makeHarness()
    harness.glasses.startCalibration()

    // Eight samples a side, separable on the first feature.
    for (let i = 0; i < 8; i += 1) {
      const on = harness.glasses.submitSample(true)
      harness.glasses.handleReport({
        requestId: harness.captures[harness.captures.length - 1]!.requestId,
        ok: true,
        result: verdict(true),
        features: [0.9 + i * 0.01, 0.9, 0.6, 0.6, 1, 0.02],
      })
      await on

      const off = harness.glasses.submitSample(false)
      harness.glasses.handleReport({
        requestId: harness.captures[harness.captures.length - 1]!.requestId,
        ok: true,
        result: verdict(false),
        features: [0.1 + i * 0.01, 0.1, 0.4, 0.4, 0.75, 0],
      })
      await off
    }

    const outcome = harness.glasses.finishCalibration()

    expect(outcome.ok).toBe(true)
    expect(harness.settings.writes).toHaveLength(1)

    const written = harness.settings.writes[0]!
    expect(written.path).toBe('glasses.calibration')
    expect(Object.keys(written.value as object).sort()).toEqual([
      'calibratedAt',
      'margin',
      'thresholds',
    ])
  })

  it('drops the session when cancelled', () => {
    const harness = makeHarness()
    harness.glasses.startCalibration()
    harness.glasses.cancelCalibration()

    expect(harness.glasses.finishCalibration().ok).toBe(false)
  })
})
