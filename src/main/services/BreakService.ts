/**
 * Puts a break screen on every display when a break starts, and takes them
 * away when it ends.
 *
 * Responsibility: the lifecycle of the break windows and the sounds that go
 * with them. It reacts to `TimerService` rather than driving it — the state
 * machine decides when a break happens; this decides what the user sees.
 *
 * Lifecycle: created during bootstrap, subscribes to the timer for the life of
 * the process, `dispose()` drops the subscriptions and closes any open screens.
 */

import { EVENT_CHANNELS } from '@shared/ipc/channels'
import type { BreakOutcome } from '@shared/types/timer'
import type { SettingsService } from '@main/services/SettingsService'
import type { DisplayService } from '@main/services/DisplayService'
import type { SoundService } from '@main/services/SoundService'
import type { TimerService } from '@main/services/TimerService'
import type { WindowManager } from '@main/windows/WindowManager'
import { createBreakWindow, type BreakWindowOptions } from '@main/windows/breakWindow'
import type { BrowserWindow } from 'electron'
import { createLogger, type Logger } from '@main/app/logging'

/**
 * How long the "Nice — back to it" confirmation stays up after a completed
 * break. Matches the 800ms fade in the renderer, plus a little slack so the
 * window is never torn down mid-animation.
 */
const CONFIRMATION_MS = 950

export interface BreakServiceDeps {
  readonly settings: SettingsService
  readonly displays: DisplayService
  readonly timer: TimerService
  readonly sound: SoundService
  readonly windows: WindowManager
  readonly logger?: Logger
  readonly setTimeout?: (handler: () => void, ms: number) => ReturnType<typeof setTimeout>
  readonly clearTimeout?: (handle: ReturnType<typeof setTimeout>) => void
  /** Injected so tests can run the service without a real BrowserWindow. */
  readonly createWindow?: (options: BreakWindowOptions) => BrowserWindow
}

export class BreakService {
  private readonly log: Logger
  private readonly schedule: (handler: () => void, ms: number) => ReturnType<typeof setTimeout>
  private readonly unschedule: (handle: ReturnType<typeof setTimeout>) => void
  private readonly unsubscribes: Array<() => void> = []
  private readonly createWindow: (options: BreakWindowOptions) => BrowserWindow

  private closeTimer: ReturnType<typeof setTimeout> | null = null
  /** Set by `breakEnded`, consumed by the phase change that follows it. */
  private pendingOutcome: BreakOutcome | null = null

  constructor(private readonly deps: BreakServiceDeps) {
    this.log = deps.logger ?? createLogger('break')
    this.schedule = deps.setTimeout ?? ((handler, ms) => setTimeout(handler, ms))
    this.unschedule = deps.clearTimeout ?? ((handle) => clearTimeout(handle))
    this.createWindow = deps.createWindow ?? createBreakWindow

    /**
     * Break screens are shown exactly when the timer is in `BREAK`, and the
     * phase is the only thing consulted.
     *
     * Reacting to `breakEnded` alone was not enough: postponing from the break
     * screen, or pausing mid-break, leaves `BREAK` without ending a break at
     * all, and the screens stayed up with a frozen countdown. `breakEnded`
     * still arrives first when there is one, and only says *how* it ended.
     */
    this.unsubscribes.push(
      deps.timer.on('breakEnded', ({ outcome }) => {
        this.pendingOutcome = outcome
      }),
    )
    this.unsubscribes.push(
      deps.timer.on('phaseChange', ({ from, to }) => {
        if (to === 'BREAK') this.openBreakScreens()
        else if (from === 'BREAK') this.closeBreakScreens()
      }),
    )
  }

  /** True while break screens are on screen. */
  isBreakVisible(): boolean {
    return this.deps.windows.getBreakWindows().length > 0
  }

  dispose(): void {
    this.cancelPendingClose()
    for (const unsubscribe of this.unsubscribes) unsubscribe()
    this.unsubscribes.length = 0
    this.deps.windows.closeBreakWindows()
  }

  // --------------------------------------------------------------- internals

  private openBreakScreens(): void {
    // A break can be triggered while the previous screens are still fading out.
    this.cancelPendingClose()
    this.pendingOutcome = null
    this.deps.windows.closeBreakWindows()

    const { displays } = this.deps.displays.getLayout()
    if (displays.length === 0) {
      this.log.warn('A break started with no displays connected.')
      return
    }

    const strictMode = this.deps.settings.get('timer.strictMode')
    const focused = this.deps.displays.activeDisplay()

    for (const display of displays) {
      const window = this.createWindow({
        display,
        isPrimary: display.id === focused.id,
        strictMode,
      })
      this.deps.windows.addBreakWindow(window)
    }

    this.log.info(`Break screens opened on ${displays.length} display(s)`)
    this.deps.sound.play('chime')
  }

  /**
   * A break that ran its course earns its closing note and a moment of
   * confirmation. A break the user cut short — skipped, postponed, paused —
   * gets neither: they asked for their screen back, so they get it at once.
   */
  private closeBreakScreens(): void {
    const outcome = this.pendingOutcome
    this.pendingOutcome = null

    if (!this.isBreakVisible()) return

    if (outcome !== 'completed') {
      this.deps.windows.closeBreakWindows()
      return
    }

    this.deps.sound.play('soft-ding')

    for (const window of this.deps.windows.getBreakWindows()) {
      if (window.webContents.isDestroyed()) continue
      window.webContents.send(EVENT_CHANNELS.BreakEnded, { outcome })
    }

    this.closeTimer = this.schedule(() => {
      this.closeTimer = null
      this.deps.windows.closeBreakWindows()
    }, CONFIRMATION_MS)
  }

  private cancelPendingClose(): void {
    if (this.closeTimer === null) return
    this.unschedule(this.closeTimer)
    this.closeTimer = null
  }
}
