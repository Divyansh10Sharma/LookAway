/**
 * App lifecycle: the single-instance lock, ready/quit sequencing, the macOS
 * activate behaviour, and the top-level crash handlers.
 *
 * Everything that must happen exactly once, in a particular order, happens
 * here. `index.ts` stays a wiring file.
 */

import { app } from 'electron'
import { APP_NAME } from '@shared/constants'
import type { SetupDeps, SetupOutcome } from '@shared/types/setup'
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
 * True when an error means "that module is not there", rather than "that
 * module is there and threw".
 *
 * The distinction matters: the first is the supported case of a deleted setup
 * flow, and the second is a bug that deserves to be logged as one. Node names
 * it differently depending on the module system, and a bundler that left the
 * import unresolved names it differently again, so all three shapes are
 * recognised.
 */
export function isModuleNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false

  const code = (error as { code?: unknown }).code
  if (code === 'MODULE_NOT_FOUND' || code === 'ERR_MODULE_NOT_FOUND') return true

  const message = (error as { message?: unknown }).message
  return (
    typeof message === 'string' &&
    /cannot find module|failed to (?:load|resolve|fetch)|module not found|dynamically imported module/i.test(
      message,
    )
  )
}

/**
 * Runs the setup flow, if there is one.
 *
 * The import is dynamic and failure-tolerant on purpose: deleting
 * `src/main/setup/setupModule.ts` must leave a working app that boots straight
 * into the dashboard with defaults (SPEC.md §9). This is the single call site,
 * and the only place in the main process that knows a setup flow can exist.
 *
 * It goes through the `@setup/*` alias rather than a relative path so that
 * TypeScript can fall back to the ambient declaration in
 * `src/shared/types/setup-module.d.ts` when the file is gone; a relative import
 * of a missing file is an error nothing can suppress.
 *
 * Every failure path ends the same way — mark setup done and carry on. A
 * missing module is expected and logged as information; a module that throws is
 * a bug and logged as one, but neither stops the app from starting.
 */
export async function maybeRunSetup(deps: SetupDeps): Promise<SetupOutcome> {
  try {
    const module = await import('@setup/setupModule')
    const setup = module.default(deps)

    if (!setup.shouldRun()) return 'skipped'
    return await setup.run()
  } catch (error) {
    if (isModuleNotFound(error)) {
      deps.log.info('Setup module absent — continuing with defaults.')
    } else {
      deps.log.warn('Setup failed; continuing with defaults.', error)
    }

    deps.settings.set('setup.completed', true)
    return 'unavailable'
  }
}
