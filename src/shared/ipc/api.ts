/**
 * The shape the preload script exposes on `window.lookaway`.
 *
 * Written out method by method on purpose: there is no generic
 * `invoke(channel, ...args)` passthrough, so the renderer can only reach the
 * channels listed here (SPEC.md §10). The preload implementation is checked
 * against this interface with `satisfies`.
 */

import type { Settings } from '../schema/settings'
import type { AnySettingsValue, SettingsPath } from '../schema/paths'
import type { AppInfo } from '../types/app'
import type { DisplayLayout } from '../types/window'
import type { ResolvedPosition } from '../utils/geometry'
import type { BreakEndedPayload, SettingsChangedPayload, TimerPostponeResponse } from './contract'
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
import type { CaptureReport, CaptureRequest, ToastPayload, VisionAssets } from '../types/camera'
import type { PostponeMinutes, TimerSnapshot } from '../types/timer'

/** Call to stop listening. Every `on*` method returns one. */
export type Unsubscribe = () => void

export interface TimerApi {
  getState(): Promise<TimerSnapshot>
  start(): Promise<TimerSnapshot>
  pause(): Promise<TimerSnapshot>
  resume(): Promise<TimerSnapshot>
  togglePause(): Promise<TimerSnapshot>
  breakNow(): Promise<TimerSnapshot>
  skipBreak(): Promise<TimerSnapshot>
  postpone(minutes: PostponeMinutes): Promise<TimerPostponeResponse>
  onState(listener: (state: TimerSnapshot) => void): Unsubscribe
  onBreakEnded(listener: (payload: BreakEndedPayload) => void): Unsubscribe
}

export interface SoundApi {
  onPlay(listener: (payload: PlaySoundPayload) => void): Unsubscribe
}

export interface SettingsApi {
  getAll(): Promise<Settings>
  get(path: SettingsPath): Promise<AnySettingsValue>
  set(path: SettingsPath, value: AnySettingsValue): Promise<Settings>
  reset(): Promise<Settings>
  onChanged(listener: (payload: SettingsChangedPayload) => void): Unsubscribe
}

export interface GlassesApi {
  getStatus(): Promise<GlassesStatus>
  runCheckNow(): Promise<GlassesResult | null>
  listDevices(): Promise<readonly CameraDevice[]>
  snooze(minutes: number): Promise<GlassesStatus>
  startCalibration(): Promise<CalibrationProgress>
  submitSample(wearing: boolean): Promise<CalibrationProgress>
  finishCalibration(): Promise<CalibrationOutcome>
  cancelCalibration(): Promise<void>
  onResult(listener: (result: GlassesResult) => void): Unsubscribe
  onStatus(listener: (status: GlassesStatus) => void): Unsubscribe
  onCalibrationProgress(listener: (progress: CalibrationProgress) => void): Unsubscribe
}

/** Used only by the hidden camera window. */
export interface CameraApi {
  onCapture(listener: (request: CaptureRequest) => void): Unsubscribe
  report(report: CaptureReport): Promise<void>
  getAssets(): Promise<VisionAssets | null>
}

/** Used only by the toast window. */
export interface ToastApi {
  onShow(listener: (payload: ToastPayload) => void): Unsubscribe
}

export interface StatsApi {
  getSummary(): Promise<StatsSummary>
  getDaily(days: number): Promise<readonly DailyStats[]>
  export(): Promise<StatsExport>
  clear(): Promise<void>
}

export interface ShortcutsApi {
  getStatus(): Promise<readonly ShortcutStatus[]>
  onChanged(listener: (statuses: readonly ShortcutStatus[]) => void): Unsubscribe
}

export interface SetupApi {
  getState(): Promise<SetupState>
  complete(): Promise<void>
  skip(): Promise<void>
  /** Clears the completed flag and restarts, so setup runs again on launch. */
  rerun(): Promise<void>
}

export interface AppApi {
  getInfo(): Promise<AppInfo>
  openExternal(url: string): Promise<void>
  quit(): Promise<void>
}

export interface WindowApi {
  openMain(): Promise<void>
  setOverlayBounds(x: number, y: number, commit: boolean): Promise<ResolvedPosition | null>
  setIgnoreMouseEvents(ignore: boolean): Promise<void>
  cycleOverlayCorner(): Promise<ResolvedPosition | null>
  showOverlayMenu(): Promise<void>
  closeSelf(): Promise<void>
  getDisplayInfo(): Promise<DisplayLayout>
}

export interface LookawayApi {
  readonly timer: TimerApi
  readonly sound: SoundApi
  readonly settings: SettingsApi
  readonly glasses: GlassesApi
  readonly camera: CameraApi
  readonly toast: ToastApi
  readonly stats: StatsApi
  readonly shortcuts: ShortcutsApi
  readonly setup: SetupApi
  readonly app: AppApi
  readonly window: WindowApi
}

/** The global the preload bridge installs. */
export const BRIDGE_KEY = 'lookaway'
