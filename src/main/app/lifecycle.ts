/**
 * App lifecycle: the single-instance lock, ready/quit sequencing, the macOS
 * activate behaviour, and the top-level crash handlers.
 *
 * Everything that must happen exactly once, in a particular order, happens
 * here. `index.ts` stays a wiring file.
 */

import { app } from 'electron'
import { APP_NAME } from '@shared/constants'
import { createLogger, type Logger } from '@main/app/logging'

export interface LifecycleDeps {
  /** Builds every service and window. Runs once, after `app.whenReady()`. */
  readonly start: () => Promise<void>
  /** Shows the dashboard, creating it if needed. */
  readonly showMain: () => void
  /** Tears down services before the process exits. */
  readonly stop: () => void
}

export class Lifecycle {
  private readonly log: Logger
  private quitting = false

  constructor(
    private readonly deps: LifecycleDeps,
    logger?: Logger,
  ) {
    this.log = logger ?? createLogger('lifecycle')
  }

  /** True once the user has actually asked to quit. */
  isQuitting(): boolean {
    return this.quitting
  }

  /**
   * Acquires the single-instance lock.
   *
   * A second launch should raise the running app's dashboard, not start a
   * competing timer. Returns false when this process is the second instance and
   * should exit immediately.
   */
  acquireSingleInstanceLock(): boolean {
    const gotLock = app.requestSingleInstanceLock()
    if (!gotLock) {
      this.log.info('Another instance is already running; exiting.')
      return false
    }

    app.on('second-instance', () => {
      this.log.info('Second instance launched; focusing the dashboard.')
      this.deps.showMain()
    })

    return true
  }

  /** Installs handlers that keep the app alive through recoverable failures. */
  installCrashHandlers(): void {
    process.on('uncaughtException', (error) => {
      this.log.error('Uncaught exception in the main process', error)
    })

    process.on('unhandledRejection', (reason) => {
      this.log.error('Unhandled promise rejection in the main process', reason)
    })

    app.on('render-process-gone', (_event, _contents, details) => {
      this.log.error(`A renderer process went away: ${details.reason}`)
    })

    app.on('child-process-gone', (_event, details) => {
      this.log.error(`A child process went away: ${details.type} / ${details.reason}`)
    })
  }

  /** Wires the platform lifecycle events and runs `start` when Electron is ready. */
  async run(): Promise<void> {
    app.setName(APP_NAME)

    /**
     * Break screens and toasts appear on their own, with no click to open them,
     * so under Chromium's default policy their chime would be blocked as
     * unrequested autoplay. The sounds are the user's own setting, bundled
     * locally, and play only in the app's own windows.
     *
     * Must be set before the app is ready.
     */
    app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

    // Windows needs this for notifications to be attributed to the app.
    if (process.platform === 'win32') app.setAppUserModelId('com.lookaway.app')

    // macOS: clicking the dock icon reopens the dashboard.
    app.on('activate', () => this.deps.showMain())

    app.on('window-all-closed', () => {
      // LookAway keeps running with no windows: the timer and tray live on.
      // Quitting is an explicit act, from the tray, the menu, or the dashboard.
    })

    app.on('before-quit', () => {
      this.quitting = true
    })

    app.on('will-quit', () => {
      this.deps.stop()
    })

    await app.whenReady()
    this.log.info(`${APP_NAME} ${app.getVersion()} starting on ${process.platform}`)
    await this.deps.start()
  }

  /** Begins a clean shutdown. */
  quit(): void {
    this.quitting = true
    app.quit()
  }
}

/**
 * Runs the detachable setup module, if it is present.
 *
 * The import is dynamic and failure-tolerant on purpose: deleting
 * `src/main/setup/setupModule.ts` must leave a working app (SPEC.md §9). The
 * real implementation lands in Phase 9; until then the module does not exist,
 * which is exactly the case this function is built to survive.
 */
export function isModuleNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const code = (error as { code?: unknown }).code
  if (code === 'MODULE_NOT_FOUND' || code === 'ERR_MODULE_NOT_FOUND') return true
  const message = (error as { message?: unknown }).message
  return (
    typeof message === 'string' && /cannot find module|failed to (?:load|resolve)/i.test(message)
  )
}
