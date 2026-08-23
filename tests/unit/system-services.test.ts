/**
 * The services that watch the machine and act on it: shortcuts, idle and
 * power, the full-screen guard, and the tray's tooltip.
 *
 * The timer is real throughout — these services exist to feed it, and the
 * assertions are about what the timer ends up doing, not about which method
 * was called.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/schema/settings'
import type { Settings } from '@shared/schema/settings'
import { MINUTE_MS, SECOND_MS } from '@shared/utils/time'
import { TimerService } from '@main/services/TimerService'
import {
  ShortcutService,
  looksLikeAccelerator,
  type ShortcutBackend,
} from '@main/services/ShortcutService'
import { IdleService, type PowerBackend } from '@main/services/IdleService'
import {
  FullscreenWatcher,
  isFullscreenDetectionSupported,
  type ScreenBackend,
} from '@main/services/FullscreenWatcher'
import { trayTooltip } from '@main/services/TrayService'

type IntervalHandle = ReturnType<typeof setInterval>

const silentLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never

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

  activeIntervals(): number {
    return this.intervals.size
  }
}

class FakeSettings {
  readonly data: Settings
  readonly writes: Array<{ path: string; value: unknown }> = []

  constructor(overrides: Partial<Settings> = {}) {
    this.data = { ...(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Settings), ...overrides }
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

function makeTimer(clock: FakeClock, settings: FakeSettings): TimerService {
  return new TimerService({
    getSettings: () => settings.data.timer,
    now: clock.now,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    logger: silentLogger,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('looksLikeAccelerator', () => {
  it.each(['CmdOrCtrl+Shift+P', 'Alt+F4', 'Ctrl+Alt+Delete', 'F5', 'Super+Space'])(
    'accepts %s',
    (value) => {
      expect(looksLikeAccelerator(value)).toBe(true)
    },
  )

  it.each([
    ['an empty string', ''],
    ['only whitespace', '   '],
    ['a trailing plus', 'Ctrl+'],
    ['a leading plus', '+P'],
    ['a bare modifier', 'Shift'],
    ['a chain ending in a modifier', 'CmdOrCtrl+Shift'],
    ['a double plus', 'Ctrl++P'],
  ])('rejects %s', (_label, value) => {
    expect(looksLikeAccelerator(value)).toBe(false)
  })
})

describe('ShortcutService', () => {
  function makeBackend(overrides: Partial<ShortcutBackend> = {}): ShortcutBackend & {
    registered: string[]
  } {
    const registered: string[] = []
    return {
      registered,
      register: (accelerator) => {
        registered.push(accelerator)
        return true
      },
      isRegistered: (accelerator) => registered.includes(accelerator),
      unregister: (accelerator) => {
        const index = registered.indexOf(accelerator)
        if (index >= 0) registered.splice(index, 1)
      },
      unregisterAll: () => {
        registered.length = 0
      },
      ...overrides,
    }
  }

  it('registers every default shortcut', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const backend = makeBackend()
    const service = new ShortcutService({
      settings: settings as never,
      timer: makeTimer(clock, settings),
      shortcuts: backend,
      logger: silentLogger,
    })

    const statuses = service.apply()

    expect(statuses).toHaveLength(4)
    expect(statuses.every((status) => status.registered)).toBe(true)
    expect(backend.registered).toEqual([
      'CmdOrCtrl+Shift+P',
      'CmdOrCtrl+Shift+B',
      'CmdOrCtrl+Shift+S',
      'CmdOrCtrl+Shift+O',
    ])
  })

  it('reports a combination another app already owns', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const backend = makeBackend({
      register: (accelerator) => accelerator !== 'CmdOrCtrl+Shift+B',
    })
    const service = new ShortcutService({
      settings: settings as never,
      timer: makeTimer(clock, settings),
      shortcuts: backend,
      logger: silentLogger,
    })

    const statuses = service.apply()
    const breakNow = statuses.find((status) => status.action === 'breakNow')

    expect(breakNow?.registered).toBe(false)
    expect(breakNow?.problem).toBe('taken-by-another-app')
    // The others still work; one clash does not cost the rest.
    expect(statuses.filter((status) => status.registered)).toHaveLength(3)
  })

  it('reports the second of two identical accelerators as a duplicate', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    settings.data.shortcuts.breakNow = 'CmdOrCtrl+Shift+P'
    const service = new ShortcutService({
      settings: settings as never,
      timer: makeTimer(clock, settings),
      shortcuts: makeBackend(),
      logger: silentLogger,
    })

    const statuses = service.apply()

    expect(statuses.find((status) => status.action === 'toggleTimer')?.registered).toBe(true)
    expect(statuses.find((status) => status.action === 'breakNow')?.problem).toBe('duplicate')
  })

  it('treats duplicates case-insensitively', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    settings.data.shortcuts.breakNow = 'cmdorctrl+shift+p'
    const service = new ShortcutService({
      settings: settings as never,
      timer: makeTimer(clock, settings),
      shortcuts: makeBackend(),
      logger: silentLogger,
    })

    expect(service.apply().find((status) => status.action === 'breakNow')?.problem).toBe(
      'duplicate',
    )
  })

  it('reports a malformed accelerator without ever handing it to the OS', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    settings.data.shortcuts.skipBreak = 'Shift'
    const backend = makeBackend()
    const service = new ShortcutService({
      settings: settings as never,
      timer: makeTimer(clock, settings),
      shortcuts: backend,
      logger: silentLogger,
    })

    expect(service.apply().find((status) => status.action === 'skipBreak')?.problem).toBe('invalid')
    expect(backend.registered).not.toContain('Shift')
  })

  it('survives a backend that throws on a bad accelerator', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const service = new ShortcutService({
      settings: settings as never,
      timer: makeTimer(clock, settings),
      shortcuts: makeBackend({
        register: () => {
          throw new Error('Invalid accelerator')
        },
      }),
      logger: silentLogger,
    })

    expect(() => service.apply()).not.toThrow()
    expect(service.getStatuses().every((status) => status.problem === 'invalid')).toBe(true)
  })

  it('releases the old accelerators before taking the new ones', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const backend = makeBackend()
    const service = new ShortcutService({
      settings: settings as never,
      timer: makeTimer(clock, settings),
      shortcuts: backend,
      logger: silentLogger,
    })

    service.apply()
    settings.data.shortcuts.toggleTimer = 'CmdOrCtrl+Alt+P'
    service.apply()

    expect(backend.registered).not.toContain('CmdOrCtrl+Shift+P')
    expect(backend.registered).toContain('CmdOrCtrl+Alt+P')
    expect(backend.registered).toHaveLength(4)
  })

  it('notifies listeners with the new statuses', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const listener = vi.fn()
    const service = new ShortcutService({
      settings: settings as never,
      timer: makeTimer(clock, settings),
      shortcuts: makeBackend(),
      logger: silentLogger,
    })
    service.onChange(listener)

    service.apply()

    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener.mock.calls[0]?.[0]).toHaveLength(4)
  })

  it.each([
    ['toggleTimer', 'CmdOrCtrl+Shift+P'],
    ['breakNow', 'CmdOrCtrl+Shift+B'],
    ['skipBreak', 'CmdOrCtrl+Shift+S'],
  ])('the %s shortcut drives the timer', (action, accelerator) => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const timer = makeTimer(clock, settings)
    const callbacks = new Map<string, () => void>()
    const service = new ShortcutService({
      settings: settings as never,
      timer,
      shortcuts: makeBackend({
        register: (key, callback) => {
          callbacks.set(key, callback)
          return true
        },
      }),
      logger: silentLogger,
    })

    service.apply()
    timer.start()
    callbacks.get(accelerator)?.()

    const expected = { toggleTimer: 'PAUSED', breakNow: 'BREAK', skipBreak: 'WORK' }[action]
    expect(timer.getSnapshot().phase).toBe(expected)
  })

  it('the overlay shortcut flips the visibility setting', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const callbacks = new Map<string, () => void>()
    const service = new ShortcutService({
      settings: settings as never,
      timer: makeTimer(clock, settings),
      shortcuts: makeBackend({
        register: (key, callback) => {
          callbacks.set(key, callback)
          return true
        },
      }),
      logger: silentLogger,
    })

    service.apply()
    callbacks.get('CmdOrCtrl+Shift+O')?.()

    expect(settings.writes).toContainEqual({ path: 'overlay.visible', value: false })
  })

  it('releases everything on dispose', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const backend = makeBackend()
    const service = new ShortcutService({
      settings: settings as never,
      timer: makeTimer(clock, settings),
      shortcuts: backend,
      logger: silentLogger,
    })

    service.apply()
    service.dispose()

    expect(backend.registered).toHaveLength(0)
  })
})

describe('IdleService', () => {
  function makePower(idleSeconds = 0): PowerBackend & {
    idleSeconds: number
    listeners: Map<string, Array<() => void>>
    emit: (event: string) => void
  } {
    const listeners = new Map<string, Array<() => void>>()
    return {
      idleSeconds,
      listeners,
      getSystemIdleTime(): number {
        return this.idleSeconds
      },
      on(event, listener) {
        const list = listeners.get(event) ?? []
        list.push(listener)
        listeners.set(event, list)
      },
      off(event, listener) {
        const list = listeners.get(event) ?? []
        const index = list.indexOf(listener)
        if (index >= 0) list.splice(index, 1)
      },
      emit(event) {
        for (const listener of listeners.get(event) ?? []) listener()
      },
    }
  }

  it('resets the work interval after a long absence', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    settings.data.timer.idleResetSeconds = 180
    const timer = makeTimer(clock, settings)
    const power = makePower()
    const idle = new IdleService({
      timer,
      power,
      logger: silentLogger,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
    })

    timer.start()
    clock.advance(15 * MINUTE_MS)
    idle.start()

    power.idleSeconds = 300
    idle.poll()

    expect(timer.getSnapshot().remainingMs).toBe(20 * MINUTE_MS)
  })

  it('leaves a short pause alone', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const timer = makeTimer(clock, settings)
    const power = makePower(30)
    const idle = new IdleService({
      timer,
      power,
      logger: silentLogger,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
    })

    timer.start()
    clock.advance(10 * MINUTE_MS)
    idle.start()
    idle.poll()

    expect(timer.getSnapshot().remainingMs).toBe(10 * MINUTE_MS)
  })

  it('polls on its own once started', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const timer = makeTimer(clock, settings)
    const power = makePower()
    const spy = vi.spyOn(power, 'getSystemIdleTime')
    const idle = new IdleService({
      timer,
      power,
      logger: silentLogger,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
    })

    idle.start()
    clock.advance(20 * SECOND_MS)

    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(3)
  })

  it('keeps running when the platform cannot report idle time', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const timer = makeTimer(clock, settings)
    const power = makePower()
    power.getSystemIdleTime = (): number => {
      throw new Error('no idle reporting on this session')
    }
    const idle = new IdleService({
      timer,
      power,
      logger: silentLogger,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
    })

    idle.start()
    expect(() => idle.poll()).not.toThrow()
  })

  it.each([
    ['suspend', 'suspend'],
    ['lock-screen', 'lock'],
  ])('auto-pauses the timer on %s', (event, reason) => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const timer = makeTimer(clock, settings)
    const power = makePower()
    const idle = new IdleService({
      timer,
      power,
      logger: silentLogger,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
    })

    timer.start()
    idle.start()
    power.emit(event)

    expect(timer.getSnapshot().phase).toBe('AUTO_PAUSED')
    expect(timer.getSnapshot().autoPauseReason).toBe(reason)
  })

  it.each(['resume', 'unlock-screen'])('resumes the timer on %s', (event) => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const timer = makeTimer(clock, settings)
    const power = makePower()
    const idle = new IdleService({
      timer,
      power,
      logger: silentLogger,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
    })

    timer.start()
    clock.advance(5 * MINUTE_MS)
    idle.start()
    power.emit('suspend')
    clock.advance(60 * SECOND_MS)
    power.emit(event)

    expect(timer.getSnapshot().phase).toBe('WORK')
    expect(timer.getSnapshot().remainingMs).toBe(15 * MINUTE_MS)
  })

  it('stops polling and detaches its listeners on dispose', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const timer = makeTimer(clock, settings)
    const power = makePower()
    const idle = new IdleService({
      timer,
      power,
      logger: silentLogger,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
    })

    idle.start()
    idle.dispose()

    expect(clock.activeIntervals()).toBe(0)
    timer.start()
    power.emit('suspend')
    expect(timer.getSnapshot().phase).toBe('WORK')
  })
})

describe('FullscreenWatcher', () => {
  function makeScreen(workAreaHeight: number): ScreenBackend {
    return {
      getPrimaryDisplay: () => ({
        bounds: { width: 1920, height: 1080 },
        workArea: { width: 1920, height: workAreaHeight },
      }),
    }
  }

  it('knows which platforms it can actually detect on', () => {
    expect(isFullscreenDetectionSupported('darwin')).toBe(true)
    expect(isFullscreenDetectionSupported('win32')).toBe(false)
    expect(isFullscreenDetectionSupported('linux')).toBe(false)
  })

  it('pauses when the menu bar disappears on macOS', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const timer = makeTimer(clock, settings)
    const watcher = new FullscreenWatcher({
      settings: settings as never,
      timer,
      platform: 'darwin',
      // Work area equals the full bounds: nothing is reserved, so an app has
      // taken the whole screen.
      screen: makeScreen(1080),
      logger: silentLogger,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
    })

    timer.start()
    watcher.poll()

    expect(timer.getSnapshot().phase).toBe('AUTO_PAUSED')
    expect(timer.getSnapshot().autoPauseReason).toBe('fullscreen')
  })

  it('leaves the timer alone while the menu bar is visible', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const timer = makeTimer(clock, settings)
    const watcher = new FullscreenWatcher({
      settings: settings as never,
      timer,
      platform: 'darwin',
      screen: makeScreen(1055),
      logger: silentLogger,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
    })

    timer.start()
    watcher.poll()

    expect(timer.getSnapshot().phase).toBe('WORK')
  })

  it('does nothing at all on a platform it cannot detect on', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const timer = makeTimer(clock, settings)
    const watcher = new FullscreenWatcher({
      settings: settings as never,
      timer,
      platform: 'win32',
      screen: makeScreen(1080),
      logger: silentLogger,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
    })

    timer.start()
    const intervalsBefore = clock.activeIntervals()
    watcher.start()
    watcher.poll()
    clock.advance(30 * SECOND_MS)

    expect(watcher.supported).toBe(false)
    expect(timer.getSnapshot().phase).toBe('WORK')
    // No poller was started, so nothing was added to the timer's own interval.
    expect(clock.activeIntervals()).toBe(intervalsBefore)
  })

  it('honours the setting being switched off mid-session', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const timer = makeTimer(clock, settings)
    const watcher = new FullscreenWatcher({
      settings: settings as never,
      timer,
      platform: 'darwin',
      screen: makeScreen(1080),
      logger: silentLogger,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
    })

    timer.start()
    watcher.poll()
    expect(timer.getSnapshot().phase).toBe('AUTO_PAUSED')

    settings.data.timer.pauseOnFullscreen = false
    watcher.poll()

    expect(timer.getSnapshot().phase).toBe('WORK')
  })

  it('reports a change only once', () => {
    const clock = new FakeClock()
    const settings = new FakeSettings()
    const timer = makeTimer(clock, settings)
    const changes: string[] = []
    timer.on('phaseChange', ({ to }) => changes.push(to))
    const watcher = new FullscreenWatcher({
      settings: settings as never,
      timer,
      platform: 'darwin',
      screen: makeScreen(1080),
      logger: silentLogger,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
    })

    timer.start()
    watcher.poll()
    watcher.poll()
    watcher.poll()

    expect(changes.filter((phase) => phase === 'AUTO_PAUSED')).toHaveLength(1)
  })
})

describe('tray tooltip', () => {
  const base = {
    remainingMs: 0,
    totalMs: 0,
    progress: 0,
    resumePhase: null,
    autoPauseReason: null,
    postponesUsed: 0,
    canPostpone: true,
    endsAt: null,
  } as const

  it('counts down to the next break', () => {
    expect(
      trayTooltip({ ...base, phase: 'WORK', remainingMs: 12 * MINUTE_MS + 4 * SECOND_MS }),
    ).toBe('LookAway — next break in 12:04')
  })

  it('says how long is left of a break', () => {
    expect(trayTooltip({ ...base, phase: 'BREAK', remainingMs: 12_000 })).toBe(
      'LookAway — break: 00:12 left',
    )
  })

  it.each([
    ['IDLE', 'LookAway — timer stopped'],
    ['PAUSED', 'LookAway — paused'],
  ] as const)('describes %s', (phase, expected) => {
    expect(trayTooltip({ ...base, phase })).toBe(expected)
  })

  it('names the reason for an automatic pause', () => {
    expect(trayTooltip({ ...base, phase: 'AUTO_PAUSED', autoPauseReason: 'idle' })).toBe(
      'LookAway — paused (idle)',
    )
  })
})
