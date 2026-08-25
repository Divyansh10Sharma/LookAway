/**
 * Automatic updates — wired, and switched off.
 *
 * Responsibility: own the `electron-updater` lifecycle so that turning updates
 * on later is a configuration change rather than a feature. Nothing here
 * reaches the network unless it is explicitly enabled *and* a publish feed has
 * been configured, and neither is true in this build (SPEC.md §4).
 *
 * Lifecycle: created during bootstrap, does nothing, disposed on quit.
 *
 * **Why it is off.** Two reasons, and both would have to be addressed before
 * flipping it:
 *
 * 1. `electron-builder.yml` sets `publish: null`, so there is no feed to check.
 *    With one configured, `autoUpdater` would know where to look.
 * 2. The app is not code-signed. On Windows an unsigned update is installed
 *    without complaint, which is precisely the problem: an update channel that
 *    cannot verify what it downloaded is a worse position than having no update
 *    channel at all.
 *
 * Until both are settled, this class exists to hold the shape of the thing and
 * to guarantee that no part of the app is quietly talking to an update server.
 * `tests/unit/network-purity.test.ts` covers the rest of the codebase; this is
 * the one file that could legitimately reach the network, which is why it is
 * inert by construction rather than by a runtime flag someone might flip
 * without reading this.
 */

import { createLogger, type Logger } from '@main/app/logging'

export interface UpdateServiceDeps {
  readonly logger?: Logger
  /**
   * Turning this on is not sufficient on its own: a publish feed has to exist
   * too. It is here so the wiring can be exercised, not as a user setting.
   */
  readonly enabled?: boolean
}

export type UpdateState = 'disabled' | 'idle' | 'checking' | 'available' | 'downloaded' | 'error'

export class UpdateService {
  private readonly log: Logger
  private readonly enabled: boolean
  private state: UpdateState = 'disabled'

  constructor(deps: UpdateServiceDeps = {}) {
    this.log = deps.logger ?? createLogger('update')
    this.enabled = deps.enabled ?? false
  }

  /** What the About page would show, if updates were switched on. */
  getState(): UpdateState {
    return this.state
  }

  isEnabled(): boolean {
    return this.enabled
  }

  /**
   * Starts the updater, if it is enabled.
   *
   * The import is dynamic so that `electron-updater` is not even loaded in a
   * build with updates off — which is the strongest available guarantee that it
   * cannot open a connection.
   */
  async start(): Promise<void> {
    if (!this.enabled) {
      this.log.info('Automatic updates are disabled; no update server will be contacted.')
      this.state = 'disabled'
      return
    }

    try {
      const { autoUpdater } = await import('electron-updater')

      autoUpdater.logger = this.log
      autoUpdater.autoDownload = false
      autoUpdater.autoInstallOnAppQuit = false

      autoUpdater.on('checking-for-update', () => {
        this.state = 'checking'
      })
      autoUpdater.on('update-available', () => {
        this.state = 'available'
        this.log.info('An update is available.')
      })
      autoUpdater.on('update-not-available', () => {
        this.state = 'idle'
      })
      autoUpdater.on('update-downloaded', () => {
        this.state = 'downloaded'
      })
      autoUpdater.on('error', (error) => {
        // A failed update check is never worth interrupting anyone over. The
        // app works exactly as well on the version already installed.
        this.state = 'error'
        this.log.warn('Could not check for updates.', error)
      })

      this.state = 'idle'
      await autoUpdater.checkForUpdates()
    } catch (error) {
      this.state = 'error'
      this.log.warn('The updater could not be started.', error)
    }
  }

  dispose(): void {
    this.state = 'disabled'
  }
}
