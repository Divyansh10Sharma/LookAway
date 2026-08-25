/**
 * Owns the floating timer widget: where it is, how big it is, whether it can
 * be clicked through, and what happens when the monitors change.
 *
 * Responsibility: everything about the overlay *window*. The widget's
 * appearance and its pointer handling live in the renderer; the rules about
 * where it may sit live in `@shared/utils/geometry`, which is pure. This class
 * is the part that needs Electron.
 *
 * Lifecycle: created during bootstrap once settings and displays exist, and
 * disposed on quit. The window itself comes and goes with `overlay.visible`.
 */

import type { BrowserWindow } from 'electron'
import { OVERLAY_SIZES, OVERLAY_SNAP_ANIMATION_MS } from '@shared/constants'
import type { OverlaySize } from '@shared/schema/settings'
import type { Bounds, DisplayInfo, DisplayLayout } from '@shared/types/window'
import {
  cornerPosition,
  displayById,
  nearestCorner,
  nextCorner,
  resolveOverlayPosition,
  type Corner,
  type Point,
  type ResolvedPosition,
  type Size,
} from '@shared/utils/geometry'
import { createLogger, type Logger } from '@main/app/logging'
import type { SettingsService } from '@main/services/SettingsService'
import type { DisplayService } from '@main/services/DisplayService'
import type { WindowManager } from '@main/windows/WindowManager'
import { createOverlayWindow } from '@main/windows/overlayWindow'

/** How long the one-time "drag me anywhere" hint stays up. */
export const COACH_MARK_MS = 8000

export interface OverlayServiceDeps {
  readonly settings: SettingsService
  readonly displays: DisplayService
  readonly windows: WindowManager
  /** Shows and hides the one-time coach-mark. Absent in tests. */
  readonly coachMark?: {
    show(bounds: Bounds, durationMs: number): void
    dismiss(): void
  }
  readonly logger?: Logger
  /** Injected so the snap animation can be driven deterministically in tests. */
  readonly requestFrame?: (callback: () => void) => void
  readonly now?: () => number
}

const FRAME_MS = 16

export class OverlayService {
  private readonly log: Logger
  private readonly now: () => number
  private readonly requestFrame: (callback: () => void) => void

  private snapAnimation: { from: Point; to: Point; startedAt: number } | null = null
  private snapTimer: ReturnType<typeof setInterval> | null = null
  private disposed = false

  constructor(private readonly deps: OverlayServiceDeps) {
    this.log = deps.logger ?? createLogger('overlay')
    this.now = deps.now ?? Date.now
    this.requestFrame = deps.requestFrame ?? ((callback) => setTimeout(callback, FRAME_MS))

    this.deps.displays.onLayoutChange((layout) => this.onLayoutChanged(layout))
  }

  // ------------------------------------------------------------- visibility

  /** Brings the overlay into line with `overlay.visible`. */
  sync(): void {
    if (this.deps.settings.get('overlay.visible')) this.show()
    else this.hide()
  }

  show(): void {
    if (this.deps.windows.has('overlay')) return

    const size = this.currentSize()
    const position = this.restorePosition(size)

    this.deps.windows.ensure('overlay', () =>
      createOverlayWindow({
        size: this.deps.settings.get('overlay.size'),
        x: position.x,
        y: position.y,
        showOnAllWorkspaces: this.deps.settings.get('overlay.showOnAllWorkspaces'),
      }),
    )

    this.applyClickThrough()
    this.applyContentProtection()
    this.maybeShowCoachMark({ ...position, ...size })
    this.log.info(`Overlay shown at ${position.x},${position.y}`)
  }

  hide(): void {
    this.cancelSnapAnimation()
    this.deps.windows.close('overlay')
  }

  // -------------------------------------------------------------- placement

  /**
   * Moves the widget to a position requested by the renderer's drag handler.
   *
   * While the pointer is down the widget tracks it exactly — snapping mid-drag
   * would make the pointer and the widget disagree about where they are. On
   * release the position is snapped, animated into place, and remembered.
   */
  setPosition(requested: Point, commit: boolean): ResolvedPosition | null {
    const window = this.window()
    if (!window) return null

    // The hint has served its purpose the moment the user drags.
    this.dismissCoachMark()
    this.cancelSnapAnimation()

    const size = this.currentSize()
    const layout = this.deps.displays.getLayout()

    const live = resolveOverlayPosition(requested, size, layout.displays, { snap: false })
    if (!live) return null

    if (!commit) {
      window.setBounds({ x: live.x, y: live.y, ...size })
      return live
    }

    const settled = resolveOverlayPosition(requested, size, layout.displays, { snap: true })
    if (!settled) return live

    if (settled.snappedX || settled.snappedY) {
      this.animateTo(window, { x: live.x, y: live.y }, { x: settled.x, y: settled.y })
    } else {
      window.setBounds({ x: settled.x, y: settled.y, ...size })
    }

    this.savePosition(settled, layout)
    return settled
  }

  /** Double-clicking the widget walks it round the corners of its display. */
  cycleCorner(): ResolvedPosition | null {
    const window = this.window()
    if (!window) return null

    const size = this.currentSize()
    const layout = this.deps.displays.getLayout()
    const bounds = window.getBounds()

    const display = displayById(layout.displays, this.displayIdFor(bounds, layout.displays))
    if (!display) return null

    const current: Corner = nearestCorner(bounds, size, display.workArea)
    const target = nextCorner(current)
    const destination = cornerPosition(target, size, display.workArea)

    this.animateTo(window, bounds, destination)

    const settled = resolveOverlayPosition(destination, size, layout.displays)
    if (settled) this.savePosition(settled, layout)
    return settled
  }

  /** Re-lays the widget out after the size mode changes. */
  applySize(): void {
    const window = this.window()
    if (!window) return

    const size = this.currentSize()
    const bounds = window.getBounds()
    const layout = this.deps.displays.getLayout()

    // Keep the widget's right edge where it was, so a widget parked against the
    // right of the screen does not grow off it when it expands.
    const anchoredX = bounds.x + bounds.width - size.width
    const settled = resolveOverlayPosition({ x: anchoredX, y: bounds.y }, size, layout.displays)
    if (!settled) return

    window.setBounds({ x: settled.x, y: settled.y, ...size })
    this.savePosition(settled, layout)
  }

  /**
   * Applies `overlay.clickThrough`.
   *
   * With forwarding on, the renderer still receives mouse-move events even
   * though clicks pass through — which is what lets it notice the pointer
   * resting on the widget, or an Alt-modified move, and ask for hit-testing back.
   */
  applyClickThrough(): void {
    const window = this.window()
    if (!window) return
    const ignore = this.deps.settings.get('overlay.clickThrough')
    window.setIgnoreMouseEvents(ignore, { forward: true })
  }

  /** Temporarily overrides click-through, at the renderer's request. */
  setIgnoreMouseEvents(ignore: boolean): void {
    const window = this.window()
    if (!window) return
    window.setIgnoreMouseEvents(ignore, { forward: true })
  }

  /**
   * Hides the widget from screen recordings and shared screens.
   *
   * Supported on Windows and macOS; on Linux the call is accepted and does
   * nothing, which is why the setting says "where the platform supports it"
   * rather than promising.
   */
  applyContentProtection(): void {
    const window = this.window()
    if (!window) return
    window.setContentProtection(this.deps.settings.get('overlay.excludeFromCapture'))
  }

  applyWorkspaceVisibility(): void {
    const window = this.window()
    if (!window) return
    window.setVisibleOnAllWorkspaces(this.deps.settings.get('overlay.showOnAllWorkspaces'), {
      visibleOnFullScreen: true,
    })
  }

  dispose(): void {
    this.disposed = true
    this.cancelSnapAnimation()
    this.deps.coachMark?.dismiss()
  }

  /**
   * Shows the "drag me anywhere" hint, once ever.
   *
   * The flag flips as the hint is shown rather than when it is dismissed: a
   * user who never notices it still should not be shown it again next launch
   * (SPEC.md §8).
   */
  private maybeShowCoachMark(bounds: Bounds): void {
    if (!this.deps.coachMark) return
    if (this.deps.settings.get('hints.overlayCoachMarkShown')) return

    this.deps.settings.set('hints.overlayCoachMarkShown', true)
    this.deps.coachMark.show(bounds, COACH_MARK_MS)
  }

  private dismissCoachMark(): void {
    this.deps.coachMark?.dismiss()
  }

  // --------------------------------------------------------------- internals

  private window(): BrowserWindow | null {
    return this.deps.windows.get('overlay')
  }

  private currentSize(): Size {
    const mode: OverlaySize = this.deps.settings.get('overlay.size')
    return OVERLAY_SIZES[mode]
  }

  /**
   * The saved position for this exact monitor arrangement, or a sensible
   * default. Positions are keyed by layout hash so plugging a laptop into a
   * dock restores where the widget sat on that setup, not where it sat alone.
   */
  private restorePosition(size: Size): Point {
    const layout = this.deps.displays.getLayout()
    const saved = this.deps.settings.get('overlay.positions')[layout.layoutHash]

    if (saved) {
      const resolved = resolveOverlayPosition({ x: saved.x, y: saved.y }, size, layout.displays)
      if (resolved) return { x: resolved.x, y: resolved.y }
    }

    const primary = layout.displays.find((display) => display.isPrimary) ?? layout.displays[0]
    if (!primary) return { x: 0, y: 0 }
    return cornerPosition('bottom-right', size, primary.workArea)
  }

  private savePosition(position: ResolvedPosition, layout: DisplayLayout): void {
    const positions = { ...this.deps.settings.get('overlay.positions') }
    positions[layout.layoutHash] = {
      x: position.x,
      y: position.y,
      displayId: position.displayId,
    }
    this.deps.settings.set('overlay.positions', positions)
  }

  private displayIdFor(bounds: Point & Size, displays: readonly DisplayInfo[]): number {
    const resolved = resolveOverlayPosition(bounds, bounds, displays, { snap: false })
    return resolved?.displayId ?? displays[0]?.id ?? 0
  }

  /**
   * A monitor was added, removed or resized.
   *
   * The remembered position may now point into empty space, so it is resolved
   * against the displays that actually exist and saved under the new layout's
   * key — leaving the old layout's entry intact for when that setup returns.
   */
  private onLayoutChanged(layout: DisplayLayout): void {
    const window = this.window()
    if (!window) return

    const size = this.currentSize()
    const saved = this.deps.settings.get('overlay.positions')[layout.layoutHash]
    const requested = saved ?? window.getBounds()

    const settled = resolveOverlayPosition(requested, size, layout.displays)
    if (!settled) {
      this.log.warn('Display layout changed with no usable display; leaving the overlay alone.')
      return
    }

    window.setBounds({ x: settled.x, y: settled.y, ...size })
    this.savePosition(settled, layout)
    this.log.info(`Overlay repositioned to ${settled.x},${settled.y} after a display change`)
  }

  /** Eases the window from one position to another — the magnet effect. */
  private animateTo(window: BrowserWindow, from: Point, to: Point): void {
    if (from.x === to.x && from.y === to.y) return

    this.cancelSnapAnimation()
    const size = this.currentSize()
    this.snapAnimation = { from: { x: from.x, y: from.y }, to, startedAt: this.now() }

    const step = (): void => {
      const animation = this.snapAnimation
      if (!animation || this.disposed || window.isDestroyed()) {
        this.cancelSnapAnimation()
        return
      }

      const elapsed = this.now() - animation.startedAt
      const t = Math.min(1, elapsed / OVERLAY_SNAP_ANIMATION_MS)
      const eased = 1 - Math.pow(1 - t, 3) // ease-out cubic

      window.setBounds({
        x: Math.round(animation.from.x + (animation.to.x - animation.from.x) * eased),
        y: Math.round(animation.from.y + (animation.to.y - animation.from.y) * eased),
        ...size,
      })

      if (t >= 1) {
        this.cancelSnapAnimation()
        return
      }
      this.requestFrame(step)
    }

    this.requestFrame(step)
  }

  private cancelSnapAnimation(): void {
    this.snapAnimation = null
    if (this.snapTimer !== null) {
      clearInterval(this.snapTimer)
      this.snapTimer = null
    }
  }
}
