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
import type { DisplayService } from '@main/services/DisplayService'
import type { WindowManager } from '@main/windows/WindowManager'
import { createToastWindow } from '@main/windows/toastWindow'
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

  private showNative(payload: ToastPayload): void {
    if (!Notification.isSupported()) {
      this.log.warn('No notification mechanism is available on this system.')
      return
    }
    new Notification({ title: `${APP_NAME} — ${payload.title}`, body: payload.body }).show()
  }
}
