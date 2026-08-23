/**
 * The 20-20-20 state machine, exercised transition by transition.
 *
 * Time is injected, never mocked globally: `FakeClock` owns both the clock and
 * the interval scheduler, so a test can advance time with ticks firing (the
 * machine running normally) or jump time without them (the machine asleep).
 * That distinction is what makes the sleep/wake cases testable at all.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/schema/settings'
import type { TimerSettings } from '@shared/schema/settings'
import type { TimerSnapshot } from '@shared/types/timer'
import { MINUTE_MS, SECOND_MS } from '@shared/utils/time'
import { TimerService } from '@main/services/TimerService'

type IntervalHandle = ReturnType<typeof setInterval>

class FakeClock {
  private time = 1_800_000_000_000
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

  /** Moves time forward, firing every interval that falls due along the way. */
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

  /**
   * Moves time forward without firing any interval — what happens while the
   * machine is suspended, and the case a tick-counting timer gets wrong.
   */
  jump(ms: number): void {
    this.time += ms
    for (const interval of this.intervals.values()) interval.nextAt = this.time + interval.ms
  }

  activeIntervals(): number {
    return this.intervals.size
  }
}

const silentLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
  verbose: vi.fn(),
  silly: vi.fn(),
  log: vi.fn(),
} as never

interface Harness {
  readonly timer: TimerService
  readonly clock: FakeClock
  readonly settings: TimerSettings
  readonly events: {
    state: TimerSnapshot[]
    phaseChange: Array<{ from: string; to: string }>
    preBreak: number
    breakStarted: number
    breakEnded: Array<{ outcome: string }>
    naturalBreak: Array<{ awayMs: number; source: string }>
  }
}

function makeTimer(overrides: Partial<TimerSettings> = {}): Harness {
  const clock = new FakeClock()
  const settings: TimerSettings = { ...DEFAULT_SETTINGS.timer, ...overrides }

  const timer = new TimerService({
    getSettings: () => settings,
    now: clock.now,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    logger: silentLogger,
  })

  const events: Harness['events'] = {
    state: [],
    phaseChange: [],
    preBreak: 0,
    breakStarted: 0,
    breakEnded: [],
    naturalBreak: [],
  }

  timer.on('state', (snapshot) => events.state.push(snapshot))
  timer.on('phaseChange', ({ from, to }) => events.phaseChange.push({ from, to }))
  timer.on('preBreak', () => (events.preBreak += 1))
  timer.on('breakStarted', () => (events.breakStarted += 1))
  timer.on('breakEnded', ({ outcome }) => events.breakEnded.push({ outcome }))
  timer.on('naturalBreak', (payload) => events.naturalBreak.push(payload))

  return { timer, clock, settings, events }
}

/** Twenty minutes of work, a twenty-second break, no heads-up window. */
function plainTimer(overrides: Partial<TimerSettings> = {}): Harness {
  return makeTimer({ preBreakWarningSeconds: 0, ...overrides })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('IDLE', () => {
  it('starts in IDLE with nothing counting', () => {
    const { timer } = plainTimer()
    const snapshot = timer.getSnapshot()
    expect(snapshot.phase).toBe('IDLE')
    expect(snapshot.remainingMs).toBe(0)
    expect(snapshot.endsAt).toBeNull()
  })

  it('start() begins a full work interval', () => {
    const { timer, events } = plainTimer()
    timer.start()

    const snapshot = timer.getSnapshot()
    expect(snapshot.phase).toBe('WORK')
    expect(snapshot.remainingMs).toBe(20 * MINUTE_MS)
    expect(snapshot.totalMs).toBe(20 * MINUTE_MS)
    expect(snapshot.progress).toBe(0)
    expect(events.phaseChange).toEqual([{ from: 'IDLE', to: 'WORK' }])
  })

  it.each([
    ['pause', (t: TimerService) => t.pause()],
    ['resume', (t: TimerService) => t.resume()],
    ['skipBreak', (t: TimerService) => t.skipBreak()],
    ['postpone', (t: TimerService) => t.postpone(5)],
  ])('%s does nothing from IDLE', (_label, act) => {
    const { timer } = plainTimer()
    act(timer)
    expect(timer.getSnapshot().phase).toBe('IDLE')
  })

  it('breakNow() from IDLE goes straight to BREAK', () => {
    const { timer, events } = plainTimer()
    timer.breakNow()
    expect(timer.getSnapshot().phase).toBe('BREAK')
    expect(events.phaseChange).toEqual([{ from: 'IDLE', to: 'BREAK' }])
  })

  it('togglePause() from IDLE starts the timer', () => {
    const { timer } = plainTimer()
    timer.togglePause()
    expect(timer.getSnapshot().phase).toBe('WORK')
  })

  it('start() is a no-op when already running', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.advance(5 * MINUTE_MS)
    timer.start()
    expect(timer.getSnapshot().remainingMs).toBe(15 * MINUTE_MS)
  })

  it('stop() returns to IDLE and stops the interval', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    expect(clock.activeIntervals()).toBe(1)

    timer.stop()

    expect(timer.getSnapshot().phase).toBe('IDLE')
    expect(clock.activeIntervals()).toBe(0)
  })
})

describe('WORK countdown', () => {
  it('counts down in real time', () => {
    const { timer, clock } = plainTimer()
    timer.start()

    clock.advance(5 * MINUTE_MS)
    expect(timer.getSnapshot().remainingMs).toBe(15 * MINUTE_MS)

    clock.advance(10 * MINUTE_MS)
    expect(timer.getSnapshot().remainingMs).toBe(5 * MINUTE_MS)
    expect(timer.getSnapshot().progress).toBeCloseTo(0.75, 5)
  })

  it('stays accurate when a tick fires late', () => {
    // The whole reason the machine stores a deadline instead of counting ticks:
    // one interval callback that arrives 8 seconds late must not cost 8 seconds.
    const { timer, clock } = plainTimer()
    timer.start()

    clock.jump(8 * SECOND_MS) // time passed, no tick fired
    clock.advance(250) // the next tick finally lands

    expect(timer.getSnapshot().remainingMs).toBe(20 * MINUTE_MS - 8 * SECOND_MS - 250)
  })

  it('fires the break when the interval runs out', () => {
    const { timer, clock, events } = plainTimer()
    timer.start()
    clock.advance(20 * MINUTE_MS)

    expect(timer.getSnapshot().phase).toBe('BREAK')
    expect(timer.getSnapshot().remainingMs).toBe(20 * SECOND_MS)
    expect(events.breakStarted).toBe(1)
  })

  it('never reports a negative remaining time', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.jump(60 * MINUTE_MS)
    expect(timer.getSnapshot().remainingMs).toBeGreaterThanOrEqual(0)
  })
})

describe('PRE_BREAK', () => {
  it('opens the heads-up window in the final seconds of work', () => {
    const { timer, clock, events } = makeTimer({ preBreakWarningSeconds: 30 })
    timer.start()

    clock.advance(19 * MINUTE_MS + 29 * SECOND_MS)
    expect(timer.getSnapshot().phase).toBe('WORK')

    clock.advance(2 * SECOND_MS)
    expect(timer.getSnapshot().phase).toBe('PRE_BREAK')
    expect(events.preBreak).toBe(1)
  })

  it('keeps counting toward the same work deadline, so the ring does not jump', () => {
    const { timer, clock } = makeTimer({ preBreakWarningSeconds: 30 })
    timer.start()
    clock.advance(19 * MINUTE_MS + 40 * SECOND_MS)

    const snapshot = timer.getSnapshot()
    expect(snapshot.phase).toBe('PRE_BREAK')
    expect(snapshot.totalMs).toBe(20 * MINUTE_MS)
    expect(snapshot.remainingMs).toBe(20 * SECOND_MS)
  })

  it('skips the heads-up window entirely when it is set to zero', () => {
    const { timer, clock, events } = makeTimer({ preBreakWarningSeconds: 0 })
    timer.start()
    clock.advance(20 * MINUTE_MS)

    expect(events.preBreak).toBe(0)
    expect(timer.getSnapshot().phase).toBe('BREAK')
  })

  it('starts in PRE_BREAK when the warning is longer than the work interval', () => {
    const { timer } = makeTimer({ workMinutes: 1, preBreakWarningSeconds: 120 })
    timer.start()
    expect(timer.getSnapshot().phase).toBe('PRE_BREAK')
  })

  it('runs into the break when the heads-up window expires', () => {
    const { timer, clock } = makeTimer({ preBreakWarningSeconds: 30 })
    timer.start()
    clock.advance(20 * MINUTE_MS)
    expect(timer.getSnapshot().phase).toBe('BREAK')
  })
})

describe('BREAK', () => {
  it('completes on its own and returns to a fresh work interval', () => {
    const { timer, clock, events } = plainTimer()
    timer.start()
    clock.advance(20 * MINUTE_MS)
    clock.advance(20 * SECOND_MS)

    expect(events.breakEnded).toEqual([{ outcome: 'completed' }])
    expect(timer.getSnapshot().phase).toBe('WORK')
    expect(timer.getSnapshot().remainingMs).toBe(20 * MINUTE_MS)
  })

  it('records a skip as a skip', () => {
    const { timer, clock, events } = plainTimer()
    timer.start()
    clock.advance(20 * MINUTE_MS)

    timer.skipBreak()

    expect(events.breakEnded).toEqual([{ outcome: 'skipped' }])
    expect(timer.getSnapshot().phase).toBe('WORK')
    expect(timer.getSnapshot().remainingMs).toBe(20 * MINUTE_MS)
  })

  it('runs the full cycle repeatedly', () => {
    const { timer, clock, events } = plainTimer()
    timer.start()

    for (let cycle = 0; cycle < 3; cycle += 1) {
      clock.advance(20 * MINUTE_MS)
      clock.advance(20 * SECOND_MS)
    }

    expect(events.breakStarted).toBe(3)
    expect(events.breakEnded).toHaveLength(3)
    expect(events.breakEnded.every((entry) => entry.outcome === 'completed')).toBe(true)
  })

  it('breakNow() during work starts a break immediately', () => {
    const { timer, clock, events } = plainTimer()
    timer.start()
    clock.advance(3 * MINUTE_MS)

    timer.breakNow()

    expect(timer.getSnapshot().phase).toBe('BREAK')
    expect(timer.getSnapshot().remainingMs).toBe(20 * SECOND_MS)
    expect(events.breakStarted).toBe(1)
  })

  it('breakNow() during a break does nothing', () => {
    const { timer, clock, events } = plainTimer()
    timer.breakNow()
    clock.advance(5 * SECOND_MS)

    timer.breakNow()

    expect(events.breakStarted).toBe(1)
    expect(timer.getSnapshot().remainingMs).toBe(15 * SECOND_MS)
  })
})

describe('skip armed during work', () => {
  it('skips the break that is coming, without starting it', () => {
    const { timer, clock, events } = plainTimer()
    timer.start()
    clock.advance(5 * MINUTE_MS)

    timer.skipBreak()
    expect(timer.isSkipArmed()).toBe(true)
    expect(timer.getSnapshot().phase).toBe('WORK')

    clock.advance(15 * MINUTE_MS)

    expect(events.breakStarted).toBe(0)
    expect(events.breakEnded).toEqual([{ outcome: 'skipped' }])
    expect(timer.getSnapshot().phase).toBe('WORK')
    expect(timer.isSkipArmed()).toBe(false)
  })

  it('only skips one break', () => {
    const { timer, clock, events } = plainTimer()
    timer.start()
    timer.skipBreak()

    clock.advance(20 * MINUTE_MS) // skipped
    clock.advance(20 * MINUTE_MS) // this one happens

    expect(events.breakStarted).toBe(1)
  })

  it('is cleared by taking a break early', () => {
    const { timer } = plainTimer()
    timer.start()
    timer.skipBreak()
    timer.breakNow()
    expect(timer.isSkipArmed()).toBe(false)
  })
})

describe('postpone', () => {
  it('pushes the break back by the requested minutes', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.advance(20 * MINUTE_MS)

    expect(timer.postpone(5)).toBe(true)

    const snapshot = timer.getSnapshot()
    expect(snapshot.phase).toBe('WORK')
    expect(snapshot.remainingMs).toBe(5 * MINUTE_MS)
    expect(snapshot.postponesUsed).toBe(1)
  })

  it('works from the heads-up window too', () => {
    const { timer, clock } = makeTimer({ preBreakWarningSeconds: 30 })
    timer.start()
    clock.advance(19 * MINUTE_MS + 40 * SECOND_MS)
    expect(timer.getSnapshot().phase).toBe('PRE_BREAK')

    expect(timer.postpone(2)).toBe(true)
    expect(timer.getSnapshot().remainingMs).toBe(2 * MINUTE_MS)
  })

  it.each([2, 5, 10] as const)('accepts a %s-minute postpone', (minutes) => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.advance(20 * MINUTE_MS)
    expect(timer.postpone(minutes)).toBe(true)
    expect(timer.getSnapshot().remainingMs).toBe(minutes * MINUTE_MS)
  })

  it('stops at the consecutive cap and says so', () => {
    const { timer, clock } = plainTimer({ maxPostpones: 3 })
    timer.start()

    for (let attempt = 0; attempt < 3; attempt += 1) {
      clock.advance(timer.getSnapshot().remainingMs)
      expect(timer.postpone(2)).toBe(true)
    }

    clock.advance(timer.getSnapshot().remainingMs)
    expect(timer.getSnapshot().canPostpone).toBe(false)
    expect(timer.postpone(2)).toBe(false)
    expect(timer.getSnapshot().phase).toBe('BREAK')
  })

  it('resets the count once a break is actually taken', () => {
    const { timer, clock } = plainTimer({ maxPostpones: 3 })
    timer.start()
    clock.advance(20 * MINUTE_MS)
    timer.postpone(2)
    expect(timer.getSnapshot().postponesUsed).toBe(1)

    clock.advance(2 * MINUTE_MS)
    clock.advance(20 * SECOND_MS) // break completes

    expect(timer.getSnapshot().postponesUsed).toBe(0)
    expect(timer.getSnapshot().canPostpone).toBe(true)
  })

  it('resets the count when a break is skipped', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.advance(20 * MINUTE_MS)
    timer.postpone(2)
    clock.advance(2 * MINUTE_MS)

    timer.skipBreak()

    expect(timer.getSnapshot().postponesUsed).toBe(0)
  })

  it('is refused during work', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.advance(MINUTE_MS)
    expect(timer.postpone(5)).toBe(false)
  })

  it('is refused outright when the cap is zero', () => {
    const { timer, clock } = plainTimer({ maxPostpones: 0 })
    timer.start()
    clock.advance(20 * MINUTE_MS)
    expect(timer.getSnapshot().canPostpone).toBe(false)
    expect(timer.postpone(2)).toBe(false)
  })
})

describe('manual pause', () => {
  it('freezes the countdown and remembers where it was', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.advance(7 * MINUTE_MS)

    timer.pause()
    const paused = timer.getSnapshot()
    expect(paused.phase).toBe('PAUSED')
    expect(paused.remainingMs).toBe(13 * MINUTE_MS)
    expect(paused.resumePhase).toBe('WORK')
    expect(paused.endsAt).toBeNull()

    clock.advance(30 * MINUTE_MS)
    expect(timer.getSnapshot().remainingMs).toBe(13 * MINUTE_MS)
  })

  it('resumes with exactly the time that was left', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.advance(7 * MINUTE_MS)
    timer.pause()
    clock.advance(30 * MINUTE_MS)

    timer.resume()

    expect(timer.getSnapshot().phase).toBe('WORK')
    expect(timer.getSnapshot().remainingMs).toBe(13 * MINUTE_MS)
  })

  it('pauses and resumes a break', () => {
    const { timer, clock } = plainTimer()
    timer.breakNow()
    clock.advance(5 * SECOND_MS)

    timer.pause()
    expect(timer.getSnapshot().resumePhase).toBe('BREAK')

    clock.advance(MINUTE_MS)
    timer.resume()

    expect(timer.getSnapshot().phase).toBe('BREAK')
    expect(timer.getSnapshot().remainingMs).toBe(15 * SECOND_MS)
  })

  it('stops the interval while paused and restarts it on resume', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    timer.pause()
    expect(clock.activeIntervals()).toBe(0)

    timer.resume()
    expect(clock.activeIntervals()).toBe(1)
  })

  it('ignores a second pause and a resume while running', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.advance(MINUTE_MS)
    timer.pause()
    timer.pause()
    expect(timer.getSnapshot().remainingMs).toBe(19 * MINUTE_MS)

    timer.resume()
    timer.resume()
    expect(timer.getSnapshot().phase).toBe('WORK')
  })

  it('togglePause() flips both ways', () => {
    const { timer } = plainTimer()
    timer.start()
    timer.togglePause()
    expect(timer.getSnapshot().phase).toBe('PAUSED')
    timer.togglePause()
    expect(timer.getSnapshot().phase).toBe('WORK')
  })
})

describe('sleep and wake', () => {
  it('auto-pauses on suspend', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.advance(5 * MINUTE_MS)

    timer.notifySuspend('suspend')

    const snapshot = timer.getSnapshot()
    expect(snapshot.phase).toBe('AUTO_PAUSED')
    expect(snapshot.autoPauseReason).toBe('suspend')
    expect(snapshot.remainingMs).toBe(15 * MINUTE_MS)
  })

  it('a short nap just resumes where it left off', () => {
    const { timer, clock, events } = plainTimer()
    timer.start()
    clock.advance(5 * MINUTE_MS)

    timer.notifySuspend('suspend')
    clock.jump(2 * MINUTE_MS)
    timer.notifyResume()

    expect(timer.getSnapshot().phase).toBe('WORK')
    expect(timer.getSnapshot().remainingMs).toBe(15 * MINUTE_MS)
    expect(events.breakStarted).toBe(0)
  })

  it('does not fire a spurious break on waking', () => {
    // Acceptance criterion: sleeping and waking must not produce a break out of
    // nowhere or a broken countdown.
    const { timer, clock, events } = plainTimer()
    timer.start()
    clock.advance(2 * MINUTE_MS)

    timer.notifySuspend('suspend')
    clock.jump(8 * 60 * MINUTE_MS) // eight hours
    timer.notifyResume()

    expect(events.breakStarted).toBe(0)
    expect(timer.getSnapshot().phase).toBe('WORK')
    expect(timer.getSnapshot().remainingMs).toBe(20 * MINUTE_MS)
  })

  it.each([
    ['reset', 'WORK', 20 * MINUTE_MS],
    ['breakNow', 'BREAK', 20 * SECOND_MS],
    ['resume', 'WORK', 15 * MINUTE_MS],
  ] as const)(
    'onWakeBehavior=%s puts a long sleep into %s',
    (behavior, expectedPhase, expectedRemaining) => {
      const { timer, clock } = plainTimer({ onWakeBehavior: behavior })
      timer.start()
      clock.advance(5 * MINUTE_MS)

      timer.notifySuspend('suspend')
      clock.jump(60 * MINUTE_MS)
      timer.notifyResume()

      expect(timer.getSnapshot().phase).toBe(expectedPhase)
      expect(timer.getSnapshot().remainingMs).toBe(expectedRemaining)
    },
  )

  it('counts a long sleep as a natural break', () => {
    const { timer, clock, events } = plainTimer({ idleResetSeconds: 180 })
    timer.start()

    timer.notifySuspend('suspend')
    clock.jump(30 * MINUTE_MS)
    timer.notifyResume()

    expect(events.naturalBreak).toHaveLength(1)
    expect(events.naturalBreak[0]?.source).toBe('wake')
    expect(events.naturalBreak[0]?.awayMs).toBe(30 * MINUTE_MS)
  })

  it('does not count a brief lock as a natural break', () => {
    const { timer, clock, events } = plainTimer({ idleResetSeconds: 180 })
    timer.start()

    timer.notifySuspend('lock')
    clock.jump(60 * SECOND_MS)
    timer.notifyResume()

    expect(events.naturalBreak).toHaveLength(0)
  })

  it('handles lock and unlock the same way as suspend and resume', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.advance(5 * MINUTE_MS)

    timer.notifySuspend('lock')
    expect(timer.getSnapshot().autoPauseReason).toBe('lock')

    clock.jump(30 * SECOND_MS)
    timer.notifyResume()

    expect(timer.getSnapshot().phase).toBe('WORK')
    expect(timer.getSnapshot().remainingMs).toBe(15 * MINUTE_MS)
  })

  it('resumes a break that was interrupted by sleep, rather than restarting work', () => {
    const { timer, clock } = plainTimer()
    timer.breakNow()
    clock.advance(5 * SECOND_MS)

    timer.notifySuspend('suspend')
    clock.jump(60 * MINUTE_MS)
    timer.notifyResume()

    expect(timer.getSnapshot().phase).toBe('BREAK')
  })

  it('ignores a resume it never suspended for', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.advance(MINUTE_MS)

    timer.notifyResume()

    expect(timer.getSnapshot().phase).toBe('WORK')
    expect(timer.getSnapshot().remainingMs).toBe(19 * MINUTE_MS)
  })

  it('does not auto-pause a timer that is already idle', () => {
    const { timer } = plainTimer()
    timer.notifySuspend('suspend')
    expect(timer.getSnapshot().phase).toBe('IDLE')
  })
})

describe('idle detection', () => {
  it('treats a long absence as a break and restarts the work interval', () => {
    // The single most important UX detail: never nag someone who just came
    // back from lunch.
    const { timer, clock, events } = plainTimer({ idleResetSeconds: 180 })
    timer.start()
    clock.advance(18 * MINUTE_MS)

    timer.notifyIdle(5 * MINUTE_MS)

    expect(events.naturalBreak).toEqual([{ awayMs: 5 * MINUTE_MS, source: 'idle' }])
    expect(events.breakStarted).toBe(0)
    expect(timer.getSnapshot().phase).toBe('WORK')
    expect(timer.getSnapshot().remainingMs).toBe(20 * MINUTE_MS)
  })

  it('ignores idle time below the threshold', () => {
    const { timer, clock, events } = plainTimer({ idleResetSeconds: 180 })
    timer.start()
    clock.advance(10 * MINUTE_MS)

    timer.notifyIdle(60 * SECOND_MS)

    expect(events.naturalBreak).toHaveLength(0)
    expect(timer.getSnapshot().remainingMs).toBe(10 * MINUTE_MS)
  })

  it('counts one absence once, however often it is polled', () => {
    const { timer, clock, events } = plainTimer({ idleResetSeconds: 180 })
    timer.start()
    clock.advance(10 * MINUTE_MS)

    timer.notifyIdle(4 * MINUTE_MS)
    timer.notifyIdle(5 * MINUTE_MS)
    timer.notifyIdle(6 * MINUTE_MS)

    expect(events.naturalBreak).toHaveLength(1)
  })

  it('rearms once the user comes back', () => {
    const { timer, clock, events } = plainTimer({ idleResetSeconds: 180 })
    timer.start()

    timer.notifyIdle(5 * MINUTE_MS)
    timer.notifyIdle(0) // user is back at the keyboard
    clock.advance(MINUTE_MS)
    timer.notifyIdle(5 * MINUTE_MS)

    expect(events.naturalBreak).toHaveLength(2)
  })

  it('leaves a running break alone', () => {
    const { timer, clock, events } = plainTimer({ idleResetSeconds: 180 })
    timer.breakNow()
    clock.advance(5 * SECOND_MS)

    timer.notifyIdle(10 * MINUTE_MS)

    expect(events.naturalBreak).toHaveLength(0)
    expect(timer.getSnapshot().phase).toBe('BREAK')
  })

  it('leaves a paused timer alone', () => {
    const { timer, clock, events } = plainTimer({ idleResetSeconds: 180 })
    timer.start()
    clock.advance(5 * MINUTE_MS)
    timer.pause()

    timer.notifyIdle(10 * MINUTE_MS)

    expect(events.naturalBreak).toHaveLength(0)
    expect(timer.getSnapshot().phase).toBe('PAUSED')
  })

  it('clears an armed skip, since the break already happened naturally', () => {
    const { timer } = plainTimer({ idleResetSeconds: 180 })
    timer.start()
    timer.skipBreak()

    timer.notifyIdle(5 * MINUTE_MS)

    expect(timer.isSkipArmed()).toBe(false)
  })
})

describe('fullscreen guard', () => {
  it('auto-pauses while a fullscreen app is in front', () => {
    const { timer, clock } = plainTimer({ pauseOnFullscreen: true })
    timer.start()
    clock.advance(5 * MINUTE_MS)

    timer.notifyFullscreen(true)

    expect(timer.getSnapshot().phase).toBe('AUTO_PAUSED')
    expect(timer.getSnapshot().autoPauseReason).toBe('fullscreen')
  })

  it('resumes when the fullscreen app goes away', () => {
    const { timer, clock } = plainTimer({ pauseOnFullscreen: true })
    timer.start()
    clock.advance(5 * MINUTE_MS)
    timer.notifyFullscreen(true)
    clock.jump(10 * MINUTE_MS)

    timer.notifyFullscreen(false)

    expect(timer.getSnapshot().phase).toBe('WORK')
    expect(timer.getSnapshot().remainingMs).toBe(15 * MINUTE_MS)
  })

  it('does nothing when the guard is switched off', () => {
    const { timer, clock } = plainTimer({ pauseOnFullscreen: false })
    timer.start()
    clock.advance(5 * MINUTE_MS)

    timer.notifyFullscreen(true)

    expect(timer.getSnapshot().phase).toBe('WORK')
  })

  it('ignores a repeated report of the same state', () => {
    const { timer, clock, events } = plainTimer({ pauseOnFullscreen: true })
    timer.start()
    timer.notifyFullscreen(true)
    timer.notifyFullscreen(true)
    clock.advance(SECOND_MS)
    timer.notifyFullscreen(false)

    const autoPauses = events.phaseChange.filter((change) => change.to === 'AUTO_PAUSED')
    expect(autoPauses).toHaveLength(1)
  })

  it('releases the guard when the setting is switched off while it is applied', () => {
    // Otherwise turning the setting off would strand the timer in AUTO_PAUSED.
    const harness = plainTimer({ pauseOnFullscreen: true })
    harness.timer.start()
    harness.clock.advance(5 * MINUTE_MS)
    harness.timer.notifyFullscreen(true)
    expect(harness.timer.getSnapshot().phase).toBe('AUTO_PAUSED')

    harness.settings.pauseOnFullscreen = false
    harness.timer.notifySettingsChanged()

    expect(harness.timer.getSnapshot().phase).toBe('WORK')
    expect(harness.timer.getSnapshot().remainingMs).toBe(15 * MINUTE_MS)
  })

  it('releases the guard when the app leaves fullscreen, setting or no setting', () => {
    const harness = plainTimer({ pauseOnFullscreen: true })
    harness.timer.start()
    harness.timer.notifyFullscreen(true)

    harness.settings.pauseOnFullscreen = false
    harness.timer.notifyFullscreen(false)

    expect(harness.timer.getSnapshot().phase).toBe('WORK')
  })

  it('does not resume a pause it did not cause', () => {
    const { timer, clock } = plainTimer({ pauseOnFullscreen: true })
    timer.start()
    clock.advance(5 * MINUTE_MS)
    timer.notifySuspend('suspend')

    timer.notifyFullscreen(false)

    expect(timer.getSnapshot().phase).toBe('AUTO_PAUSED')
    expect(timer.getSnapshot().autoPauseReason).toBe('suspend')
  })
})

describe('live settings changes', () => {
  it('restarts the work interval when its length changes', () => {
    const harness = plainTimer()
    harness.timer.start()
    harness.clock.advance(5 * MINUTE_MS)

    harness.settings.workMinutes = 30
    harness.timer.notifySettingsChanged()

    expect(harness.timer.getSnapshot().remainingMs).toBe(30 * MINUTE_MS)
    expect(harness.timer.getSnapshot().totalMs).toBe(30 * MINUTE_MS)
  })

  it('restarts a running break when its length changes', () => {
    const harness = plainTimer()
    harness.timer.breakNow()
    harness.clock.advance(5 * SECOND_MS)

    harness.settings.breakSeconds = 60
    harness.timer.notifySettingsChanged()

    expect(harness.timer.getSnapshot().remainingMs).toBe(60 * SECOND_MS)
  })

  it('leaves the work interval alone when an unrelated setting changes', () => {
    const harness = plainTimer()
    harness.timer.start()
    harness.clock.advance(5 * MINUTE_MS)

    harness.settings.strictMode = true
    harness.timer.notifySettingsChanged()

    expect(harness.timer.getSnapshot().remainingMs).toBe(15 * MINUTE_MS)
  })

  it('applies a new postpone cap immediately', () => {
    const harness = plainTimer({ maxPostpones: 3 })
    harness.timer.start()
    harness.clock.advance(20 * MINUTE_MS)
    harness.timer.postpone(2)

    harness.settings.maxPostpones = 1
    harness.timer.notifySettingsChanged()

    expect(harness.timer.getSnapshot().canPostpone).toBe(false)
  })

  it('opens the heads-up window when the warning is lengthened past the remaining time', () => {
    const harness = makeTimer({ preBreakWarningSeconds: 30 })
    harness.timer.start()
    harness.clock.advance(19 * MINUTE_MS)
    expect(harness.timer.getSnapshot().phase).toBe('WORK')

    harness.settings.preBreakWarningSeconds = 120
    harness.timer.notifySettingsChanged()

    expect(harness.timer.getSnapshot().phase).toBe('PRE_BREAK')
  })

  it('closes the heads-up window when the warning is shortened', () => {
    const harness = makeTimer({ preBreakWarningSeconds: 120 })
    harness.timer.start()
    harness.clock.advance(19 * MINUTE_MS)
    expect(harness.timer.getSnapshot().phase).toBe('PRE_BREAK')

    harness.settings.preBreakWarningSeconds = 10
    harness.timer.notifySettingsChanged()

    expect(harness.timer.getSnapshot().phase).toBe('WORK')
  })
})

describe('screen time accounting', () => {
  it('counts work and the heads-up window, but not breaks', () => {
    const { timer, clock } = makeTimer({ preBreakWarningSeconds: 30 })
    timer.start()
    clock.advance(20 * MINUTE_MS) // all of it working
    clock.advance(20 * SECOND_MS) // the break

    expect(timer.takeWorkTimeDelta()).toBe(20 * MINUTE_MS)
  })

  it('does not count paused time', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.advance(5 * MINUTE_MS)
    timer.pause()
    clock.advance(60 * MINUTE_MS)
    timer.resume()
    clock.advance(2 * MINUTE_MS)

    expect(timer.takeWorkTimeDelta()).toBe(7 * MINUTE_MS)
  })

  it('drains the accumulator, so nothing is counted twice', () => {
    const { timer, clock } = plainTimer()
    timer.start()
    clock.advance(3 * MINUTE_MS)
    expect(timer.takeWorkTimeDelta()).toBe(3 * MINUTE_MS)

    clock.advance(2 * MINUTE_MS)
    expect(timer.takeWorkTimeDelta()).toBe(2 * MINUTE_MS)
  })

  it('counts nothing while idle', () => {
    const { timer, clock } = plainTimer()
    clock.advance(10 * MINUTE_MS)
    expect(timer.takeWorkTimeDelta()).toBe(0)
  })
})

describe('state broadcasting', () => {
  it('emits at most once per displayed second while counting', () => {
    const { timer, clock, events } = plainTimer()
    timer.start()
    events.state.length = 0

    clock.advance(10 * SECOND_MS) // 40 ticks at 250ms

    expect(events.state.length).toBeLessThanOrEqual(11)
    expect(events.state.length).toBeGreaterThanOrEqual(10)
  })

  it('emits immediately on every transition', () => {
    const { timer, events } = plainTimer()
    timer.start()
    events.state.length = 0

    timer.pause()
    expect(events.state.at(-1)?.phase).toBe('PAUSED')

    timer.resume()
    expect(events.state.at(-1)?.phase).toBe('WORK')
  })

  it('goes quiet while paused', () => {
    const { timer, clock, events } = plainTimer()
    timer.start()
    timer.pause()
    events.state.length = 0

    clock.advance(60 * SECOND_MS)

    expect(events.state).toHaveLength(0)
  })

  it('reports every phase change with both ends of the transition', () => {
    const { timer, clock, events } = makeTimer({ preBreakWarningSeconds: 30 })
    timer.start()
    clock.advance(20 * MINUTE_MS)
    clock.advance(20 * SECOND_MS)

    expect(events.phaseChange).toEqual([
      { from: 'IDLE', to: 'WORK' },
      { from: 'WORK', to: 'PRE_BREAK' },
      { from: 'PRE_BREAK', to: 'BREAK' },
      { from: 'BREAK', to: 'WORK' },
    ])
  })

  it('keeps notifying other listeners when one throws', () => {
    const { timer } = plainTimer()
    const healthy = vi.fn()
    timer.on('state', () => {
      throw new Error('listener blew up')
    })
    timer.on('state', healthy)

    expect(() => timer.start()).not.toThrow()
    expect(healthy).toHaveBeenCalled()
  })

  it('stops emitting after unsubscribe', () => {
    const { timer, clock } = plainTimer()
    const listener = vi.fn()
    const unsubscribe = timer.on('state', listener)

    timer.start()
    const callsBefore = listener.mock.calls.length
    unsubscribe()
    clock.advance(10 * SECOND_MS)

    expect(listener.mock.calls).toHaveLength(callsBefore)
  })
})

describe('dispose', () => {
  it('stops the interval and drops every listener', () => {
    const { timer, clock } = plainTimer()
    const listener = vi.fn()
    timer.on('state', listener)
    timer.start()

    timer.dispose()

    expect(clock.activeIntervals()).toBe(0)
    clock.advance(60 * SECOND_MS)
    listener.mockClear()
    expect(listener).not.toHaveBeenCalled()
  })
})
