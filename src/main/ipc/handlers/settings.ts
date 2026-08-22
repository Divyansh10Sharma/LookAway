/** IPC handlers for the `settings:*` domain. */

import { z } from 'zod'
import { INVOKE_CHANNELS } from '@shared/ipc/channels'
import { isSettingsPath, type AnySettingsValue, type SettingsPath } from '@shared/schema/paths'
import type { SettingsService } from '@main/services/SettingsService'
import { IpcError, type IpcRegistry } from '@main/ipc/registry'

/** A settings path is only valid if the schema knows about it. */
const settingsPathSchema = z.custom<SettingsPath>(isSettingsPath, {
  message: 'Unknown settings path',
})

const getRequestSchema = z.object({ path: settingsPathSchema })

/**
 * The value passes through unchecked here and is validated against the schema
 * for its specific path inside `SettingsService.set` — the only place that
 * knows which path, and therefore which schema, applies.
 */
const setRequestSchema = z.object({
  path: settingsPathSchema,
  value: z.custom<AnySettingsValue>(() => true),
})

export function registerSettingsHandlers(registry: IpcRegistry, settings: SettingsService): void {
  registry.handleVoid(INVOKE_CHANNELS.SettingsGetAll, () => settings.getAll())

  registry.handle(INVOKE_CHANNELS.SettingsGet, getRequestSchema, ({ path }) => settings.get(path))

  registry.handle(INVOKE_CHANNELS.SettingsSet, setRequestSchema, ({ path, value }) => {
    // `set` re-validates against the schema for this exact path.
    const accepted = settings.set(path, value as never)
    if (!accepted) throw new IpcError(`Rejected value for ${path}`)
    return settings.getAll()
  })

  registry.handleVoid(INVOKE_CHANNELS.SettingsReset, () => settings.reset())
}
