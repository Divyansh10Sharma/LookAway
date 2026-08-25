/**
 * The tray icon: always present, always current.
 *
 * Responsibility: keep an icon in the system tray whose tooltip says how long
 * is left and whose menu mirrors the overlay's, and explain where the app went
 * the first time it is minimised to the tray on Windows.
 *
 * Lifecycle: created during bootstrap after `app.whenReady()` — `Tray` cannot
 * be constructed before then — and destroyed on quit.
 *
 * The tooltip updates about once a second, which is cheap. The menu is rebuilt
 * only when something in it would actually read differently, because rebuilding
 * a native menu every second is not.
 */

import { app, Menu, Tray, nativeImage } from 'electron'
import { join } from 'node:path'
import { APP_NAME } from '@shared/constants'
import { formatCountdown } from '@shared/utils/format'
import type { TimerSnapshot } from '@shared/types/timer'
import { buildAppMenuTemplate, type AppMenuDeps } from '@main/windows/appMenu'
import type { SettingsService } from '@main/services/SettingsService'
import type { TimerService } from '@main/services/TimerService'
import { createLogger, type Logger } from '@main/app/logging'

export interface TrayServiceDeps extends AppMenuDeps {
  readonly settings: SettingsService
  readonly timer: TimerService
  readonly logger?: Logger
  /** Where the tray icons live. Defaults to the packaged resources directory. */
  readonly iconDirectory?: string
}

/**
 * Where the tray icons live: alongside the packaged app, or at the project
 * root when running from source.
 *
 * Keyed on `app.isPackaged`, matching `ModelLoader`. An earlier version tested
 * `ELECTRON_RENDERER_URL` instead, which is only set by the dev *server* — so
 * `electron-vite preview`, which runs the production bundles from the project
 * directory, took the packaged branch and looked for the icons inside
 * Electron's own resources folder. The app started without a tray.
 */
function defaultIconDirectory(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'tray')
    : join(process.cwd(), 'resources', 'tray')
}

/** The tooltip line: what the user sees on hover, in a few words. */
export function trayTooltip(state: TimerSnapshot): string {
  switch (state.phase) {
    case 'IDLE':
      return `${APP_NAME} — timer stopped`
    case 'WORK':
    case 'PRE_BREAK':
      return `${APP_NAME} — next break in ${formatCountdown(state.remainingMs)}`
    case 'BREAK':
      return `${APP_NAME} — break: ${formatCountdown(state.remainingMs)} left`
    case 'PAUSED':
      return `${APP_NAME} — paused`
    case 'AUTO_PAUSED':
      return `${APP_NAME} — paused (${state.autoPauseReason ?? 'automatically'})`
  }
}

export class TrayService {
  private readonly log: Logger
  private tray: Tray | null = null
  private lastTooltip = ''
  /** The phase the menu was last built for; a change means it must be rebuilt. */
  private menuPhase: string | null = null
  private unsubscribes: Array<() => void> = []

  constructor(private readonly deps: TrayServiceDeps) {
    this.log = deps.logger ?? createLogger('tray')
  }

  start(): void {
    if (this.tray) return

    const directory = this.deps.iconDirectory ?? defaultIconDirectory()
    // macOS wants a template image so the icon follows the menu bar's theme.
    const iconName = process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png'
    const image = nativeImage.createFromPath(join(directory, iconName))

    if (image.isEmpty()) {
      this.log.error(
        `Tray icon missing at ${join(directory, iconName)}; continuing without a tray.`,
      )
      return
    }

    if (process.platform === 'darwin') image.setTemplateImage(true)

    this.tray = new Tray(image)
    this.tray.setToolTip(APP_NAME)

    // Windows and Linux show the menu on right-click; a left-click should do
    // the obvious thing instead and open the dashboard.
    this.tray.on('click', () => this.deps.showMain())
    this.tray.on('double-click', () => this.deps.showMain())

    this.rebuildMenu()
    this.update(this.deps.timer.getSnapshot())

    this.unsubscribes.push(this.deps.timer.on('state', (state) => this.update(state)))
    this.unsubscribes.push(this.deps.timer.on('phaseChange', () => this.rebuildMenu()))
    this.unsubscribes.push(
      this.deps.settings.onChange(({ changedPaths }) => {
        // Only settings the menu actually shows are worth a rebuild.
        const relevant = changedPaths.some(
          (path) => path.startsWith('overlay.') || path === 'glasses.enabled',
        )
        if (relevant) this.rebuildMenu()
      }),
    )

    this.log.info('Tray icon created')
  }

  /**
   * Explains where the window went, the first time closing it hides the app
   * rather than quitting. Windows only: it is the only platform where an app
   * vanishing into the tray is genuinely surprising.
   */
  showMinimizeHint(): void {
    if (process.platform !== 'win32') return
    if (!this.tray) return
    if (this.deps.settings.get('hints.trayBalloonShown')) return

    this.deps.settings.set('hints.trayBalloonShown', true)
    this.tray.displayBalloon({
      title: `${APP_NAME} is still running`,
      content: 'Your timer keeps going. Click the tray icon to bring the dashboard back.',
    })
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribes) unsubscribe()
    this.unsubscribes = []
    this.tray?.destroy()
    this.tray = null
  }

  // --------------------------------------------------------------- internals

  private update(state: TimerSnapshot): void {
    if (!this.tray) return

    const tooltip = trayTooltip(state)
    if (tooltip === this.lastTooltip) return
    this.lastTooltip = tooltip
    this.tray.setToolTip(tooltip)
  }

  private rebuildMenu(): void {
    if (!this.tray) return
    this.menuPhase = this.deps.timer.getSnapshot().phase
    this.tray.setContextMenu(Menu.buildFromTemplate(buildAppMenuTemplate(this.deps)))
  }

  /** Exposed for tests: which phase the current menu was built for. */
  getMenuPhase(): string | null {
    return this.menuPhase
  }
}
