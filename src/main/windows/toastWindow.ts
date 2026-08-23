/**
 * The reminder toast: a small frameless window in the top-right of whichever
 * display the user is looking at.
 *
 * Its own window rather than a native notification, because SPEC.md §6 asks
 * for a specific shape, a specific animation, and a progress line — none of
 * which the OS notification centre offers. `NotificationService` falls back to
 * a native notification if this window cannot be created.
 */

import { BrowserWindow } from 'electron'
import type { DisplayInfo } from '@shared/types/window'
import { preloadPath, rendererTarget } from './WindowManager'

export const TOAST_WIDTH = 340
export const TOAST_HEIGHT = 88
/** Inset from the corner of the work area. */
export const TOAST_INSET = 16

/**
 * Top-right of the given display's work area.
 *
 * The *work* area, so on macOS the toast sits below the menu bar rather than
 * under it, and on Windows it clears a top-docked taskbar.
 */
export function toastPosition(display: DisplayInfo): { x: number; y: number } {
  const { workArea } = display
  return {
    x: workArea.x + workArea.width - TOAST_WIDTH - TOAST_INSET,
    y: workArea.y + TOAST_INSET,
  }
}

export function createToastWindow(
  display: DisplayInfo,
  /** Overrides the top-right placement — used by the overlay coach-mark. */
  position?: { x: number; y: number },
): BrowserWindow {
  const { x, y } = position ?? toastPosition(display)

  const window = new BrowserWindow({
    x,
    y,
    width: TOAST_WIDTH,
    height: TOAST_HEIGHT,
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
    // A reminder must not steal focus from what the user is typing into.
    focusable: false,
    alwaysOnTop: true,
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
  window.on('ready-to-show', () => window.showInactive())

  const target = rendererTarget('toast')
  if ('url' in target) {
    void window.loadURL(target.url)
  } else {
    void window.loadFile(target.file)
  }

  return window
}
