/**
 * The setup wizard's window.
 *
 * Frameless with a custom title bar, as SPEC.md §9 specifies, and not
 * resizable: the wizard is laid out for exactly this size.
 *
 * The factory stays even though the setup module can be deleted. It is inert
 * without something to call it, and keeping it here rather than inside
 * `src/main/setup/` means that directory holds exactly the one removable file
 * the spec asks for.
 */

import { BrowserWindow, shell } from 'electron'
import { createLogger } from '@main/app/logging'
import { preloadPath, rendererTarget } from './WindowManager'

export const SETUP_WIDTH = 720
export const SETUP_HEIGHT = 560

export function createSetupWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: SETUP_WIDTH,
    height: SETUP_HEIGHT,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    frame: false,
    backgroundColor: '#09090b',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })

  const log = createLogger('setup-window')

  window.on('ready-to-show', () => {
    window.center()
    window.show()
    window.focus()
    const bounds = window.getBounds()
    log.info(
      `Wizard shown at ${bounds.x},${bounds.y} ${bounds.width}x${bounds.height} ` +
        `(visible=${window.isVisible()} minimized=${window.isMinimized()})`,
    )
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  const target = rendererTarget('setup')
  if ('url' in target) {
    void window.loadURL(target.url)
  } else {
    void window.loadFile(target.file)
  }

  return window
}
