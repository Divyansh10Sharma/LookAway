/**
 * Builds the application: every service, every IPC handler, and the wiring
 * between them.
 *
 * This is the composition root. It is the only place that knows the full
 * dependency graph, which is what lets each service take exactly what it needs
 * and nothing else. `index.ts` stays a launcher.
 *
 * Everything is constructed inside `start()`, after `app.whenReady()`, because
 * several Electron modules — `screen`, `powerMonitor`, `Tray` — throw if they
 * are touched before then.
 */

import { SettingsService } from '@main/services/SettingsService'
import { DisplayService } from '@main/services/DisplayService'
import { TimerService } from '@main/services/TimerService'
import { OverlayService } from '@main/services/OverlayService'
import { SoundService } from '@main/services/SoundService'
import { BreakService } from '@main/services/BreakService'
import { TrayService } from '@main/services/TrayService'
import { ShortcutService } from '@main/services/ShortcutService'
import { IdleService } from '@main/services/IdleService'
import { FullscreenWatcher } from '@main/services/FullscreenWatcher'
import { StatsService } from '@main/services/StatsService'
import { setAutoLaunch } from '@main/app/autoLaunch'
import { WindowManager } from '@main/windows/WindowManager'
import { createMainWindow } from '@main/windows/mainWindow'
import { showOverlayMenu } from '@main/windows/appMenu'
import { IpcRegistry } from '@main/ipc/registry'
import { registerSettingsHandlers } from '@main/ipc/handlers/settings'
import { registerAppHandlers } from '@main/ipc/handlers/app'
import { registerTimerHandlers } from '@main/ipc/handlers/timer'
import { registerWindowHandlers } from '@main/ipc/handlers/window'
import { registerShortcutHandlers } from '@main/ipc/handlers/shortcuts'
import { registerStatsHandlers } from '@main/ipc/handlers/stats'
import { app } from 'electron'
import { EVENT_CHANNELS } from '@shared/ipc/channels'
import type { SettingsPath } from '@shared/schema/paths'
import { createLogger, type Logger } from '@main/app/logging'

export interface ApplicationDeps {
  readonly isDev: boolean
  /** Begins a clean shutdown. Owned by `Lifecycle`. */
  readonly quit: () => void
  /** True once the user has actually asked to quit, so close means close. */
  readonly isQuitting: () => boolean
}

/** True when a changed settings path belongs to `section`. */
function touches(changed: readonly SettingsPath[], section: string): boolean {
  return changed.some((path) => path === section || path.startsWith(`${section}.`))
}

export class Application {
  private readonly log: Logger
  private readonly windows = new WindowManager()
  private readonly registry = new IpcRegistry()

  private settings: SettingsService | null = null
  private displays: DisplayService | null = null
  private timer: TimerService | null = null
  private overlay: OverlayService | null = null
  private breaks: BreakService | null = null
  private tray: TrayService | null = null
  private shortcuts: ShortcutService | null = null
  private idle: IdleService | null = null
  private fullscreen: FullscreenWatcher | null = null
  private stats: StatsService | null = null

  constructor(private readonly deps: ApplicationDeps) {
    this.log = createLogger('app')
  }

  /** Opens the dashboard, creating it if it is not already open. */
  showMain(): void {
    const settings = this.settings
    if (!settings) return
    this.windows.ensure('main', () =>
      createMainWindow({
        settings,
        isQuitting: this.deps.isQuitting,
        // Explains where the app went, once, the first time it hides itself.
        onHiddenToTray: () => this.tray?.showMinimizeHint(),
      }),
    )
    this.windows.focus('main')
  }

  async start(): Promise<void> {
    const settings = new SettingsService()
    const displays = new DisplayService()
    const timer = new TimerService({ getSettings: () => settings.get('timer') })
    const overlay = new OverlayService({ settings, displays, windows: this.windows })
    const sound = new SoundService({ settings, windows: this.windows })
    const breaks = new BreakService({
      settings,
      displays,
      timer,
      sound,
      windows: this.windows,
    })

    const menuDeps = {
      settings,
      timer,
      showMain: () => this.showMain(),
      quit: this.deps.quit,
    }
    const tray = new TrayService(menuDeps)
    const shortcuts = new ShortcutService({ settings, timer })
    const idle = new IdleService({ timer })
    const fullscreen = new FullscreenWatcher({ settings, timer })
    const stats = new StatsService({ settings, timer, appVersion: app.getVersion() })

    this.settings = settings
    this.displays = displays
    this.timer = timer
    this.overlay = overlay
    this.breaks = breaks
    this.tray = tray
    this.shortcuts = shortcuts
    this.idle = idle
    this.fullscreen = fullscreen
    this.stats = stats

    shortcuts.onChange((statuses) =>
      this.windows.broadcast(EVENT_CHANNELS.ShortcutsChanged, { statuses }),
    )

    timer.on('state', (state) => this.windows.broadcast(EVENT_CHANNELS.TimerState, state))

    settings.onChange(({ settings: next, changedPaths }) => {
      this.windows.broadcast(EVENT_CHANNELS.SettingsChanged, { settings: next, changedPaths })
      // Interval lengths and guard behaviour can change mid-cycle.
      if (touches(changedPaths, 'timer')) timer.notifySettingsChanged()
      if (touches(changedPaths, 'shortcuts')) shortcuts.apply()
      if (changedPaths.includes('launchAtLogin')) {
        void this.applyAutoLaunch(settings.get('launchAtLogin'))
      }
      this.applyOverlaySettings(changedPaths)
    })

    this.registerHandlers(settings, displays, timer, overlay, shortcuts, stats)

    if (settings.get('startTimerOnLaunch')) timer.start()
    overlay.sync()
    tray.start()
    shortcuts.apply()
    idle.start()
    fullscreen.start()
    stats.start()
    void this.applyAutoLaunch(settings.get('launchAtLogin'))
    this.showMain()

    await Promise.resolve()
  }

  /** Tears services down in the reverse of the order they were built. */
  stop(): void {
    this.registry.dispose()
    this.stats?.dispose()
    this.fullscreen?.dispose()
    this.idle?.dispose()
    this.shortcuts?.dispose()
    this.tray?.dispose()
    this.breaks?.dispose()
    this.overlay?.dispose()
    this.timer?.dispose()
    this.displays?.dispose()
    this.settings?.dispose()
    this.windows.dispose()
    this.log.info('Shutdown complete')
  }

  // --------------------------------------------------------------- internals

  private registerHandlers(
    settings: SettingsService,
    displays: DisplayService,
    timer: TimerService,
    overlay: OverlayService,
    shortcuts: ShortcutService,
    stats: StatsService,
  ): void {
    registerSettingsHandlers(this.registry, settings)
    registerShortcutHandlers(this.registry, shortcuts)
    registerStatsHandlers(this.registry, stats)
    registerAppHandlers(this.registry, { isDev: this.deps.isDev, quit: this.deps.quit })
    registerTimerHandlers(this.registry, timer)
    registerWindowHandlers(this.registry, {
      windows: this.windows,
      displays,
      overlay,
      showMain: () => this.showMain(),
      showOverlayMenu: () => {
        const window = this.windows.get('overlay')
        if (!window) return
        showOverlayMenu(window, {
          settings,
          timer,
          showMain: () => this.showMain(),
          quit: this.deps.quit,
        })
      },
    })

    this.registry.assertComplete()
  }

  /**
   * Registers or unregisters the login item. A platform that refuses puts the
   * setting back, so the switch never claims something that is not true.
   */
  private async applyAutoLaunch(enabled: boolean): Promise<void> {
    const applied = await setAutoLaunch(enabled)
    if (!applied && enabled) this.settings?.set('launchAtLogin', false)
  }

  /** Applies whichever overlay concerns a settings change touched. */
  private applyOverlaySettings(changed: readonly SettingsPath[]): void {
    const overlay = this.overlay
    if (!overlay) return
    if (changed.includes('overlay.visible')) overlay.sync()
    if (changed.includes('overlay.size')) overlay.applySize()
    if (changed.includes('overlay.clickThrough')) overlay.applyClickThrough()
    if (changed.includes('overlay.showOnAllWorkspaces')) overlay.applyWorkspaceVisibility()
  }
}
