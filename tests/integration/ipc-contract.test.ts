/**
 * Round-trips every registered IPC channel through the real registry and the
 * real handlers, with Electron replaced by a stub.
 *
 * The point is to exercise the validation boundary: a renderer can send any
 * shape it likes, and the main process must reject anything the contract does
 * not allow rather than acting on it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The handler each channel was registered with, captured from `ipcMain.handle`. */
const handlers = new Map<string, (event: unknown, request: unknown) => Promise<unknown>>()

const openExternalMock = vi.fn(async () => undefined)
const closeMock = vi.fn()
const quitMock = vi.fn()
const showMainMock = vi.fn()
const showOverlayMenuMock = vi.fn()
const relaunchMock = vi.fn()

/** Records which windows the setup handlers asked to close. */
const setupWindows = {
  has: vi.fn(() => false),
  close: vi.fn(),
}

/** Stands in for GlassesService; its scheduling rules are unit-tested. */
const glassesStub = {
  getStatus: vi.fn(() => ({
    kind: 'idle',
    enabled: false,
    nextCheckAt: null,
    lastResult: null,
    lastCheckedAt: null,
    reason: null,
    snoozedUntil: null,
    consecutiveIgnoredToasts: 0,
  })),
  runCheckNow: vi.fn(async () => null),
  snooze: vi.fn((minutes: number) => ({ kind: 'snoozed', snoozedUntil: minutes })),
  startCalibration: vi.fn(() => ({
    wearingSamples: 0,
    notWearingSamples: 0,
    targetPerClass: 10,
  })),
  submitSample: vi.fn(async (wearing: boolean) => ({
    wearingSamples: wearing ? 1 : 0,
    notWearingSamples: wearing ? 0 : 1,
    targetPerClass: 10,
  })),
  finishCalibration: vi.fn(() => ({ ok: true, thresholds: [1], margin: 0.4, message: 'done' })),
  cancelCalibration: vi.fn(),
  handleReport: vi.fn(),
}

/** Stands in for StatsService; the bucket logic itself is unit-tested. */
const statsStub = {
  getSummary: vi.fn(() => ({
    breaksCompleted: 4,
    breaksSkipped: 1,
    screenTimeMs: 3_600_000,
    longestStreak: 3,
    adherence: 0.8,
    glassesCompliance: null,
    daysTracked: 2,
  })),
  getRecent: vi.fn((days: number) =>
    Array.from({ length: days }, (_unused, index) => ({
      day: `2026-05-${String(14 + index).padStart(2, '0')}`,
      breaksCompleted: index,
      breaksSkipped: 0,
      naturalBreaks: 0,
      screenTimeMs: 0,
      glassesChecks: 0,
      glassesChecksWithFace: 0,
      glassesChecksWearing: 0,
    })),
  ),
  export: vi.fn(() => ({
    exportedAt: '2026-05-20T10:00:00.000Z',
    appVersion: '1.0.0',
    retentionDays: 30,
    summary: {
      breaksCompleted: 4,
      breaksSkipped: 1,
      screenTimeMs: 0,
      longestStreak: 3,
      adherence: 0.8,
      glassesCompliance: null,
      daysTracked: 2,
    },
    daily: [],
  })),
  clear: vi.fn(),
}

/** Stands in for ShortcutService; registration itself is unit-tested. */
const shortcutsStub = {
  getStatuses: vi.fn(() => [
    { action: 'breakNow', accelerator: 'CmdOrCtrl+Shift+B', registered: true, problem: null },
    {
      action: 'toggleTimer',
      accelerator: 'CmdOrCtrl+Shift+P',
      registered: false,
      problem: 'taken-by-another-app',
    },
  ]),
}

/** Stands in for OverlayService; the placement rules themselves are unit-tested. */
const overlayStub = {
  setPosition: vi.fn((point: { x: number; y: number }, commit: boolean) => ({
    x: point.x,
    y: point.y,
    displayId: 1,
    snappedX: commit,
    snappedY: false,
  })),
  setIgnoreMouseEvents: vi.fn(),
  cycleCorner: vi.fn(() => ({ x: 12, y: 12, displayId: 1, snappedX: true, snappedY: true })),
}

vi.mock('electron', () => {
  const displays = [
    {
      id: 1,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
      scaleFactor: 1,
    },
  ]
  return {
    ipcMain: {
      handle: (
        channel: string,
        handler: (event: unknown, request: unknown) => Promise<unknown>,
      ) => {
        handlers.set(channel, handler)
      },
      removeHandler: (channel: string) => {
        handlers.delete(channel)
      },
    },
    app: {
      getVersion: () => '1.0.0',
      isPackaged: false,
      getName: () => 'LookAway',
      setName: vi.fn(),
      on: vi.fn(),
    },
    shell: { openExternal: openExternalMock },
    BrowserWindow: {
      fromWebContents: () => ({ isDestroyed: () => false, close: closeMock }),
    },
    screen: {
      on: vi.fn(),
      off: vi.fn(),
      getPrimaryDisplay: () => displays[0],
      getAllDisplays: () => displays,
      getDisplayNearestPoint: () => displays[0],
      getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    },
  }
})

const { INVOKE_CHANNELS, ALL_INVOKE_CHANNELS } = await import('@shared/ipc/channels')
const { DEFAULT_SETTINGS } = await import('@shared/schema/settings')
const { settingsSchema } = await import('@shared/schema/settings')
const { SETTINGS_STORE_KEY } = await import('@shared/constants')
const { SettingsService } = await import('@main/services/SettingsService')
const { DisplayService } = await import('@main/services/DisplayService')
const { WindowManager } = await import('@main/windows/WindowManager')
const { IpcRegistry } = await import('@main/ipc/registry')
const { registerSettingsHandlers } = await import('@main/ipc/handlers/settings')
const { registerAppHandlers } = await import('@main/ipc/handlers/app')
const { registerWindowHandlers } = await import('@main/ipc/handlers/window')
const { registerTimerHandlers } = await import('@main/ipc/handlers/timer')
const { registerShortcutHandlers } = await import('@main/ipc/handlers/shortcuts')
const { registerStatsHandlers } = await import('@main/ipc/handlers/stats')
const { registerGlassesHandlers } = await import('@main/ipc/handlers/glasses')
const { registerSetupHandlers } = await import('@main/ipc/handlers/setup')
const { TimerService } = await import('@main/services/TimerService')
const { DEFAULT_SETTINGS: DEFAULTS } = await import('@shared/schema/settings')

type SettingsStoreShape = {
  get(key: string): unknown
  set(key: string, value: unknown): void
  clear(): void
}

class MemoryStore implements SettingsStoreShape {
  private data = new Map<string, unknown>()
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

const silentLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
  verbose: vi.fn(),
  silly: vi.fn(),
  log: vi.fn(),
} as never

let settings: InstanceType<typeof SettingsService>
let registry: InstanceType<typeof IpcRegistry>
let timer: InstanceType<typeof TimerService>

/** A clock the tests control, so timer channels behave deterministically. */
let clockMs = 1_800_000_000_000

/** Invokes a channel the way the preload bridge would. */
async function invoke(channel: string, request?: unknown): Promise<unknown> {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`No handler registered for ${channel}`)
  return handler({ sender: {} }, request)
}

beforeEach(() => {
  handlers.clear()
  vi.clearAllMocks()

  clockMs = 1_800_000_000_000
  settings = new SettingsService(new MemoryStore(), silentLogger)
  registry = new IpcRegistry(silentLogger)
  timer = new TimerService({
    getSettings: () => DEFAULTS.timer,
    now: () => clockMs,
    setInterval: () => 0 as unknown as ReturnType<typeof setInterval>,
    clearInterval: () => undefined,
    logger: silentLogger,
  })

  registerSettingsHandlers(registry, settings)
  registerTimerHandlers(registry, timer)
  registerShortcutHandlers(registry, shortcutsStub as never)
  registerStatsHandlers(registry, statsStub as never)
  registerSetupHandlers(registry, {
    settings,
    windows: setupWindows as never,
    relaunch: relaunchMock,
    now: () => new Date('2026-05-20T09:00:00Z'),
  })
  registerGlassesHandlers(registry, {
    glasses: glassesStub as never,
    listDevices: async () => [{ deviceId: 'cam-1', label: 'Built-in Camera' }],
    readAssets: async () => ({
      model: new ArrayBuffer(8),
      wasmLoader: new ArrayBuffer(4),
      wasmBinary: new ArrayBuffer(16),
    }),
  })
  registerAppHandlers(registry, { isDev: true, quit: quitMock })
  registerWindowHandlers(registry, {
    windows: new WindowManager(silentLogger),
    displays: new DisplayService(silentLogger),
    overlay: overlayStub as never,
    showMain: showMainMock,
    showOverlayMenu: showOverlayMenuMock,
  })
})

describe('registry completeness', () => {
  it('registers a handler for every declared invoke channel', () => {
    expect(() => registry.assertComplete()).not.toThrow()
    for (const channel of ALL_INVOKE_CHANNELS) {
      expect(handlers.has(channel)).toBe(true)
    }
  })

  it('refuses to register the same channel twice', () => {
    expect(() => registerSettingsHandlers(registry, settings)).toThrow(/registered twice/)
  })

  it('removes every handler on dispose', () => {
    registry.dispose()
    expect(handlers.size).toBe(0)
  })
})

describe('settings channels', () => {
  it('returns the full settings object from getAll', async () => {
    const result = await invoke(INVOKE_CHANNELS.SettingsGetAll)
    expect(settingsSchema.safeParse(result).success).toBe(true)
    expect(result).toEqual(DEFAULT_SETTINGS)
  })

  it('reads one path', async () => {
    expect(await invoke(INVOKE_CHANNELS.SettingsGet, { path: 'timer.workMinutes' })).toBe(20)
    expect(await invoke(INVOKE_CHANNELS.SettingsGet, { path: 'theme' })).toBe('system')
  })

  it('writes a valid value and returns the updated settings', async () => {
    const result = (await invoke(INVOKE_CHANNELS.SettingsSet, {
      path: 'timer.workMinutes',
      value: 30,
    })) as { timer: { workMinutes: number } }

    expect(result.timer.workMinutes).toBe(30)
    expect(settings.get('timer.workMinutes')).toBe(30)
  })

  it.each([
    ['an out-of-range number', { path: 'timer.workMinutes', value: 500 }],
    ['a wrong-typed value', { path: 'timer.workMinutes', value: 'thirty' }],
    ['an unknown enum member', { path: 'theme', value: 'neon' }],
  ])('rejects %s without changing anything', async (_label, request) => {
    const before = settings.getAll()
    await expect(invoke(INVOKE_CHANNELS.SettingsSet, request)).rejects.toThrow()
    expect(settings.getAll()).toEqual(before)
  })

  it.each([
    ['an unknown path', { path: 'timer.nonsense', value: 1 }],
    ['a prototype-chain path', { path: '__proto__', value: {} }],
    ['a path that is too deep', { path: 'timer.workMinutes.extra', value: 1 }],
    ['a non-string path', { path: 42, value: 1 }],
    ['a missing path', { value: 1 }],
    ['no payload at all', undefined],
    ['a payload of the wrong shape', 'just a string'],
  ])('rejects %s at the validation boundary', async (_label, request) => {
    const before = settings.getAll()
    await expect(invoke(INVOKE_CHANNELS.SettingsSet, request)).rejects.toThrow()
    expect(settings.getAll()).toEqual(before)
  })

  it('rejects a malformed get without throwing an unhandled error', async () => {
    await expect(invoke(INVOKE_CHANNELS.SettingsGet, { path: 'nope' })).rejects.toThrow(
      /Invalid request payload/,
    )
  })

  it('resets to defaults', async () => {
    await invoke(INVOKE_CHANNELS.SettingsSet, { path: 'theme', value: 'dark' })
    const result = await invoke(INVOKE_CHANNELS.SettingsReset)
    expect(result).toEqual(DEFAULT_SETTINGS)
  })

  it('persists writes through to the store', async () => {
    const store = new MemoryStore()
    const service = new SettingsService(store, silentLogger)
    const localRegistry = new IpcRegistry(silentLogger)
    handlers.clear()
    registerSettingsHandlers(localRegistry, service)

    await invoke(INVOKE_CHANNELS.SettingsSet, { path: 'overlay.opacity', value: 0.8 })

    const persisted = store.get(SETTINGS_STORE_KEY) as { overlay: { opacity: number } }
    expect(persisted.overlay.opacity).toBe(0.8)
  })
})

describe('app channels', () => {
  it('reports app info', async () => {
    const info = (await invoke(INVOKE_CHANNELS.AppGetInfo)) as Record<string, unknown>
    expect(info['name']).toBe('LookAway')
    expect(info['version']).toBe('1.0.0')
    expect(info['isDev']).toBe(true)
    expect(typeof info['platform']).toBe('string')
  })

  it('opens an https URL', async () => {
    await invoke(INVOKE_CHANNELS.AppOpenExternal, { url: 'https://example.com/docs' })
    expect(openExternalMock).toHaveBeenCalledWith('https://example.com/docs')
  })

  it.each([
    ['a file URL', 'file:///C:/Windows/System32'],
    ['a javascript URL', 'javascript:alert(1)'],
    ['a custom scheme', 'ms-settings:privacy'],
    ['nonsense', 'not a url'],
  ])('refuses to open %s', async (_label, url) => {
    await expect(invoke(INVOKE_CHANNELS.AppOpenExternal, { url })).rejects.toThrow()
    expect(openExternalMock).not.toHaveBeenCalled()
  })

  it('rejects an empty or oversized URL payload', async () => {
    await expect(invoke(INVOKE_CHANNELS.AppOpenExternal, { url: '' })).rejects.toThrow()
    await expect(
      invoke(INVOKE_CHANNELS.AppOpenExternal, { url: `https://a.com/${'x'.repeat(3000)}` }),
    ).rejects.toThrow()
    expect(openExternalMock).not.toHaveBeenCalled()
  })

  it('quits through the injected callback', async () => {
    await invoke(INVOKE_CHANNELS.AppQuit)
    expect(quitMock).toHaveBeenCalledTimes(1)
  })
})

describe('window channels', () => {
  it('opens the dashboard', async () => {
    await invoke(INVOKE_CHANNELS.WindowOpenMain)
    expect(showMainMock).toHaveBeenCalledTimes(1)
  })

  it('closes only the calling window', async () => {
    await invoke(INVOKE_CHANNELS.WindowCloseSelf)
    expect(closeMock).toHaveBeenCalledTimes(1)
  })

  it('reports the display layout with a stable hash', async () => {
    const layout = (await invoke(INVOKE_CHANNELS.WindowGetDisplayInfo)) as {
      displays: unknown[]
      layoutHash: string
    }
    expect(layout.displays).toHaveLength(1)
    expect(layout.layoutHash).toBe('0,0,1920,1080@1')

    const again = (await invoke(INVOKE_CHANNELS.WindowGetDisplayInfo)) as { layoutHash: string }
    expect(again.layoutHash).toBe(layout.layoutHash)
  })
})

describe('timer channels', () => {
  it('reports the initial idle state', async () => {
    const state = (await invoke(INVOKE_CHANNELS.TimerGetState)) as { phase: string }
    expect(state.phase).toBe('IDLE')
  })

  it('starts, pauses and resumes', async () => {
    expect(((await invoke(INVOKE_CHANNELS.TimerStart)) as { phase: string }).phase).toBe('WORK')
    expect(((await invoke(INVOKE_CHANNELS.TimerPause)) as { phase: string }).phase).toBe('PAUSED')
    expect(((await invoke(INVOKE_CHANNELS.TimerResume)) as { phase: string }).phase).toBe('WORK')
  })

  it('takes a break now and skips it', async () => {
    expect(((await invoke(INVOKE_CHANNELS.TimerBreakNow)) as { phase: string }).phase).toBe('BREAK')
    expect(((await invoke(INVOKE_CHANNELS.TimerSkipBreak)) as { phase: string }).phase).toBe('WORK')
  })

  it('postpones a break and reports acceptance', async () => {
    await invoke(INVOKE_CHANNELS.TimerBreakNow)
    const result = (await invoke(INVOKE_CHANNELS.TimerPostpone, { minutes: 5 })) as {
      accepted: boolean
      state: { phase: string; remainingMs: number }
    }
    expect(result.accepted).toBe(true)
    expect(result.state.phase).toBe('WORK')
    expect(result.state.remainingMs).toBe(5 * 60_000)
  })

  it('reports a refused postpone rather than failing', async () => {
    // Postponing during work is not allowed; the channel must answer, not throw.
    await invoke(INVOKE_CHANNELS.TimerStart)
    const result = (await invoke(INVOKE_CHANNELS.TimerPostpone, { minutes: 2 })) as {
      accepted: boolean
    }
    expect(result.accepted).toBe(false)
  })

  it.each([
    ['an unlisted duration', { minutes: 7 }],
    ['a negative duration', { minutes: -5 }],
    ['a string', { minutes: '5' }],
    ['a missing field', {}],
    ['no payload', undefined],
  ])('rejects %s for postpone', async (_label, request) => {
    await expect(invoke(INVOKE_CHANNELS.TimerPostpone, request)).rejects.toThrow()
  })
})

describe('overlay placement channels', () => {
  it('passes a drag step straight through without committing', async () => {
    const result = await invoke(INVOKE_CHANNELS.WindowSetOverlayBounds, {
      x: 400,
      y: 300,
      commit: false,
    })
    expect(overlayStub.setPosition).toHaveBeenCalledWith({ x: 400, y: 300 }, false)
    expect(result).toMatchObject({ x: 400, y: 300 })
  })

  it('commits on release', async () => {
    await invoke(INVOKE_CHANNELS.WindowSetOverlayBounds, { x: 4, y: 4, commit: true })
    expect(overlayStub.setPosition).toHaveBeenCalledWith({ x: 4, y: 4 }, true)
  })

  it.each([
    ['a missing commit flag', { x: 1, y: 2 }],
    ['a non-numeric coordinate', { x: 'left', y: 2, commit: false }],
    ['an infinite coordinate', { x: Number.POSITIVE_INFINITY, y: 2, commit: false }],
    ['a NaN coordinate', { x: Number.NaN, y: 2, commit: false }],
    ['no payload', undefined],
  ])('rejects %s', async (_label, request) => {
    await expect(invoke(INVOKE_CHANNELS.WindowSetOverlayBounds, request)).rejects.toThrow()
    expect(overlayStub.setPosition).not.toHaveBeenCalled()
  })

  it('toggles hit-testing for click-through', async () => {
    await invoke(INVOKE_CHANNELS.WindowSetIgnoreMouseEvents, { ignore: true })
    expect(overlayStub.setIgnoreMouseEvents).toHaveBeenCalledWith(true)
  })

  it('rejects a non-boolean ignore flag', async () => {
    await expect(
      invoke(INVOKE_CHANNELS.WindowSetIgnoreMouseEvents, { ignore: 'yes' }),
    ).rejects.toThrow()
    expect(overlayStub.setIgnoreMouseEvents).not.toHaveBeenCalled()
  })

  it('cycles the widget round the corners', async () => {
    const result = await invoke(INVOKE_CHANNELS.WindowCycleOverlayCorner)
    expect(overlayStub.cycleCorner).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ x: 12, y: 12 })
  })

  it('opens the context menu', async () => {
    await invoke(INVOKE_CHANNELS.WindowShowOverlayMenu)
    expect(showOverlayMenuMock).toHaveBeenCalledTimes(1)
  })
})

describe('shortcut channels', () => {
  it('reports which shortcuts registered and why the others did not', async () => {
    const statuses = (await invoke(INVOKE_CHANNELS.ShortcutsGetStatus)) as Array<{
      action: string
      registered: boolean
      problem: string | null
    }>

    expect(statuses).toHaveLength(2)
    expect(statuses[0]).toMatchObject({ action: 'breakNow', registered: true, problem: null })
    expect(statuses[1]).toMatchObject({
      registered: false,
      problem: 'taken-by-another-app',
    })
  })
})

describe('stats channels', () => {
  it('returns the summary', async () => {
    const summary = (await invoke(INVOKE_CHANNELS.StatsGetSummary)) as { breaksCompleted: number }
    expect(summary.breaksCompleted).toBe(4)
  })

  it('returns the requested number of days', async () => {
    const daily = (await invoke(INVOKE_CHANNELS.StatsGetDaily, { days: 7 })) as unknown[]
    expect(daily).toHaveLength(7)
    expect(statsStub.getRecent).toHaveBeenCalledWith(7)
  })

  it.each([
    ['zero days', { days: 0 }],
    ['a negative count', { days: -1 }],
    ['more than the retention window', { days: 400 }],
    ['a fractional count', { days: 1.5 }],
    ['a string', { days: '7' }],
    ['no payload', undefined],
  ])('rejects %s', async (_label, request) => {
    await expect(invoke(INVOKE_CHANNELS.StatsGetDaily, request)).rejects.toThrow()
    expect(statsStub.getRecent).not.toHaveBeenCalled()
  })

  it('exports and clears', async () => {
    const exported = (await invoke(INVOKE_CHANNELS.StatsExport)) as { appVersion: string }
    expect(exported.appVersion).toBe('1.0.0')

    await invoke(INVOKE_CHANNELS.StatsClear)
    expect(statsStub.clear).toHaveBeenCalledTimes(1)
  })
})

describe('glasses channels', () => {
  it('reports status', async () => {
    const status = (await invoke(INVOKE_CHANNELS.GlassesGetStatus)) as { enabled: boolean }
    expect(status.enabled).toBe(false)
  })

  it('lists the cameras', async () => {
    const devices = (await invoke(INVOKE_CHANNELS.GlassesListDevices)) as unknown[]
    expect(devices).toHaveLength(1)
  })

  it('snoozes for a given number of minutes', async () => {
    await invoke(INVOKE_CHANNELS.GlassesSnooze, { minutes: 30 })
    expect(glassesStub.snooze).toHaveBeenCalledWith(30)
  })

  it.each([
    ['zero minutes', { minutes: 0 }],
    ['a negative snooze', { minutes: -5 }],
    ['longer than a day', { minutes: 2000 }],
    ['a fractional snooze', { minutes: 1.5 }],
    ['no payload', undefined],
  ])('rejects a snooze of %s', async (_label, request) => {
    await expect(invoke(INVOKE_CHANNELS.GlassesSnooze, request)).rejects.toThrow()
    expect(glassesStub.snooze).not.toHaveBeenCalled()
  })

  it('walks through a calibration', async () => {
    await invoke(INVOKE_CHANNELS.GlassesStartCalibration)
    const progress = (await invoke(INVOKE_CHANNELS.GlassesSubmitSample, {
      wearing: true,
    })) as { wearingSamples: number }
    expect(progress.wearingSamples).toBe(1)

    const outcome = (await invoke(INVOKE_CHANNELS.GlassesFinishCalibration)) as { ok: boolean }
    expect(outcome.ok).toBe(true)
  })

  it('rejects a sample without a class', async () => {
    await expect(invoke(INVOKE_CHANNELS.GlassesSubmitSample, {})).rejects.toThrow()
    await expect(invoke(INVOKE_CHANNELS.GlassesSubmitSample, { wearing: 'yes' })).rejects.toThrow()
    expect(glassesStub.submitSample).not.toHaveBeenCalled()
  })
})

describe('camera channels', () => {
  it('accepts a well-formed success report', async () => {
    await invoke(INVOKE_CHANNELS.CameraReport, {
      requestId: 'abc',
      ok: true,
      result: {
        wearing: true,
        confidence: 0.9,
        faceFound: true,
        durationMs: 120,
        cameraOnMs: 400,
      },
      features: [0.1, 0.2],
    })
    expect(glassesStub.handleReport).toHaveBeenCalledTimes(1)
  })

  it('accepts a well-formed failure report', async () => {
    await invoke(INVOKE_CHANNELS.CameraReport, {
      requestId: 'abc',
      ok: false,
      errorName: 'NotAllowedError',
    })
    expect(glassesStub.handleReport).toHaveBeenCalledTimes(1)
  })

  it.each([
    [
      'a confidence above one',
      {
        requestId: 'a',
        ok: true,
        result: { wearing: true, confidence: 5, faceFound: true, durationMs: 1, cameraOnMs: 1 },
        features: null,
      },
    ],
    [
      'a negative duration',
      {
        requestId: 'a',
        ok: true,
        result: { wearing: true, confidence: 0.5, faceFound: true, durationMs: -1, cameraOnMs: 1 },
        features: null,
      },
    ],
    ['a missing result', { requestId: 'a', ok: true, features: null }],
    [
      'a non-boolean faceFound',
      {
        requestId: 'a',
        ok: true,
        result: { wearing: null, confidence: 0.5, faceFound: 'yes', durationMs: 1, cameraOnMs: 1 },
        features: null,
      },
    ],
    ['no payload', undefined],
  ])('rejects %s', async (_label, request) => {
    await expect(invoke(INVOKE_CHANNELS.CameraReport, request)).rejects.toThrow()
    expect(glassesStub.handleReport).not.toHaveBeenCalled()
  })

  it('hands over the vision runtime as bytes', async () => {
    const assets = (await invoke(INVOKE_CHANNELS.CameraGetAssets)) as {
      model: ArrayBuffer
      wasmLoader: ArrayBuffer
      wasmBinary: ArrayBuffer
    }
    expect(assets.model.byteLength).toBe(8)
    expect(assets.wasmLoader.byteLength).toBe(4)
    expect(assets.wasmBinary.byteLength).toBe(16)
  })
})

describe('setup channels', () => {
  it('reports the current setup state', async () => {
    const state = (await invoke(INVOKE_CHANNELS.SetupGetState)) as {
      completed: boolean
      running: boolean
    }
    expect(state.completed).toBe(false)
    expect(state.running).toBe(false)
  })

  it.each([
    ['completing', INVOKE_CHANNELS.SetupComplete],
    ['skipping', INVOKE_CHANNELS.SetupSkip],
  ])('marks setup done and closes the window when %s', async (_label, channel) => {
    await invoke(channel)

    // Skipping is a real answer, not a deferral: both write the same flag.
    expect(settings.get('setup.completed')).toBe(true)
    expect(settings.get('setup.completedAt')).toBe('2026-05-20T09:00:00.000Z')
    expect(setupWindows.close).toHaveBeenCalledWith('setup')
  })

  it('clears the flag and restarts when asked to run setup again', async () => {
    await invoke(INVOKE_CHANNELS.SetupComplete)
    expect(settings.get('setup.completed')).toBe(true)

    await invoke(INVOKE_CHANNELS.SetupRerun)

    expect(settings.get('setup.completed')).toBe(false)
    expect(relaunchMock).toHaveBeenCalledTimes(1)
  })
})
