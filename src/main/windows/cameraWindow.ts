/**
 * The hidden window that owns the camera.
 *
 * `getUserMedia` lives in a renderer, so there has to be one — but it is never
 * shown, never in the taskbar, and holds nothing on screen. It exists purely
 * as somewhere for a camera frame to be captured and immediately thrown away.
 *
 * Kept alive between checks rather than created per check: constructing a
 * window and loading MediaPipe's WASM takes far longer than the capture
 * itself, and doing it every five minutes would mean the camera stayed open
 * longer, not less.
 */

import { BrowserWindow } from 'electron'
import { preloadPath, rendererTarget } from './WindowManager'

export function createCameraWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 320,
    height: 240,
    show: false,
    frame: false,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      // The camera window loads WASM and runs a worker; the sandbox is left on,
      // which both still work under.
      sandbox: true,
      // A hidden window is throttled by default, which would stretch a 600ms
      // capture into several seconds.
      backgroundThrottling: false,
    },
  })

  const target = rendererTarget('camera')
  if ('url' in target) {
    void window.loadURL(target.url)
  } else {
    void window.loadFile(target.file)
  }

  return window
}
