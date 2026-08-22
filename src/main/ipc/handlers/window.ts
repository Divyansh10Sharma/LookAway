/** IPC handlers for the `window:*` domain. */

import { BrowserWindow } from 'electron'
import { INVOKE_CHANNELS } from '@shared/ipc/channels'
import type { DisplayService } from '@main/services/DisplayService'
import type { WindowManager } from '@main/windows/WindowManager'
import type { IpcRegistry } from '@main/ipc/registry'

export interface WindowHandlerDeps {
  readonly windows: WindowManager
  readonly displays: DisplayService
  readonly showMain: () => void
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
}
