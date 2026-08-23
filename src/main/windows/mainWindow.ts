/**
 * The dashboard window: settings, stats and about.
 *
 * Ordinary, resizable, and the only window the user thinks of as "the app".
 * Closing it does not quit when `minimizeToTrayOnClose` is set — the timer keeps
 * running and the overlay stays up.
 */

import { BrowserWindow, shell } from 'electron'
import type { SettingsService } from '@main/services/SettingsService'
import { preloadPath, rendererTarget } from './WindowManager'

const MIN_WIDTH = 860
const MIN_HEIGHT = 600

export interface MainWindowDeps {
  readonly settings: SettingsService
  /** True once the user has chosen to quit, so close means close. */
  readonly isQuitting: () => boolean
  /** Called when closing hid the window instead of quitting. */
  readonly onHiddenToTray?: () => void
}

export function createMainWindow(deps: MainWindowDeps): BrowserWindow {
  const window = new BrowserWindow({
    width: 1000,
    height: 700,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    autoHideMenuBar: true,
    // Matches the dark surface the renderer paints, so there is no white flash.
    backgroundColor: '#09090b',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })

  window.on('ready-to-show', () => window.show())

  // External links open in the user's browser, never in an app window.
  window.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  window.on('close', (event) => {
    if (deps.isQuitting()) return
    if (!deps.settings.get('minimizeToTrayOnClose')) return
    event.preventDefault()
    window.hide()
    deps.onHiddenToTray?.()
  })

  const target = rendererTarget('index')
  if ('url' in target) {
    void window.loadURL(target.url)
  } else {
    void window.loadFile(target.file)
  }

  return window
}
