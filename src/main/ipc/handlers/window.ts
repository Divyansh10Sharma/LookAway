/** IPC handlers for the `window:*` domain, including the overlay's placement. */

import { BrowserWindow } from 'electron'
import { z } from 'zod'
import { INVOKE_CHANNELS } from '@shared/ipc/channels'
import type { DisplayService } from '@main/services/DisplayService'
import type { OverlayService } from '@main/services/OverlayService'
import type { WindowManager } from '@main/windows/WindowManager'
import type { IpcRegistry } from '@main/ipc/registry'

const setOverlayBoundsSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  commit: z.boolean(),
})

const setIgnoreMouseEventsSchema = z.object({ ignore: z.boolean() })

export interface WindowHandlerDeps {
  readonly windows: WindowManager
  readonly displays: DisplayService
  readonly overlay: OverlayService
  readonly showMain: () => void
  readonly showOverlayMenu: () => void
}

export function registerWindowHandlers(registry: IpcRegistry, deps: WindowHandlerDeps): void {
  registry.handleVoid(INVOKE_CHANNELS.WindowOpenMain, () => {
    deps.showMain()
  })

  registry.handleVoid(INVOKE_CHANNELS.WindowCloseSelf, ({ event }) => {
    // A window may only close itself, which is why this takes no window id.
    const sender = BrowserWindow.fromWebContents(event.sender)
    if (sender && !sender.isDestroyed()) sender.close()
  })

  registry.handleVoid(INVOKE_CHANNELS.WindowGetDisplayInfo, () => deps.displays.getLayout())

  registry.handle(INVOKE_CHANNELS.WindowSetOverlayBounds, setOverlayBoundsSchema, (request) =>
    deps.overlay.setPosition({ x: request.x, y: request.y }, request.commit),
  )

  registry.handle(
    INVOKE_CHANNELS.WindowSetIgnoreMouseEvents,
    setIgnoreMouseEventsSchema,
    ({ ignore }) => {
      deps.overlay.setIgnoreMouseEvents(ignore)
    },
  )

  registry.handleVoid(INVOKE_CHANNELS.WindowCycleOverlayCorner, () => deps.overlay.cycleCorner())

  registry.handleVoid(INVOKE_CHANNELS.WindowShowOverlayMenu, () => {
    deps.showOverlayMenu()
  })
}
