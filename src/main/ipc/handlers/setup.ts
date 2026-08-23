/**
 * IPC handlers for the `setup:*` domain.
 *
 * **This file is not part of the removable unit.** The setup module in
 * `src/main/setup/` can be deleted; these handlers cannot, because
 * `IpcRegistry.assertComplete()` refuses to start an app with a declared
 * channel that has no handler.
 *
 * That is not a workaround — it is the right split. Marking setup as done is a
 * settings write, and settings outlive the wizard that happens to write them.
 * With the module gone, nothing ever calls these; with it present, they are all
 * it needs.
 */

import { INVOKE_CHANNELS } from '@shared/ipc/channels'
import type { SetupState } from '@shared/types/setup'
import type { SettingsService } from '@main/services/SettingsService'
import type { WindowManager } from '@main/windows/WindowManager'
import type { IpcRegistry } from '@main/ipc/registry'

export interface SetupHandlerDeps {
  readonly settings: SettingsService
  readonly windows: WindowManager
  /** Restarts the app, so setup runs through its normal launch path. */
  readonly relaunch: () => void
  readonly now?: () => Date
}

export function registerSetupHandlers(registry: IpcRegistry, deps: SetupHandlerDeps): void {
  const now = deps.now ?? ((): Date => new Date())

  const state = (): SetupState => {
    const setup = deps.settings.get('setup')
    return {
      completed: setup.completed,
      completedAt: setup.completedAt,
      version: setup.version,
      running: deps.windows.has('setup'),
    }
  }

  /**
   * Both finishing and skipping mark setup as done.
   *
   * Skipping is a real answer, not a deferral: someone who dismissed the wizard
   * does not want to be shown it again every launch. Settings → "Run setup
   * again" is how they get it back.
   */
  const finish = (): void => {
    deps.settings.setMany([
      { path: 'setup.completed', value: true },
      { path: 'setup.completedAt', value: now().toISOString() },
    ])
    deps.windows.close('setup')
  }

  registry.handleVoid(INVOKE_CHANNELS.SetupGetState, () => state())
  registry.handleVoid(INVOKE_CHANNELS.SetupComplete, finish)
  registry.handleVoid(INVOKE_CHANNELS.SetupSkip, finish)

  /**
   * "Run setup again" clears the flag and restarts.
   *
   * Restarting rather than opening the window directly is deliberate: it means
   * the wizard is only ever reached through `maybeRunSetup`, the one
   * failure-tolerant call site. A second path would be a second thing to get
   * wrong when the setup module has been deleted.
   */
  registry.handleVoid(INVOKE_CHANNELS.SetupRerun, () => {
    deps.settings.set('setup.completed', false)
    deps.relaunch()
  })
}
