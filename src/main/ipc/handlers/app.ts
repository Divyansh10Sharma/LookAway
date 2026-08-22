/** IPC handlers for the `app:*` domain. */

import { app, shell } from 'electron'
import { z } from 'zod'
import { APP_NAME } from '@shared/constants'
import { INVOKE_CHANNELS } from '@shared/ipc/channels'
import type { AppInfo, Platform } from '@shared/types/app'
import { IpcError, type IpcRegistry } from '@main/ipc/registry'

/** Only these schemes may be handed to the OS. */
const ALLOWED_PROTOCOLS = new Set(['https:', 'http:', 'mailto:'])

const openExternalSchema = z.object({ url: z.string().min(1).max(2048) })

export interface AppHandlerDeps {
  readonly isDev: boolean
  readonly quit: () => void
}

export function registerAppHandlers(registry: IpcRegistry, deps: AppHandlerDeps): void {
  registry.handleVoid(INVOKE_CHANNELS.AppGetInfo, (): AppInfo => {
    return {
      name: APP_NAME,
      version: app.getVersion(),
      platform: process.platform as Platform,
      electronVersion: process.versions.electron,
      chromeVersion: process.versions.chrome,
      isDev: deps.isDev,
    }
  })

  registry.handle(INVOKE_CHANNELS.AppOpenExternal, openExternalSchema, async ({ url }) => {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      throw new IpcError('Refused to open a malformed URL')
    }
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
      throw new IpcError(`Refused to open a ${parsed.protocol} URL`)
    }
    await shell.openExternal(parsed.toString())
  })

  registry.handleVoid(INVOKE_CHANNELS.AppQuit, () => {
    deps.quit()
  })
}
