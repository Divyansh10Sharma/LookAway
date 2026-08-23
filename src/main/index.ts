/**
 * Main-process entry point.
 *
 * Wiring only: build the services, register the IPC handlers, open the first
 * window, and hand control to `Lifecycle`. Anything with behaviour of its own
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
import { WindowManager } from '@main/windows/WindowManager'
import { createMainWindow } from '@main/windows/mainWindow'
import { IpcRegistry } from '@main/ipc/registry'
import { registerSettingsHandlers } from '@main/ipc/handlers/settings'
import { registerAppHandlers } from '@main/ipc/handlers/app'
import { registerTimerHandlers } from '@main/ipc/handlers/timer'
import { registerWindowHandlers } from '@main/ipc/handlers/window'
import { EVENT_CHANNELS } from '@shared/ipc/channels'

const isDev = !app.isPackaged

initLogging(isDev)
const log = createLogger('main')

const windows = new WindowManager()
const registry = new IpcRegistry()

let settings: SettingsService | null = null
let displays: DisplayService | null = null
let timer: TimerService | null = null

function showMain(): void {
  if (!settings) return
  const deps = { settings, isQuitting: () => lifecycle.isQuitting() }
  windows.ensure('main', () => createMainWindow(deps))
  windows.focus('main')
}

async function start(): Promise<void> {
  const settingsService = new SettingsService()
  settings = settingsService
  displays = new DisplayService()

  const timerService = new TimerService({ getSettings: () => settingsService.get('timer') })
  timer = timerService

  timerService.on('state', (state) => windows.broadcast(EVENT_CHANNELS.TimerState, state))

  settingsService.onChange(({ settings: next, changedPaths }) => {
    windows.broadcast(EVENT_CHANNELS.SettingsChanged, { settings: next, changedPaths })
    // Interval lengths and guard behaviour can change mid-cycle.
    if (changedPaths.some((path) => path === 'timer' || path.startsWith('timer.'))) {
      timerService.notifySettingsChanged()
    }
  })

  registerSettingsHandlers(registry, settingsService)
  registerAppHandlers(registry, { isDev, quit: () => lifecycle.quit() })
  registerTimerHandlers(registry, timerService)
  registerWindowHandlers(registry, { windows, displays, showMain })
  registry.assertComplete()

  if (settingsService.get('startTimerOnLaunch')) timerService.start()

  showMain()
}

function stop(): void {
  registry.dispose()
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
