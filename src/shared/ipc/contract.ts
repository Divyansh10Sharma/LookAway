/**
 * The request/response type of every channel.
 *
 * `IpcInvokeMap` and `IpcEventMap` are the contract both sides compile against:
 * the main-process registry, the preload bridge, and the renderer client all
 * derive their signatures from here, so a channel cannot drift out of sync
 * without a type error.
 */

import type { Settings } from '../schema/settings'
import type { AnySettingsValue, SettingsPath } from '../schema/paths'
import type { AppInfo } from '../types/app'
import type { BreakOutcome, PostponeMinutes, TimerSnapshot } from '../types/timer'
import type { PlaySoundPayload } from '../types/sound'
import type { ShortcutStatus } from '../types/shortcuts'
import type { SetupState } from '../types/setup'
import type { DailyStats, StatsExport, StatsSummary } from '../types/stats'
import type {
  CalibrationOutcome,
  CalibrationProgress,
  CameraDevice,
  GlassesResult,
  GlassesStatus,
} from '../types/glasses'
import type { CaptureRequest, CaptureReport, ToastPayload, VisionAssets } from '../types/camera'
import type { DisplayLayout } from '../types/window'
import type { ResolvedPosition } from '../utils/geometry'
import type { EventChannel, InvokeChannel, IpcChannel } from './channels'

export interface SettingsSetRequest {
  readonly path: SettingsPath
  readonly value: AnySettingsValue
}

export interface SettingsChangedPayload {
  readonly settings: Settings
  /** Dotted paths that changed in this update. */
  readonly changedPaths: readonly SettingsPath[]
}

export interface TimerPostponeRequest {
  readonly minutes: PostponeMinutes
}

export interface TimerPostponeResponse {
  /** False when the consecutive-postpone cap has been reached. */
  readonly accepted: boolean
  readonly state: TimerSnapshot
}

/** A drag step from the overlay's pointer handler. */
export interface SetOverlayBoundsRequest {
  readonly x: number
  readonly y: number
  /** True on pointer release: snap to the nearest edge and remember the spot. */
  readonly commit: boolean
}

export interface IpcInvokeMap {
  'timer:getState': { request: void; response: TimerSnapshot }
  'timer:start': { request: void; response: TimerSnapshot }
  'timer:pause': { request: void; response: TimerSnapshot }
  'timer:resume': { request: void; response: TimerSnapshot }
  'timer:togglePause': { request: void; response: TimerSnapshot }
  'timer:breakNow': { request: void; response: TimerSnapshot }
  'timer:skipBreak': { request: void; response: TimerSnapshot }
  'timer:postpone': { request: TimerPostponeRequest; response: TimerPostponeResponse }

  'settings:getAll': { request: void; response: Settings }
  'settings:get': { request: { path: SettingsPath }; response: AnySettingsValue }
  'settings:set': { request: SettingsSetRequest; response: Settings }
  'settings:reset': { request: void; response: Settings }

  'glasses:getStatus': { request: void; response: GlassesStatus }
  'glasses:runCheckNow': { request: void; response: GlassesResult | null }
  'glasses:listDevices': { request: void; response: readonly CameraDevice[] }
  'glasses:snooze': { request: { minutes: number }; response: GlassesStatus }
  'glasses:startCalibration': { request: void; response: CalibrationProgress }
  'glasses:submitCalibrationSample': {
    request: { wearing: boolean }
    response: CalibrationProgress
  }
  'glasses:finishCalibration': { request: void; response: CalibrationOutcome }
  'glasses:cancelCalibration': { request: void; response: void }

  'camera:report': { request: CaptureReport; response: void }
  'camera:getAssets': { request: void; response: VisionAssets | null }

  'stats:getSummary': { request: void; response: StatsSummary }
  'stats:getDaily': { request: { days: number }; response: readonly DailyStats[] }
  'stats:export': { request: void; response: StatsExport }
  'stats:clear': { request: void; response: void }

  'shortcuts:getStatus': { request: void; response: readonly ShortcutStatus[] }

  'setup:getState': { request: void; response: SetupState }
  'setup:complete': { request: void; response: void }
  'setup:skip': { request: void; response: void }
  'setup:rerun': { request: void; response: void }

  'app:getInfo': { request: void; response: AppInfo }
  'app:openExternal': { request: { url: string }; response: void }
  'app:quit': { request: void; response: void }

  'window:openMain': { request: void; response: void }
  'window:setOverlayBounds': {
    request: SetOverlayBoundsRequest
    response: ResolvedPosition | null
  }
  'window:setIgnoreMouseEvents': { request: { ignore: boolean }; response: void }
  'window:cycleOverlayCorner': { request: void; response: ResolvedPosition | null }
  'window:showOverlayMenu': { request: void; response: void }
  'window:closeSelf': { request: void; response: void }
  'window:getDisplayInfo': { request: void; response: DisplayLayout }
}

/** Sent to break windows when the break is over, before they are closed. */
export interface BreakEndedPayload {
  readonly outcome: BreakOutcome
}

export interface IpcEventMap {
  'timer:state': { payload: TimerSnapshot }
  'break:ended': { payload: BreakEndedPayload }
  'sound:play': { payload: PlaySoundPayload }
  'settings:changed': { payload: SettingsChangedPayload }
  'glasses:result': { payload: GlassesResult }
  'glasses:status': { payload: GlassesStatus }
  'glasses:calibrationProgress': { payload: CalibrationProgress }
  'camera:capture': { payload: CaptureRequest }
  'toast:show': { payload: ToastPayload }
  'shortcuts:changed': { payload: { statuses: readonly ShortcutStatus[] } }
}

export type IpcRequest<C extends InvokeChannel> = IpcInvokeMap[C]['request']
export type IpcResponse<C extends InvokeChannel> = IpcInvokeMap[C]['response']
export type IpcPayload<C extends EventChannel> = IpcEventMap[C]['payload']

/** Fails to compile if `T` is anything other than `never`. */
type AssertNever<T extends never> = T

/** Every declared channel has a contract entry. */
export type _EveryChannelHasContract = AssertNever<
  Exclude<IpcChannel, keyof IpcInvokeMap | keyof IpcEventMap>
>

/** Every contract entry corresponds to a declared channel. */
export type _EveryContractEntryIsAChannel = AssertNever<
  Exclude<keyof IpcInvokeMap | keyof IpcEventMap, IpcChannel>
>
