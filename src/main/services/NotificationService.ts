/**
 * Raising the glasses reminder.
 *
 * Responsibility: put the toast on the display the user is actually looking
 * at, keep exactly one on screen at a time, and fall back to a native
 * notification if the custom window cannot be created.
 *
 * Lifecycle: created during bootstrap; the window itself exists only while a
 * reminder is showing.
 */

import { Notification } from 'electron'
import { APP_NAME } from '@shared/constants'
import { EVENT_CHANNELS } from '@shared/ipc/channels'
import type { ToastPayload } from '@shared/types/camera'
import type { Bounds } from '@shared/types/window'
import type { DisplayService } from '@main/services/DisplayService'
import type { WindowManager } from '@main/windows/WindowManager'
import { createToastWindow, TOAST_HEIGHT, TOAST_WIDTH } from '@main/windows/toastWindow'
import { createLogger, type Logger } from '@main/app/logging'

const TITLE = 'Put your glasses on'
const BODY = 'Detected without glasses just now'
const TITLE_PRESENT = 'Glasses detected'
const BODY_PRESENT = 'You asked to be told when you are wearing them'

export interface NotificationServiceDeps {
  readonly displays: DisplayService
  readonly windows: WindowManager
  readonly logger?: Logger
}

export class NotificationService {
  private readonly log: Logger

  constructor(private readonly deps: NotificationServiceDeps) {
    this.log = deps.logger ?? createLogger('notify')
  }

  /**
   * Shows the reminder.
   *
   * `notifyWhen` decides the wording, because being told "put your glasses on"
   * when you already have them on would be nonsense.
   */
  show(options: {
    notifyWhen: 'absent' | 'present'
    durationMs: number
    snoozeMinutes: number
  }): void {
    const payload: ToastPayload = {
      variant: 'reminder',
      title: options.notifyWhen === 'absent' ? TITLE : TITLE_PRESENT,
      body: options.notifyWhen === 'absent' ? BODY : BODY_PRESENT,
      durationMs: options.durationMs,
      snoozeMinutes: options.snoozeMinutes,
    }

    // Only ever one on screen: a second reminder replaces the first rather
    // than stacking up beside it.
    this.dismiss()

    const display = this.deps.displays.activeDisplay()

    try {
      const window = this.deps.windows.ensure('toast', () => createToastWindow(display))
      const send = (): void => {
        if (!window.isDestroyed()) window.webContents.send(EVENT_CHANNELS.ToastShow, payload)
      }

      if (window.webContents.isLoading()) window.webContents.once('did-finish-load', send)
      else send()
    } catch (error) {
      this.log.warn(
        'Could not create the toast window; falling back to a native notification.',
        error,
      )
      this.showNative(payload)
    }
  }

  dismiss(): void {
    this.deps.windows.close('toast')
  }

  /**
   * The one-time "drag me anywhere" hint, shown beside the overlay the first
   * time it appears (SPEC.md §8).
   *
   * It reuses the toast window because it wants exactly the same behaviour —
   * slide in, count itself down, pause on hover, never steal focus — and
   * differs only in where it sits and what it says.
   */
  showCoachMark(overlayBounds: Bounds, durationMs: number): void {
    const payload: ToastPayload = {
      variant: 'coach',
      title: 'Drag me anywhere',
      // Kept short: the toast is 340px wide and truncates past about 34 characters.
      body: 'Double-click to jump corners',
      durationMs,
      snoozeMinutes: 0,
    }

    const display = this.deps.displays.displayAt({
      x: overlayBounds.x + overlayBounds.width / 2,
      y: overlayBounds.y + overlayBounds.height / 2,
    })

    // Just above the widget, right-aligned with it, and nudged back on-screen
    // if the widget is parked near an edge.
    const gap = 12
    const preferredY = overlayBounds.y - TOAST_HEIGHT - gap
    const below = preferredY < display.workArea.y
    const position = {
      x: Math.min(
        Math.max(overlayBounds.x + overlayBounds.width - TOAST_WIDTH, display.workArea.x + gap),
        display.workArea.x + display.workArea.width - TOAST_WIDTH - gap,
      ),
      y: below ? overlayBounds.y + overlayBounds.height + gap : preferredY,
    }

    try {
      const window = this.deps.windows.ensure('coach', () => createToastWindow(display, position))
      const send = (): void => {
        if (!window.isDestroyed()) window.webContents.send(EVENT_CHANNELS.ToastShow, payload)
      }
      if (window.webContents.isLoading()) window.webContents.once('did-finish-load', send)
      else send()
    } catch (error) {
      // A hint that cannot be shown is not worth reporting to anyone.
      this.log.warn('Could not show the overlay coach-mark.', error)
    }
  }

  dismissCoachMark(): void {
    this.deps.windows.close('coach')
  }

  private showNative(payload: ToastPayload): void {
    if (!Notification.isSupported()) {
      this.log.warn('No notification mechanism is available on this system.')
      return
    }
    new Notification({ title: `${APP_NAME} — ${payload.title}`, body: payload.body }).show()
  }
}
