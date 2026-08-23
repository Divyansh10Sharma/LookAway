/** IPC handlers for the `shortcuts:*` domain. */

import { INVOKE_CHANNELS } from '@shared/ipc/channels'
import type { ShortcutService } from '@main/services/ShortcutService'
import type { IpcRegistry } from '@main/ipc/registry'

export function registerShortcutHandlers(registry: IpcRegistry, shortcuts: ShortcutService): void {
  registry.handleVoid(INVOKE_CHANNELS.ShortcutsGetStatus, () => shortcuts.getStatuses())
}
