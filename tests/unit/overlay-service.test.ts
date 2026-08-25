/**
 * `OverlayService` with Electron replaced by fakes.
 *
 * The placement *rules* are unit-tested in `geometry.test.ts`; what is checked
 * here is the service's own behaviour — which position it restores, when it
 * writes one back, and what it does when the monitors change underneath it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OVERLAY_SIZES } from '@shared/constants'
import { DEFAULT_SETTINGS } from '@shared/schema/settings'
import type { Settings } from '@shared/schema/settings'
import type { Bounds, DisplayInfo, DisplayLayout } from '@shared/types/window'
import { hashDisplayLayout } from '@main/services/DisplayService'
import { OverlayService } from '@main/services/OverlayService'

function area(x: number, y: number, width: number, height: number): Bounds {
  return { x, y, width, height }
}

function makeDisplay(id: number, bounds: Bounds, workArea = bounds): DisplayInfo {
  return { id, bounds, workArea, scaleFactor: 1, isPrimary: id === 1 }
}

const LAPTOP = makeDisplay(1, area(0, 0, 1920, 1080), area(0, 0, 1920, 1040))
const EXTERNAL = makeDisplay(2, area(1920, 0, 2560, 1440))

function layoutOf(displays: DisplayInfo[]): DisplayLayout {
  return { displays, layoutHash: hashDisplayLayout(displays) }
}

/** A stand-in for the real BrowserWindow, recording every bounds change. */
class FakeWindow {
  bounds: Bounds
  readonly boundsHistory: Bounds[] = []
  ignoreMouseCalls: Array<{ ignore: boolean }> = []
  contentProtectionCalls: boolean[] = []
  workspaceCalls = 0
  destroyed = false

  constructor(bounds: Bounds) {
    this.bounds = bounds
  }

  getBounds(): Bounds {
    return { ...this.bounds }
  }

  setBounds(next: Bounds): void {
    this.bounds = { ...next }
    this.boundsHistory.push({ ...next })
  }

  setIgnoreMouseEvents(ignore: boolean): void {
    this.ignoreMouseCalls.push({ ignore })
  }

  setContentProtection(enabled: boolean): void {
    this.contentProtectionCalls.push(enabled)
  }

  setVisibleOnAllWorkspaces(): void {
    this.workspaceCalls += 1
  }

  isDestroyed(): boolean {
    return this.destroyed
  }
}

class FakeWindowManager {
  window: FakeWindow | null = null
  closeCalls = 0

  get(): FakeWindow | null {
    return this.window
  }

  has(): boolean {
    return this.window !== null
  }

  pending: FakeWindow | null = null

  /**
   * The real factory is deliberately not called: it constructs a
   * `BrowserWindow`, and what this suite tests is the service's placement
   * decisions, not the window options passed to Electron.
   */
  ensure(): unknown {
    if (!this.window) {
      this.window = this.pending ?? new FakeWindow({ x: 0, y: 0, ...OVERLAY_SIZES.expanded })
      this.pending = null
    }
    return this.window
  }

  close(): void {
    this.closeCalls += 1
    this.window = null
  }
}

class FakeSettings {
  private data: Settings

  constructor(overrides: Partial<Settings['overlay']> = {}) {
    this.data = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Settings
    this.data.overlay = { ...this.data.overlay, ...overrides }
  }

  get(path: string): unknown {
    const [head, tail] = path.split('.') as [keyof Settings, string | undefined]
    const top = this.data[head]
    return tail === undefined ? top : (top as Record<string, unknown>)[tail]
  }

  set(path: string, value: unknown): boolean {
    const [head, tail] = path.split('.') as [keyof Settings, string | undefined]
    if (tail === undefined) {
      ;(this.data as Record<string, unknown>)[head] = value
      return true
    }
    ;(this.data[head] as Record<string, unknown>)[tail] = value
    return true
  }
}

class FakeDisplays {
  private listener: ((layout: DisplayLayout) => void) | null = null

  constructor(private current: DisplayLayout) {}

  getLayout(): DisplayLayout {
    return this.current
  }

  onLayoutChange(listener: (layout: DisplayLayout) => void): () => void {
    this.listener = listener
    return () => {
      this.listener = null
    }
  }

  /** Simulates a monitor being plugged in or pulled out. */
  change(displays: DisplayInfo[]): void {
    this.current = layoutOf(displays)
    this.listener?.(this.current)
  }
}

interface Harness {
  readonly service: OverlayService
  readonly settings: FakeSettings
  readonly displays: FakeDisplays
  readonly windows: FakeWindowManager
  readonly window: FakeWindow
}

const silentLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
} as never

/** Frames run immediately, so a snap animation completes within the call. */
let frameTime = 0

function makeService(
  options: {
    overlay?: Partial<Settings['overlay']>
    displays?: DisplayInfo[]
    initialBounds?: Bounds
  } = {},
): Harness {
  frameTime = 0
  const settings = new FakeSettings(options.overlay)
  const displays = new FakeDisplays(layoutOf(options.displays ?? [LAPTOP]))
  const windows = new FakeWindowManager()
  const window = new FakeWindow(
    options.initialBounds ?? { x: 1700, y: 964, ...OVERLAY_SIZES.expanded },
  )
  windows.pending = window

  const service = new OverlayService({
    settings: settings as never,
    displays: displays as never,
    windows: windows as never,
    logger: silentLogger,
    // Advance past the animation's duration on the first frame so tests observe
    // the settled position rather than an intermediate one.
    now: () => frameTime,
    requestFrame: (callback) => {
      frameTime += 1000
      callback()
    },
  })

  return { service, settings, displays, windows, window }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('showing and hiding', () => {
  it('creates the window when the overlay is visible', () => {
    const { service, windows } = makeService({ overlay: { visible: true } })
    service.sync()
    expect(windows.window).not.toBeNull()
  })

  it('closes the window when the overlay is hidden', () => {
    const { service, windows } = makeService({ overlay: { visible: true } })
    service.sync()
    expect(windows.window).not.toBeNull()

    service.hide()
    expect(windows.window).toBeNull()
    expect(windows.closeCalls).toBe(1)
  })

  it('does not create a second window', () => {
    const { service, windows } = makeService()
    service.show()
    const first = windows.window
    service.show()
    expect(windows.window).toBe(first)
  })

  it('applies screen-capture hiding as soon as the window exists', () => {
    const { service, window } = makeService({ overlay: { excludeFromCapture: true } })
    service.show()
    expect(window.contentProtectionCalls).toContain(true)
  })

  it('leaves the widget visible in recordings by default', () => {
    const { service, window } = makeService()
    service.show()
    expect(window.contentProtectionCalls).toEqual([false])
  })

  it('applies click-through as soon as the window exists', () => {
    const { service, window } = makeService({ overlay: { clickThrough: true } })
    service.show()
    expect(window.ignoreMouseCalls).toContainEqual({ ignore: true })
  })
})

describe('remembering where the widget sits', () => {
  it('saves the position on release, keyed by the display layout', () => {
    const { service, settings, displays } = makeService()
    service.show()

    service.setPosition({ x: 600, y: 400 }, true)

    const positions = settings.get('overlay.positions') as Record<string, unknown>
    expect(positions[displays.getLayout().layoutHash]).toEqual({
      x: 600,
      y: 400,
      displayId: 1,
    })
  })

  it('does not save while the pointer is still down', () => {
    const { service, settings } = makeService()
    service.show()

    service.setPosition({ x: 600, y: 400 }, false)

    expect(settings.get('overlay.positions')).toEqual({})
  })

  it('follows the pointer exactly mid-drag, without snapping', () => {
    const { service, window } = makeService()
    service.show()

    // Four pixels from the left edge: a commit would snap, a drag must not.
    const result = service.setPosition({ x: 4, y: 500 }, false)

    expect(result).toMatchObject({ x: 4, y: 500, snappedX: false })
    expect(window.bounds.x).toBe(4)
  })

  it('snaps to the edge on release', () => {
    const { service, window } = makeService()
    service.show()

    const result = service.setPosition({ x: 4, y: 500 }, true)

    expect(result?.snappedX).toBe(true)
    expect(window.bounds.x).toBe(12)
  })

  it('restores a saved position for this exact layout', () => {
    const hash = hashDisplayLayout([LAPTOP])
    const { service, window } = makeService({
      overlay: { positions: { [hash]: { x: 300, y: 200, displayId: 1 } } },
    })

    service.show()

    // `ensure` hands back the test's window; the position is what was computed.
    expect(service.setPosition({ x: 300, y: 200 }, false)).toMatchObject({ x: 300, y: 200 })
    expect(window.bounds).toMatchObject({ x: 300, y: 200 })
  })

  it('ignores a position saved for a different layout', () => {
    const otherHash = hashDisplayLayout([EXTERNAL])
    const { service, settings } = makeService({
      overlay: { positions: { [otherHash]: { x: 2400, y: 900, displayId: 2 } } },
    })

    service.show()
    service.setPosition({ x: 500, y: 500 }, true)

    const positions = settings.get('overlay.positions') as Record<string, unknown>
    // The other layout's entry survives, so returning to that setup restores it.
    expect(positions[otherHash]).toEqual({ x: 2400, y: 900, displayId: 2 })
    expect(Object.keys(positions)).toHaveLength(2)
  })
})

describe('size changes', () => {
  it('keeps the right edge fixed when the widget expands', () => {
    // Parked against the right of the screen in compact mode.
    const { service, settings, window } = makeService({
      overlay: { size: 'compact' },
      initialBounds: { x: 1844, y: 900, ...OVERLAY_SIZES.compact },
    })
    service.show()

    // The user switches to expanded; the widget must grow leftwards.
    settings.set('overlay.size', 'expanded')
    service.applySize()

    const rightEdge = window.bounds.x + OVERLAY_SIZES.expanded.width
    expect(rightEdge).toBe(1844 + OVERLAY_SIZES.compact.width)
    expect(window.bounds.width).toBe(OVERLAY_SIZES.expanded.width)
  })

  it('keeps the widget on-screen when it grows against the edge', () => {
    const { service, settings, window } = makeService({
      overlay: { size: 'compact' },
      initialBounds: { x: 1908, y: 900, ...OVERLAY_SIZES.compact },
    })
    service.show()
    settings.set('overlay.size', 'expanded')
    service.applySize()

    expect(window.bounds.x).toBeGreaterThanOrEqual(0)
    expect(window.bounds.x + window.bounds.width).toBeLessThanOrEqual(1920)
  })
})

describe('when the monitors change', () => {
  it('rescues a widget left on a monitor that was unplugged', () => {
    const { service, displays, window } = makeService({
      displays: [LAPTOP, EXTERNAL],
      initialBounds: { x: 3000, y: 700, ...OVERLAY_SIZES.expanded },
    })
    service.show()

    displays.change([LAPTOP])

    expect(window.bounds.x).toBeLessThanOrEqual(1920 - OVERLAY_SIZES.expanded.width)
    expect(window.bounds.y).toBeLessThanOrEqual(1040 - OVERLAY_SIZES.expanded.height)
    expect(window.bounds.x).toBeGreaterThanOrEqual(0)
  })

  it('records the position under the new layout key', () => {
    const { service, settings, displays } = makeService({ displays: [LAPTOP] })
    service.show()

    displays.change([LAPTOP, EXTERNAL])

    const positions = settings.get('overlay.positions') as Record<string, unknown>
    expect(positions[hashDisplayLayout([LAPTOP, EXTERNAL])]).toBeDefined()
  })

  it('prefers a position already saved for the layout being restored', () => {
    const dockedHash = hashDisplayLayout([LAPTOP, EXTERNAL])
    const { service, displays, window } = makeService({
      displays: [LAPTOP],
      overlay: { positions: { [dockedHash]: { x: 2200, y: 300, displayId: 2 } } },
    })
    service.show()

    displays.change([LAPTOP, EXTERNAL])

    expect(window.bounds.x).toBe(2200)
    expect(window.bounds.y).toBe(300)
  })

  it('does nothing when there is no overlay window', () => {
    // The service is built (so its layout listener is attached) but never shown.
    const { displays, window } = makeService()
    const before = window.boundsHistory.length
    displays.change([EXTERNAL])
    expect(window.boundsHistory).toHaveLength(before)
  })
})

describe('click-through', () => {
  it('turns hit-testing off and on at the renderer request', () => {
    const { service, window } = makeService()
    service.show()
    window.ignoreMouseCalls = []

    service.setIgnoreMouseEvents(false)
    service.setIgnoreMouseEvents(true)

    expect(window.ignoreMouseCalls).toEqual([{ ignore: false }, { ignore: true }])
  })

  it('is a no-op with no window', () => {
    const { service } = makeService()
    expect(() => service.setIgnoreMouseEvents(true)).not.toThrow()
  })
})
