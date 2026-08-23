/** IPC handlers for the `glasses:*` and `camera:*` domains. */

import { z } from 'zod'
import { INVOKE_CHANNELS } from '@shared/ipc/channels'
import type { CaptureReport, VisionAssets } from '@shared/types/camera'
import type { CameraDevice } from '@shared/types/glasses'
import type { GlassesService } from '@main/services/GlassesService'
import type { IpcRegistry } from '@main/ipc/registry'

const snoozeSchema = z.object({
  minutes: z
    .number()
    .int()
    .min(1)
    .max(24 * 60),
})
const sampleSchema = z.object({ wearing: z.boolean() })

/**
 * The camera window's report.
 *
 * Validated like any other payload even though the only sender is a window
 * this app created: the boundary is what makes that guarantee, not the
 * expectation.
 */
const reportSchema = z.union([
  z.object({
    requestId: z.string().max(64),
    ok: z.literal(true),
    result: z.object({
      wearing: z.boolean().nullable(),
      confidence: z.number().min(0).max(1),
      faceFound: z.boolean(),
      durationMs: z.number().min(0),
      cameraOnMs: z.number().min(0),
    }),
    features: z.array(z.number().finite()).max(64).nullable(),
  }),
  z.object({
    requestId: z.string().max(64),
    ok: z.literal(false),
    errorName: z.string().max(64),
  }),
]) satisfies z.ZodType<CaptureReport>

export interface GlassesHandlerDeps {
  readonly glasses: GlassesService
  /** Reads the camera list from the camera window, which owns the device API. */
  readonly listDevices: () => Promise<readonly CameraDevice[]>
  /** The bundled vision runtime, or null if any of it is missing. */
  readonly readAssets: () => Promise<VisionAssets | null>
}

export function registerGlassesHandlers(registry: IpcRegistry, deps: GlassesHandlerDeps): void {
  registry.handleVoid(INVOKE_CHANNELS.GlassesGetStatus, () => deps.glasses.getStatus())

  registry.handleVoid(INVOKE_CHANNELS.GlassesRunCheckNow, () => deps.glasses.runCheckNow())

  registry.handleVoid(INVOKE_CHANNELS.GlassesListDevices, () => deps.listDevices())

  registry.handle(INVOKE_CHANNELS.GlassesSnooze, snoozeSchema, ({ minutes }) =>
    deps.glasses.snooze(minutes),
  )

  registry.handleVoid(INVOKE_CHANNELS.GlassesStartCalibration, () =>
    deps.glasses.startCalibration(),
  )

  registry.handle(INVOKE_CHANNELS.GlassesSubmitSample, sampleSchema, ({ wearing }) =>
    deps.glasses.submitSample(wearing),
  )

  registry.handleVoid(INVOKE_CHANNELS.GlassesFinishCalibration, () =>
    deps.glasses.finishCalibration(),
  )

  registry.handleVoid(INVOKE_CHANNELS.GlassesCancelCalibration, () => {
    deps.glasses.cancelCalibration()
  })

  registry.handle(INVOKE_CHANNELS.CameraReport, reportSchema, (report) => {
    deps.glasses.handleReport(report)
  })

  registry.handleVoid(INVOKE_CHANNELS.CameraGetAssets, () => deps.readAssets())
}
