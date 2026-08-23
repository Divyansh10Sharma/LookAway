/**
 * Main-process entry point.
 *
 * Wiring only: build the services, register the IPC handlers, open the first
 * windows, and hand control to `Lifecycle`. Anything with behaviour of its own
 * belongs in `app/`, `services/` or `windows/`.
 *
 * Services that touch Electron modules unavailable before `app.whenReady()` —
 * `screen`, `powerMonitor`, `Tray` — are built inside `start()`, not at module
 * scope.
 */

import { app } from 'electron'
import { initLogging, createLogger } from '@main/app/logging'
import { Lifecycle } from '@main/app/lifecycle'
import { SettingsService } from '@main/services/SettingsService'
import { DisplayService } from '@main/services/DisplayService'
import { TimerService } from '@main/services/TimerService'
import { OverlayService } from '@main/services/OverlayService'
import { WindowManager } from '@main/windows/WindowManager'
import { createMainWindow } from '@main/windows/mainWindow'
import { showOverlayMenu } from '@main/windows/overlayMenu'
import { IpcRegistry } from '@main/ipc/registry'
import { registerSettingsHandlers } from '@main/ipc/handlers/settings'
import { registerAppHandlers } from '@main/ipc/handlers/app'
import { registerTimerHandlers } from '@main/ipc/handlers/timer'
import { registerWindowHandlers } from '@main/ipc/handlers/window'
import { EVENT_CHANNELS } from '@shared/ipc/channels'
import type { SettingsPath } from '@shared/schema/paths'

const isDev = !app.isPackaged

initLogging(isDev)
const log = createLogger('main')

const windows = new WindowManager()
const registry = new IpcRegistry()

let settings: SettingsService | null = null
let displays: DisplayService | null = null
let timer: TimerService | null = null
let overlay: OverlayService | null = null

function showMain(): void {
  if (!settings) return
  const deps = { settings, isQuitting: () => lifecycle.isQuitting() }
  windows.ensure('main', () => createMainWindow(deps))
  windows.focus('main')
}

/** Which overlay concern, if any, a changed settings path affects. */
function applyOverlaySettings(changed: readonly SettingsPath[]): void {
  if (!overlay) return
  if (changed.includes('overlay.visible')) overlay.sync()
  if (changed.includes('overlay.size')) overlay.applySize()
  if (changed.includes('overlay.clickThrough')) overlay.applyClickThrough()
  if (changed.includes('overlay.showOnAllWorkspaces')) overlay.applyWorkspaceVisibility()
}

async function start(): Promise<void> {
  const settingsService = new SettingsService()
  settings = settingsService
  const displayService = new DisplayService()
  displays = displayService

  const timerService = new TimerService({ getSettings: () => settingsService.get('timer') })
  timer = timerService

  const overlayService = new OverlayService({
    settings: settingsService,
    displays: displayService,
    windows,
  })
  overlay = overlayService

  timerService.on('state', (state) => windows.broadcast(EVENT_CHANNELS.TimerState, state))

  settingsService.onChange(({ settings: next, changedPaths }) => {
    windows.broadcast(EVENT_CHANNELS.SettingsChanged, { settings: next, changedPaths })
    // Interval lengths and guard behaviour can change mid-cycle.
    if (changedPaths.some((path) => path === 'timer' || path.startsWith('timer.'))) {
      timerService.notifySettingsChanged()
    }
    applyOverlaySettings(changedPaths)
  })

  registerSettingsHandlers(registry, settingsService)
  registerAppHandlers(registry, { isDev, quit: () => lifecycle.quit() })
  registerTimerHandlers(registry, timerService)
  registerWindowHandlers(registry, {
    windows,
    displays: displayService,
    overlay: overlayService,
    showMain,
    showOverlayMenu: () => {
      const window = windows.get('overlay')
      if (!window) return
      showOverlayMenu(window, {
        settings: settingsService,
        timer: timerService,
        showMain,
        quit: () => lifecycle.quit(),
      })
    },
  })
  registry.assertComplete()

  if (settingsService.get('startTimerOnLaunch')) timerService.start()
  overlayService.sync()

  showMain()
}

function stop(): void {
  registry.dispose()
  overlay?.dispose()
  timer?.dispose()
  displays?.dispose()
  settings?.dispose()
  windows.dispose()
  log.info('Shutdown complete')
}

const lifecycle = new Lifecycle({ start, showMain, stop })

if (!lifecycle.acquireSingleInstanceLock()) {
  app.quit()
} else {
  lifecycle.installCrashHandlers()
  void lifecycle.run()
}
