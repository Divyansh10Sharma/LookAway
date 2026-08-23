/**
 * Feeds the timer everything it needs to know about the machine.
 *
 * Responsibility: poll the system idle time, and forward the power events that
 * mean the user has gone away or come back. `TimerService` decides what to do
 * with each of them; this service only reports.
 *
 * Lifecycle: created during bootstrap after `app.whenReady()` — `powerMonitor`
 * is unavailable before then — and disposed on quit.
 *
 * Polling rather than an event: there is no "the user went idle" notification
 * on any platform. `getSystemIdleTime` is cheap and the shortest threshold the
 * schema allows is 30 seconds, so a five-second poll notices an absence well
 * inside the resolution anyone would perceive.
 */

import { powerMonitor } from 'electron'
import { SECOND_MS } from '@shared/utils/time'
import type { TimerService } from '@main/services/TimerService'
import { createLogger, type Logger } from '@main/app/logging'

const POLL_INTERVAL_MS = 5 * SECOND_MS

/** The slice of `powerMonitor` this service uses, so tests can supply one. */
export interface PowerBackend {
  getSystemIdleTime(): number
  on(event: string, listener: () => void): void
  off(event: string, listener: () => void): void
}

export interface IdleServiceDeps {
  readonly timer: TimerService
  readonly logger?: Logger
  readonly power?: PowerBackend
  readonly setInterval?: (handler: () => void, ms: number) => ReturnType<typeof setInterval>
  readonly clearInterval?: (handle: ReturnType<typeof setInterval>) => void
}

export class IdleService {
  private readonly log: Logger
  private readonly power: PowerBackend
  private readonly schedule: (handler: () => void, ms: number) => ReturnType<typeof setInterval>
  private readonly unschedule: (handle: ReturnType<typeof setInterval>) => void

  private poller: ReturnType<typeof setInterval> | null = null

  private readonly onSuspend = (): void => this.deps.timer.notifySuspend('suspend')
  private readonly onLock = (): void => this.deps.timer.notifySuspend('lock')
  private readonly onResume = (): void => this.deps.timer.notifyResume()

  constructor(private readonly deps: IdleServiceDeps) {
    this.log = deps.logger ?? createLogger('idle')
    this.power = deps.power ?? (powerMonitor as unknown as PowerBackend)
    this.schedule = deps.setInterval ?? ((handler, ms) => setInterval(handler, ms))
    this.unschedule = deps.clearInterval ?? ((handle) => clearInterval(handle))
  }

  start(): void {
    if (this.poller !== null) return

    this.power.on('suspend', this.onSuspend)
    this.power.on('resume', this.onResume)
    // Locking the screen is the same thing as walking away, and on Windows a
    // lock does not always come with a suspend.
    this.power.on('lock-screen', this.onLock)
    this.power.on('unlock-screen', this.onResume)

    this.poller = this.schedule(() => this.poll(), POLL_INTERVAL_MS)
    this.log.info(`Watching for idle time every ${POLL_INTERVAL_MS / SECOND_MS}s`)
  }

  /** Reads the current idle time and hands it to the timer. Public for tests. */
  poll(): void {
    let idleSeconds: number
    try {
      idleSeconds = this.power.getSystemIdleTime()
    } catch (error) {
      // Some Linux sessions have no idle reporting at all. Losing the idle
      // reset is a shame; crashing the timer over it would be worse.
      this.log.warn('Could not read the system idle time.', error)
      return
    }

    this.deps.timer.notifyIdle(idleSeconds * SECOND_MS)
  }

  dispose(): void {
    if (this.poller !== null) {
      this.unschedule(this.poller)
      this.poller = null
    }
    this.power.off('suspend', this.onSuspend)
    this.power.off('resume', this.onResume)
    this.power.off('lock-screen', this.onLock)
    this.power.off('unlock-screen', this.onResume)
  }
}
