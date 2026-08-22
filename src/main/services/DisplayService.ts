/**
 * Watches the display layout.
 *
 * Responsibility: report the current displays in a process-agnostic shape, give
 * that layout a stable hash so overlay positions can be remembered per monitor
 * arrangement, and notify listeners when monitors are added, removed or resized.
 *
 * Lifecycle: created during bootstrap, listens to `screen` for the life of the
 * process, `dispose()` detaches the listeners.
 */

import { screen, type Display } from 'electron'
import type { Bounds, DisplayInfo, DisplayLayout } from '@shared/types/window'
import { createLogger, type Logger } from '@main/app/logging'

export type DisplayLayoutListener = (layout: DisplayLayout) => void

function toBounds(rect: Electron.Rectangle): Bounds {
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
}

function toDisplayInfo(display: Display, primaryId: number): DisplayInfo {
  return {
    id: display.id,
    bounds: toBounds(display.bounds),
    workArea: toBounds(display.workArea),
    scaleFactor: display.scaleFactor,
    isPrimary: display.id === primaryId,
  }
}

/**
 * A stable key for "this exact monitor arrangement".
 *
 * Display ids alone are not enough: the same two monitors rearranged should be
 * a different layout, and ids are not stable across reboots on every platform.
 * Sorting by geometry and hashing position plus size gives a key that survives
 * a restart and changes when the arrangement genuinely does.
 */
export function hashDisplayLayout(displays: readonly DisplayInfo[]): string {
  const parts = displays
    .map((d) => `${d.bounds.x},${d.bounds.y},${d.bounds.width},${d.bounds.height}@${d.scaleFactor}`)
    .sort()
  return parts.join('|')
}

export class DisplayService {
  private readonly listeners = new Set<DisplayLayoutListener>()
  private readonly log: Logger
  private readonly onChanged = (): void => this.notify()

  constructor(logger?: Logger) {
    this.log = logger ?? createLogger('display')
    screen.on('display-added', this.onChanged)
    screen.on('display-removed', this.onChanged)
    screen.on('display-metrics-changed', this.onChanged)
  }

  getLayout(): DisplayLayout {
    const primaryId = screen.getPrimaryDisplay().id
    const displays = screen.getAllDisplays().map((display) => toDisplayInfo(display, primaryId))
    return { displays, layoutHash: hashDisplayLayout(displays) }
  }

  /** The display containing `point`, or the primary display if none does. */
  displayAt(point: { x: number; y: number }): DisplayInfo {
    const primaryId = screen.getPrimaryDisplay().id
    return toDisplayInfo(screen.getDisplayNearestPoint(point), primaryId)
  }

  /** The display the cursor is currently on — where new toasts should appear. */
  activeDisplay(): DisplayInfo {
    return this.displayAt(screen.getCursorScreenPoint())
  }

  onLayoutChange(listener: DisplayLayoutListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  dispose(): void {
    screen.off('display-added', this.onChanged)
    screen.off('display-removed', this.onChanged)
    screen.off('display-metrics-changed', this.onChanged)
    this.listeners.clear()
  }

  private notify(): void {
    const layout = this.getLayout()
    this.log.info(`Display layout changed: ${layout.displays.length} display(s)`)
    for (const listener of this.listeners) {
      try {
        listener(layout)
      } catch (error) {
        this.log.error('A display listener threw.', error)
      }
    }
  }
}
