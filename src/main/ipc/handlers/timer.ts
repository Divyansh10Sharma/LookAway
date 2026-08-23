/** IPC handlers for the `timer:*` domain. */

import { z } from 'zod'
import { INVOKE_CHANNELS } from '@shared/ipc/channels'
import { POSTPONE_OPTIONS, type PostponeMinutes } from '@shared/types/timer'
import type { TimerService } from '@main/services/TimerService'
import type { IpcRegistry } from '@main/ipc/registry'

/**
 * Only the three offered durations are accepted. Letting the renderer name an
 * arbitrary delay would put the postpone cap at its mercy.
 */
const postponeSchema = z.object({
  minutes: z.union([
    z.literal(POSTPONE_OPTIONS[0]),
    z.literal(POSTPONE_OPTIONS[1]),
    z.literal(POSTPONE_OPTIONS[2]),
  ]),
})

export function registerTimerHandlers(registry: IpcRegistry, timer: TimerService): void {
  registry.handleVoid(INVOKE_CHANNELS.TimerGetState, () => timer.getSnapshot())

  registry.handleVoid(INVOKE_CHANNELS.TimerStart, () => {
    timer.start()
    return timer.getSnapshot()
  })

  registry.handleVoid(INVOKE_CHANNELS.TimerPause, () => {
    timer.pause()
    return timer.getSnapshot()
  })

  registry.handleVoid(INVOKE_CHANNELS.TimerResume, () => {
    timer.resume()
    return timer.getSnapshot()
  })

  registry.handleVoid(INVOKE_CHANNELS.TimerTogglePause, () => {
    timer.togglePause()
    return timer.getSnapshot()
  })

  registry.handleVoid(INVOKE_CHANNELS.TimerBreakNow, () => {
    timer.breakNow()
    return timer.getSnapshot()
  })

  registry.handleVoid(INVOKE_CHANNELS.TimerSkipBreak, () => {
    timer.skipBreak()
    return timer.getSnapshot()
  })

  registry.handle(INVOKE_CHANNELS.TimerPostpone, postponeSchema, ({ minutes }) => ({
    accepted: timer.postpone(minutes as PostponeMinutes),
    state: timer.getSnapshot(),
  }))
}
