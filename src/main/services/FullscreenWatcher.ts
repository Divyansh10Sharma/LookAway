/**
 * Notices when a full-screen application is in the foreground, so the timer can
 * hold off rather than throwing a break screen over a film or a presentation.
 *
 * **What is actually detectable.** Electron exposes no API for the foreground
 * window of another application, and this project takes no native dependencies.
 * So the guard is honest about where it works:
 *
 * - **macOS** — a full-screen app hides the menu bar and the dock, which makes
 *   the primary display's work area equal its full bounds. That is a real,
 *   reliable signal, and it is what this watcher reads.
 * - **Windows and Linux** — no equivalent signal exists without querying the
 *   foreground window through the platform API, which needs native code. The
 *   guard reports itself unsupported, and the dashboard says so plainly rather
 *   than offering a switch that does nothing.
 *
 * SPEC.md §5 asks to "detect per-OS as best you can; degrade gracefully where
 * you can't", which is exactly this shape.
 */

import { screen } from 'electron'
import { SECOND_MS } from '@shared/utils/time'
import type { SettingsService } from '@main/services/SettingsService'
import type { TimerService } from '@main/services/TimerService'
import { createLogger, type Logger } from '@main/app/logging'

const POLL_INTERVAL_MS = 3 * SECOND_MS

/** The slice of `screen` this watcher reads. */
export interface ScreenBackend {
  getPrimaryDisplay(): {
    bounds: { width: number; height: number }
    workArea: { width: number; height: number }
  }
}

export interface FullscreenWatcherDeps {
  readonly settings: SettingsService
  readonly timer: TimerService
  readonly logger?: Logger
  readonly platform?: NodeJS.Platform
  readonly screen?: ScreenBackend
  readonly setInterval?: (handler: () => void, ms: number) => ReturnType<typeof setInterval>
  readonly clearInterval?: (handle: ReturnType<typeof setInterval>) => void
}

/** True on platforms where the guard can actually detect anything. */
export function isFullscreenDetectionSupported(platform: NodeJS.Platform): boolean {
  return platform === 'darwin'
}

export class FullscreenWatcher {
  private readonly log: Logger
  private readonly platform: NodeJS.Platform
  private readonly screenBackend: ScreenBackend
  private readonly schedule: (handler: () => void, ms: number) => ReturnType<typeof setInterval>
  private readonly unschedule: (handle: ReturnType<typeof setInterval>) => void

  private poller: ReturnType<typeof setInterval> | null = null
  private lastReported = false

  constructor(private readonly deps: FullscreenWatcherDeps) {
    this.log = deps.logger ?? createLogger('fullscreen')
    this.platform = deps.platform ?? process.platform
    this.screenBackend = deps.screen ?? (screen as unknown as ScreenBackend)
    this.schedule = deps.setInterval ?? ((handler, ms) => setInterval(handler, ms))
    this.unschedule = deps.clearInterval ?? ((handle) => clearInterval(handle))
  }

  get supported(): boolean {
    return isFullscreenDetectionSupported(this.platform)
  }

  start(): void {
    if (!this.supported) {
      this.log.info(`Full-screen detection is not available on ${this.platform}; guard disabled.`)
      return
    }
    if (this.poller !== null) return
    this.poller = this.schedule(() => this.poll(), POLL_INTERVAL_MS)
  }

  /** Checks once and reports any change. Public so tests can drive it. */
  poll(): void {
    if (!this.supported) return
    if (!this.deps.settings.get('timer.pauseOnFullscreen')) {
      // The setting can be turned off mid-session; release any guard we applied.
      if (this.lastReported) {
        this.lastReported = false
        this.deps.timer.notifyFullscreen(false)
      }
      return
    }

    const active = this.detect()
    if (active === this.lastReported) return
    this.lastReported = active
    this.deps.timer.notifyFullscreen(active)
  }

  dispose(): void {
    if (this.poller === null) return
    this.unschedule(this.poller)
    this.poller = null
  }

  /**
   * On macOS the menu bar and dock are always reserved out of the work area —
   * unless a full-screen app has hidden them, at which point the work area
   * grows to the full bounds of the display.
   */
  private detect(): boolean {
    try {
      const display = this.screenBackend.getPrimaryDisplay()
      return (
        display.workArea.height >= display.bounds.height &&
        display.workArea.width >= display.bounds.width
      )
    } catch (error) {
      this.log.warn('Could not read the display work area.', error)
      return false
    }
  }
}
