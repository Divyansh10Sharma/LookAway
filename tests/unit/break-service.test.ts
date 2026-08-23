/**
 * `BreakService` and `SoundService`, driven by a real `TimerService`.
 *
 * The timer is not mocked: these two services exist to react to it, and a fake
 * that emitted the events in an order the real machine never produces would
 * test nothing. Only Electron is replaced.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/schema/settings'
import type { Settings, TimerSettings } from '@shared/schema/settings'
import type { Bounds, DisplayInfo, DisplayLayout } from '@shared/types/window'
import { EVENT_CHANNELS } from '@shared/ipc/channels'
import { MINUTE_MS, SECOND_MS } from '@shared/utils/time'
import { TimerService } from '@main/services/TimerService'
import { BreakService } from '@main/services/BreakService'
import { SoundService } from '@main/services/SoundService'

type IntervalHandle = ReturnType<typeof setInterval>

function area(x: number, y: number, width: number, height: number): Bounds {
  return { x, y, width, height }
}

function makeDisplay(id: number, bounds: Bounds): DisplayInfo {
  return { id, bounds, workArea: bounds, scaleFactor: 1, isPrimary: id === 1 }
}

const LAPTOP = makeDisplay(1, area(0, 0, 1920, 1080))
const EXTERNAL = makeDisplay(2, area(1920, 0, 2560, 1440))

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

/** A break window stand-in that records what was sent to it. */
class FakeBreakWindow {
  readonly sent: Array<{ channel: string; payload: unknown }> = []
  destroyed = false

  readonly webContents = {
    isDestroyed: (): boolean => this.destroyed,
    send: (channel: string, payload: unknown): void => {
      this.sent.push({ channel, payload })
    },
  }

  isDestroyed(): boolean {
    return this.destroyed
  }

  close(): void {
    this.destroyed = true
  }
}

class FakeWindowManager {
  breakWindows: FakeBreakWindow[] = []
  namedWindows = new Map<string, FakeBreakWindow>()
  closeBreakCalls = 0

  addBreakWindow(window: FakeBreakWindow): void {
    this.breakWindows.push(window)
  }

  getBreakWindows(): FakeBreakWindow[] {
    return this.breakWindows.filter((window) => !window.isDestroyed())
  }

  closeBreakWindows(): void {
    this.closeBreakCalls += 1
    for (const window of this.breakWindows) window.close()
    this.breakWindows = []
  }

  get(id: string): FakeBreakWindow | null {
    return this.namedWindows.get(id) ?? null
  }
}

class FakeSettings {
  readonly data: Settings

  constructor(overrides: { timer?: Partial<TimerSettings>; sound?: Partial<Settings['sound']> }) {
    this.data = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Settings
    this.data.timer = { ...this.data.timer, ...overrides.timer }
    this.data.sound = { ...this.data.sound, ...overrides.sound }
  }

  get(path: string): unknown {
    const [head, tail] = path.split('.') as [keyof Settings, string | undefined]
    const top = this.data[head]
    return tail === undefined ? top : (top as Record<string, unknown>)[tail]
  }
}

class FakeDisplays {
  constructor(private readonly displays: DisplayInfo[]) {}

  getLayout(): DisplayLayout {
    return { displays: this.displays, layoutHash: 'test-layout' }
  }

  activeDisplay(): DisplayInfo {
    return this.displays[0] ?? LAPTOP
  }

  onLayoutChange(): () => void {
    return () => undefined
  }
}

const silentLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
} as never

interface Harness {
  readonly timer: TimerService
  readonly breaks: BreakService
  readonly sound: SoundService
  readonly windows: FakeWindowManager
  readonly settings: FakeSettings
  readonly clock: FakeClock
  readonly created: Array<{ displayId: number; isPrimary: boolean; strictMode: boolean }>
  readonly runPendingClose: () => void
}

function makeHarness(
  options: {
    displays?: DisplayInfo[]
    timer?: Partial<TimerSettings>
    sound?: Partial<Settings['sound']>
  } = {},
): Harness {
  const clock = new FakeClock()
  const settings = new FakeSettings({ timer: options.timer, sound: options.sound })
  const displays = new FakeDisplays(options.displays ?? [LAPTOP])
  const windows = new FakeWindowManager()
  const created: Harness['created'] = []
  let pendingClose: (() => void) | null = null

  const timer = new TimerService({
    getSettings: () => settings.data.timer,
    now: clock.now,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    logger: silentLogger,
  })

  const sound = new SoundService({
    settings: settings as never,
    windows: windows as never,
    logger: silentLogger,
  })

  const breaks = new BreakService({
    settings: settings as never,
    displays: displays as never,
    timer,
    sound,
    windows: windows as never,
    logger: silentLogger,
    createWindow: (windowOptions) => {
      created.push({
        displayId: windowOptions.display.id,
        isPrimary: windowOptions.isPrimary,
        strictMode: windowOptions.strictMode,
      })
      return new FakeBreakWindow() as never
    },
    setTimeout: (handler) => {
      pendingClose = handler
      return 1 as unknown as ReturnType<typeof setTimeout>
    },
    clearTimeout: () => {
      pendingClose = null
    },
  })

  return {
    timer,
    breaks,
    sound,
    windows,
    settings,
    clock,
    created,
    runPendingClose: () => {
      const handler = pendingClose
      pendingClose = null
      handler?.()
    },
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('opening break screens', () => {
  it('puts one screen on every display', () => {
    const { timer, windows, created } = makeHarness({ displays: [LAPTOP, EXTERNAL] })

    timer.breakNow()

    expect(created).toHaveLength(2)
    expect(created.map((entry) => entry.displayId)).toEqual([1, 2])
    expect(windows.getBreakWindows()).toHaveLength(2)
  })

  it('focuses only the display the pointer is on', () => {
    const { timer, created } = makeHarness({ displays: [LAPTOP, EXTERNAL] })

    timer.breakNow()

    expect(created.filter((entry) => entry.isPrimary)).toHaveLength(1)
    expect(created.find((entry) => entry.isPrimary)?.displayId).toBe(1)
  })

  it('passes strict mode through to each window', () => {
    const { timer, created } = makeHarness({
      displays: [LAPTOP, EXTERNAL],
      timer: { strictMode: true },
    })

    timer.breakNow()

    expect(created.every((entry) => entry.strictMode)).toBe(true)
  })

  it('opens when a break arrives on its own, not just on demand', () => {
    const { timer, clock, windows } = makeHarness({
      timer: { workMinutes: 1, preBreakWarningSeconds: 0 },
    })
    timer.start()

    clock.advance(MINUTE_MS)

    expect(windows.getBreakWindows()).toHaveLength(1)
  })

  it('survives a break starting with no displays connected', () => {
    const { timer, windows } = makeHarness({ displays: [] })

    expect(() => timer.breakNow()).not.toThrow()
    expect(windows.getBreakWindows()).toHaveLength(0)
  })

  it('replaces the previous screens rather than stacking them', () => {
    const { timer, windows } = makeHarness()

    timer.breakNow()
    timer.skipBreak()
    timer.breakNow()

    expect(windows.getBreakWindows()).toHaveLength(1)
  })
})

describe('ending a break', () => {
  it('shows the confirmation, then closes, when the break completes', () => {
    const { timer, clock, windows, runPendingClose } = makeHarness({
      timer: { breakSeconds: 20, preBreakWarningSeconds: 0 },
    })
    timer.breakNow()
    const [window] = windows.getBreakWindows()

    clock.advance(20 * SECOND_MS)

    expect(window?.sent.filter((message) => message.channel === EVENT_CHANNELS.BreakEnded)).toEqual(
      [{ channel: EVENT_CHANNELS.BreakEnded, payload: { outcome: 'completed' } }],
    )
    // Still on screen while the confirmation plays.
    expect(windows.getBreakWindows()).toHaveLength(1)

    runPendingClose()
    expect(windows.getBreakWindows()).toHaveLength(0)
  })

  it('closes immediately when the user skips', () => {
    const { timer, windows } = makeHarness()
    timer.breakNow()
    const [window] = windows.getBreakWindows()

    timer.skipBreak()

    expect(window?.sent.filter((message) => message.channel === EVENT_CHANNELS.BreakEnded)).toEqual(
      [],
    )
    expect(windows.getBreakWindows()).toHaveLength(0)
  })

  it('closes immediately when the user postpones', () => {
    const { timer, windows } = makeHarness()
    timer.breakNow()

    timer.postpone(5)

    expect(windows.getBreakWindows()).toHaveLength(0)
  })

  it('cancels a pending close when a new break starts first', () => {
    const { timer, clock, windows, runPendingClose } = makeHarness({
      timer: { breakSeconds: 20, preBreakWarningSeconds: 0, workMinutes: 1 },
    })
    timer.breakNow()
    clock.advance(20 * SECOND_MS) // completes; close is pending

    timer.breakNow() // a second break before the first finished fading

    runPendingClose() // the stale timer, if it were still armed
    expect(windows.getBreakWindows()).toHaveLength(1)
  })

  it('does nothing when a break ends with no screens open', () => {
    const { timer, windows } = makeHarness()
    // Skipping during work never opens a screen, but does end a break.
    timer.start()
    timer.skipBreak()

    expect(windows.closeBreakCalls).toBe(0)
  })
})

describe('break sounds', () => {
  it('chimes when the break starts', () => {
    const { timer, windows } = makeHarness()
    timer.breakNow()

    const [window] = windows.getBreakWindows()
    expect(window?.sent).toContainEqual({
      channel: EVENT_CHANNELS.SoundPlay,
      payload: { sound: 'chime', volume: 0.5 },
    })
  })

  it('plays the closing note when the break completes', () => {
    const { timer, clock, windows } = makeHarness({
      timer: { breakSeconds: 20, preBreakWarningSeconds: 0 },
    })
    timer.breakNow()
    const [window] = windows.getBreakWindows()

    clock.advance(20 * SECOND_MS)

    expect(window?.sent).toContainEqual({
      channel: EVENT_CHANNELS.SoundPlay,
      payload: { sound: 'soft-ding', volume: 0.5 },
    })
  })

  it('stays silent when the user has turned sound off', () => {
    const { timer, windows } = makeHarness({ sound: { enabled: false } })
    timer.breakNow()

    const [window] = windows.getBreakWindows()
    expect(window?.sent).toEqual([])
  })

  it('stays silent at zero volume', () => {
    const { timer, windows } = makeHarness({ sound: { volume: 0 } })
    timer.breakNow()

    expect(windows.getBreakWindows()[0]?.sent).toEqual([])
  })

  it('plays on exactly one screen when several displays have one', () => {
    const { timer, windows } = makeHarness({ displays: [LAPTOP, EXTERNAL] })
    timer.breakNow()

    const played = windows
      .getBreakWindows()
      .flatMap((window) => window.sent)
      .filter((message) => message.channel === EVENT_CHANNELS.SoundPlay)

    expect(played).toHaveLength(1)
  })

  it('falls back to another window when no break screen is open', () => {
    const { sound, windows } = makeHarness()
    const overlay = new FakeBreakWindow()
    windows.namedWindows.set('overlay', overlay)

    sound.play('soft-ding')

    expect(overlay.sent).toEqual([
      { channel: EVENT_CHANNELS.SoundPlay, payload: { sound: 'soft-ding', volume: 0.5 } },
    ])
  })

  it('does nothing when there is no window at all', () => {
    const { sound } = makeHarness()
    expect(() => sound.play('chime')).not.toThrow()
  })

  it('passes the configured volume through', () => {
    const { timer, windows } = makeHarness({ sound: { volume: 0.25 } })
    timer.breakNow()

    expect(windows.getBreakWindows()[0]?.sent[0]).toEqual({
      channel: EVENT_CHANNELS.SoundPlay,
      payload: { sound: 'chime', volume: 0.25 },
    })
  })
})

describe('dispose', () => {
  it('closes any open screens and stops reacting to the timer', () => {
    const { timer, breaks, windows } = makeHarness()
    timer.breakNow()
    expect(windows.getBreakWindows()).toHaveLength(1)

    breaks.dispose()
    expect(windows.getBreakWindows()).toHaveLength(0)

    timer.breakNow()
    expect(windows.getBreakWindows()).toHaveLength(0)
  })
})
