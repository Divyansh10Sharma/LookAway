/** The shared type surface, re-exported from one place. */

export type {
  Settings,
  TimerSettings,
  OverlaySettings,
  GlassesSettings,
  SoundSettings,
  ShortcutSettings,
  SetupSettings,
  HintSettings,
  Theme,
  Accent,
  OverlaySize,
  OnWakeBehavior,
  NotifyWhen,
  OverlayPosition,
  Calibration,
} from '../schema/settings'
export type { SettingsPath, SettingsValue, AnySettingsValue } from '../schema/paths'
export type {
  TimerPhase,
  TimerSnapshot,
  AutoPauseReason,
  BreakOutcome,
  PostponeMinutes,
} from './timer'
export type { DailyStats, StatsSummary, StatsExport } from './stats'
export type {
  GlassesResult,
  GlassesStatus,
  GlassesStatusKind,
  GlassesUnavailableReason,
  CameraDevice,
  CalibrationProgress,
  CalibrationOutcome,
} from './glasses'
export type { WindowId, Bounds, DisplayInfo, DisplayLayout } from './window'
export type { AppInfo, Platform } from './app'
