/**
 * The registry of every window the app owns.
 *
 * Responsibility: create windows on demand, hand them back by id, broadcast
 * events to all of them, and dispose them cleanly. It knows nothing about what
 * any particular window is for — the `windows/*.ts` factories own that.
 *
 * Lifecycle: one instance, created during bootstrap, destroyed on quit. Windows
 * deregister themselves when closed, so `get()` never returns a destroyed one.
 *
 * Break windows are the exception to the one-window-per-id rule: there is one
 * per display, so they are tracked as a separate group.
 */

import type { BrowserWindow } from 'electron'
import { join } from 'node:path'
import type { WindowId } from '@shared/types/window'
import type { EventChannel } from '@shared/ipc/channels'
import type { IpcPayload } from '@shared/ipc/contract'
import { createLogger, type Logger } from '@main/app/logging'

/** Where built renderer assets live, relative to `out/main`. */
const RENDERER_DIR = join(import.meta.dirname, '../renderer')
const PRELOAD_PATH = join(import.meta.dirname, '../preload/index.cjs')

/** The dev server URL, present only under `electron-vite dev`. */
function devServerUrl(): string | undefined {
  return process.env['ELECTRON_RENDERER_URL']
}

/**
 * Resolves a renderer entry to a loadable target. Each surface is a separate
 * HTML entry in the Vite build (see `electron.vite.config.ts`).
 */
export function rendererTarget(entry: string): { url: string } | { file: string } {
  const base = devServerUrl()
  if (base) {
    return { url: entry === 'index' ? `${base}/index.html` : `${base}/${entry}.html` }
  }
  return { file: join(RENDERER_DIR, `${entry}.html`) }
}

/** Preload path shared by every window. */
export const preloadPath = PRELOAD_PATH

export type WindowFactory = () => BrowserWindow

export class WindowManager {
  private readonly windows = new Map<WindowId, BrowserWindow>()
  private readonly breakWindows = new Set<BrowserWindow>()
  private readonly log: Logger

  constructor(logger?: Logger) {
    this.log = logger ?? createLogger('windows')
  }

  /** The window registered under `id`, or null if it does not exist. */
  get(id: WindowId): BrowserWindow | null {
    const window = this.windows.get(id)
    if (!window || window.isDestroyed()) {
      this.windows.delete(id)
      return null
    }
    return window
  }

  has(id: WindowId): boolean {
    return this.get(id) !== null
  }

  /** The existing window for `id`, or a new one from `factory`. */
  ensure(id: WindowId, factory: WindowFactory): BrowserWindow {
    const existing = this.get(id)
    if (existing) return existing

    const window = factory()
    this.windows.set(id, window)
    this.forwardConsole(id, window)
    window.once('closed', () => {
      this.windows.delete(id)
      this.log.debug(`Window closed: ${id}`)
    })
    this.log.debug(`Window created: ${id}`)
    return window
  }

  /** Brings a window to the front, restoring it first if minimised. */
  focus(id: WindowId): void {
    const window = this.get(id)
    if (!window) return
    if (window.isMinimized()) window.restore()
    if (!window.isVisible()) window.show()
    window.focus()
  }

  close(id: WindowId): void {
    const window = this.get(id)
    if (!window) return
    window.close()
    this.windows.delete(id)
  }

  /** Registers a break window. They are created and torn down as a set. */
  addBreakWindow(window: BrowserWindow): void {
    this.breakWindows.add(window)
    this.forwardConsole('break', window)
    window.once('closed', () => this.breakWindows.delete(window))
  }

  /**
   * Mirrors a renderer's console into the main log.
   *
   * Warnings and errors always come through, because a renderer that fails
   * silently is the hardest kind of bug to find — the hidden camera window has
   * no UI at all, so without this a failed capture leaves no trace anywhere.
   * Everything quieter is development-only noise.
   */
  private forwardConsole(id: string, window: BrowserWindow): void {
    const verbose = process.env['ELECTRON_RENDERER_URL'] !== undefined

    window.webContents.on('console-message', (event) => {
      const text = `[${id}] ${event.message}`

      // MediaPipe's WASM runtime writes its own severity into the message and
      // sends the lot to stderr, so an "INFO:" line arrives labelled as an
      // error. Logging it as one puts false alarms in the log people read when
      // something has actually gone wrong.
      if (event.level === 'error' && /^INFO:/.test(event.message)) {
        this.log.info(text)
        return
      }

      if (event.level === 'error') this.log.error(text)
      else if (event.level === 'warning') this.log.warn(text)
      else if (verbose) this.log.debug(text)
    })

    window.webContents.on('preload-error', (_event, path, error) => {
      this.log.error(`[${id}] preload failed at ${path}`, error)
    })

    window.webContents.on('did-fail-load', (_event, code, description) => {
      this.log.error(`[${id}] failed to load: ${description} (${code})`)
    })
  }

  getBreakWindows(): BrowserWindow[] {
    return [...this.breakWindows].filter((window) => !window.isDestroyed())
  }

  closeBreakWindows(): void {
    for (const window of this.getBreakWindows()) window.close()
    this.breakWindows.clear()
  }

  /** Every live window the app owns, including break windows. */
  all(): BrowserWindow[] {
    const registered = [...this.windows.values()].filter((window) => !window.isDestroyed())
    return [...registered, ...this.getBreakWindows()]
  }

  /** Sends a typed event to every live window. */
  broadcast<C extends EventChannel>(channel: C, payload: IpcPayload<C>): void {
    for (const window of this.all()) {
      if (window.webContents.isDestroyed()) continue
      window.webContents.send(channel, payload)
    }
  }

  /** Sends a typed event to one window, if it exists. */
  send<C extends EventChannel>(id: WindowId, channel: C, payload: IpcPayload<C>): void {
    const window = this.get(id)
    if (!window || window.webContents.isDestroyed()) return
    window.webContents.send(channel, payload)
  }

  /** Which registered window a `webContents` belongs to, for `window:closeSelf`. */
  idOf(window: BrowserWindow): WindowId | null {
    for (const [id, candidate] of this.windows) {
      if (candidate === window) return id
    }
    return null
  }

  dispose(): void {
    this.closeBreakWindows()
    for (const window of this.windows.values()) {
      if (!window.isDestroyed()) window.destroy()
    }
    this.windows.clear()
  }
}
