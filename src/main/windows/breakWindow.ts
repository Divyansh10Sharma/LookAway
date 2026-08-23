/**
 * A break screen, one per display.
 *
 * Covers the display's work area rather than its full bounds: leaving the
 * taskbar or dock visible is deliberate. The break screen should feel like a
 * curtain drawn over the work, not a kiosk the user has been locked into.
 */

import { BrowserWindow } from 'electron'
import type { DisplayInfo } from '@shared/types/window'
import { preloadPath, rendererTarget } from './WindowManager'

export interface BreakWindowOptions {
  readonly display: DisplayInfo
  /** The display the user is most likely looking at, which takes focus. */
  readonly isPrimary: boolean
  readonly strictMode: boolean
}

export function createBreakWindow(options: BreakWindowOptions): BrowserWindow {
  const { workArea } = options.display

  const window = new BrowserWindow({
    x: workArea.x,
    y: workArea.y,
    width: workArea.width,
    height: workArea.height,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // Unlike the overlay, this window wants the keyboard: Esc skips and Space
    // postpones.
    focusable: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  })

  window.setAlwaysOnTop(true, 'screen-saver')
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  window.on('ready-to-show', () => {
    if (options.isPrimary) window.show()
    else window.showInactive()
  })

  /**
   * Strict mode pulls focus back if the user clicks away. It is the only thing
   * approaching "blocking input" that is honest on a desktop OS — and the
   * triple-Esc exit, which the break screen states plainly, always works.
   */
  if (options.strictMode && options.isPrimary) {
    window.on('blur', () => {
      if (window.isDestroyed()) return
      window.focus()
    })
  }

  const target = rendererTarget('break')
  if ('url' in target) {
    void window.loadURL(target.url)
  } else {
    void window.loadFile(target.file)
  }

  return window
}
