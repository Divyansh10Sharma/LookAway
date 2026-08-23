/** IPC handlers for the `stats:*` domain. */

import { z } from 'zod'
import { STATS_RETENTION_DAYS } from '@shared/constants'
import { INVOKE_CHANNELS } from '@shared/ipc/channels'
import type { StatsService } from '@main/services/StatsService'
import type { IpcRegistry } from '@main/ipc/registry'

const getDailySchema = z.object({
  days: z.number().int().min(1).max(STATS_RETENTION_DAYS),
})

export function registerStatsHandlers(registry: IpcRegistry, stats: StatsService): void {
  registry.handleVoid(INVOKE_CHANNELS.StatsGetSummary, () => stats.getSummary())

  registry.handle(INVOKE_CHANNELS.StatsGetDaily, getDailySchema, ({ days }) =>
    stats.getRecent(days),
  )

  registry.handleVoid(INVOKE_CHANNELS.StatsExport, () => stats.export())

  registry.handleVoid(INVOKE_CHANNELS.StatsClear, () => {
    stats.clear()
  })
}
