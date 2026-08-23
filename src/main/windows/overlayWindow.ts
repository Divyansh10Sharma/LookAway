/**
 * The floating timer widget's window.
 *
 * Frameless, transparent, and pinned above everything including full-screen
 * apps. It is deliberately not `movable`: the widget is dragged by a pointer
 * handler in the renderer that calls back through IPC, because
 * `-webkit-app-region: drag` breaks hover targets and is imprecise across
 * monitors with different scale factors (SPEC.md §5).
 */

import { BrowserWindow } from 'electron'
import { OVERLAY_SIZES } from '@shared/constants'
import type { OverlaySize } from '@shared/schema/settings'
import { preloadPath, rendererTarget } from './WindowManager'

export interface OverlayWindowOptions {
  readonly size: OverlaySize
  readonly x: number
  readonly y: number
  readonly showOnAllWorkspaces: boolean
}

export function createOverlayWindow(options: OverlayWindowOptions): BrowserWindow {
  const { width, height } = OVERLAY_SIZES[options.size]

  const window = new BrowserWindow({
    width,
    height,
    x: options.x,
    y: options.y,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    // The renderer drives movement through `window:setOverlayBounds`.
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    // Clicking the widget must not pull focus away from what the user is doing.
    focusable: false,
    alwaysOnTop: true,
    acceptFirstMouse: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  })

  // 'screen-saver' is the highest level that still sits below system UI, and is
  // what keeps the widget visible over full-screen windows.
  window.setAlwaysOnTop(true, 'screen-saver')
  window.setVisibleOnAllWorkspaces(options.showOnAllWorkspaces, { visibleOnFullScreen: true })

  window.on('ready-to-show', () => window.showInactive())

  const target = rendererTarget('overlay')
  if ('url' in target) {
    void window.loadURL(target.url)
  } else {
    void window.loadFile(target.file)
  }

  return window
}
