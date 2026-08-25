/**
 * The single source of truth for persisted settings: the Zod schema, the
 * defaults, the version history, and the migration chain.
 *
 * This module is deliberately free of Electron and Node imports so the whole
 * persistence contract can be unit-tested in plain Node.
 */

import { z } from 'zod'
import { LIMITS } from '../constants'

/**
 * Bump this whenever the persisted shape changes, and add the matching entry to
 * {@link MIGRATIONS}. Version 0 means "written before versioning existed".
 */
export const CURRENT_SETTINGS_VERSION = 3

export const themeSchema = z.enum(['system', 'light', 'dark'])
export const accentSchema = z.enum(['blue', 'violet', 'emerald', 'amber', 'rose'])
export const overlaySizeSchema = z.enum(['compact', 'expanded'])
export const onWakeBehaviorSchema = z.enum(['reset', 'resume', 'breakNow'])
export const notifyWhenSchema = z.enum(['absent', 'present'])

export const overlayPositionSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  displayId: z.number().finite(),
})

export const calibrationSchema = z.object({
  thresholds: z.array(z.number().finite()),
  margin: z.number().finite(),
  calibratedAt: z.string(),
})

export const timerSettingsSchema = z.object({
  workMinutes: z.number().int().min(LIMITS.workMinutes.min).max(LIMITS.workMinutes.max),
  breakSeconds: z.number().int().min(LIMITS.breakSeconds.min).max(LIMITS.breakSeconds.max),
  preBreakWarningSeconds: z
    .number()
    .int()
    .min(LIMITS.preBreakWarningSeconds.min)
    .max(LIMITS.preBreakWarningSeconds.max),
  idleResetSeconds: z
    .number()
    .int()
    .min(LIMITS.idleResetSeconds.min)
    .max(LIMITS.idleResetSeconds.max),
  pauseOnFullscreen: z.boolean(),
  onWakeBehavior: onWakeBehaviorSchema,
  strictMode: z.boolean(),
  maxPostpones: z.number().int().min(LIMITS.maxPostpones.min).max(LIMITS.maxPostpones.max),
})

export const overlaySettingsSchema = z.object({
  visible: z.boolean(),
  opacity: z.number().min(LIMITS.overlayOpacity.min).max(LIMITS.overlayOpacity.max),
  size: overlaySizeSchema,
  clickThrough: z.boolean(),
  showOnAllWorkspaces: z.boolean(),
  /** Hides the widget from screen recordings and shared screens. */
  excludeFromCapture: z.boolean(),
  /** Keyed by a hash of the current display layout — see DisplayService. */
  positions: z.record(z.string(), overlayPositionSchema),
})

export const glassesSettingsSchema = z.object({
  enabled: z.boolean(),
  intervalMinutes: z
    .number()
    .int()
    .min(LIMITS.glassesIntervalMinutes.min)
    .max(LIMITS.glassesIntervalMinutes.max),
  notifyWhen: notifyWhenSchema,
  deviceId: z.string().nullable(),
  calibration: calibrationSchema.nullable(),
  toastDurationMs: z.number().int().min(LIMITS.toastDurationMs.min).max(LIMITS.toastDurationMs.max),
  minToastGapMinutes: z
    .number()
    .int()
    .min(LIMITS.minToastGapMinutes.min)
    .max(LIMITS.minToastGapMinutes.max),
})

export const soundSettingsSchema = z.object({
  enabled: z.boolean(),
  volume: z.number().min(LIMITS.soundVolume.min).max(LIMITS.soundVolume.max),
})

export const shortcutSettingsSchema = z.object({
  toggleTimer: z.string(),
  breakNow: z.string(),
  skipBreak: z.string(),
  toggleOverlay: z.string(),
})

export const statsSettingsSchema = z.object({
  enabled: z.boolean(),
})

/**
 * One-time hints. Each flag flips the first time its hint is shown and never
 * flips back, so nothing the user has already been told is told to them twice.
 */
export const hintSettingsSchema = z.object({
  trayBalloonShown: z.boolean(),
  overlayCoachMarkShown: z.boolean(),
})

export const setupSettingsSchema = z.object({
  completed: z.boolean(),
  completedAt: z.string().nullable(),
  version: z.number().int().min(0),
})

export const settingsSchema = z.object({
  version: z.number().int().min(0),
  theme: themeSchema,
  accent: accentSchema,
  launchAtLogin: z.boolean(),
  startTimerOnLaunch: z.boolean(),
  minimizeToTrayOnClose: z.boolean(),
  language: z.literal('en'),
  timer: timerSettingsSchema,
  overlay: overlaySettingsSchema,
  glasses: glassesSettingsSchema,
  sound: soundSettingsSchema,
  shortcuts: shortcutSettingsSchema,
  stats: statsSettingsSchema,
  hints: hintSettingsSchema,
  setup: setupSettingsSchema,
})

export type Settings = z.infer<typeof settingsSchema>
export type TimerSettings = Settings['timer']
export type OverlaySettings = Settings['overlay']
export type GlassesSettings = Settings['glasses']
export type SoundSettings = Settings['sound']
export type ShortcutSettings = Settings['shortcuts']
export type SetupSettings = Settings['setup']
export type HintSettings = Settings['hints']
export type Theme = z.infer<typeof themeSchema>
export type Accent = z.infer<typeof accentSchema>
export type OverlaySize = z.infer<typeof overlaySizeSchema>
export type OnWakeBehavior = z.infer<typeof onWakeBehaviorSchema>
export type NotifyWhen = z.infer<typeof notifyWhenSchema>
export type OverlayPosition = z.infer<typeof overlayPositionSchema>
export type Calibration = z.infer<typeof calibrationSchema>

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  version: CURRENT_SETTINGS_VERSION,
  theme: 'system',
  accent: 'blue',
  launchAtLogin: false,
  startTimerOnLaunch: true,
  minimizeToTrayOnClose: true,
  language: 'en',
  timer: {
    workMinutes: 20,
    breakSeconds: 20,
    preBreakWarningSeconds: 30,
    idleResetSeconds: 180,
    pauseOnFullscreen: true,
    onWakeBehavior: 'reset',
    strictMode: false,
    maxPostpones: 3,
  },
  overlay: {
    visible: true,
    opacity: 0.5,
    size: 'expanded',
    clickThrough: false,
    showOnAllWorkspaces: true,
    excludeFromCapture: false,
    positions: {},
  },
  glasses: {
    enabled: false,
    intervalMinutes: 5,
    notifyWhen: 'absent',
    deviceId: null,
    calibration: null,
    toastDurationMs: 6000,
    minToastGapMinutes: 10,
  },
  sound: {
    enabled: true,
    volume: 0.5,
  },
  shortcuts: {
    toggleTimer: 'CmdOrCtrl+Shift+P',
    breakNow: 'CmdOrCtrl+Shift+B',
    skipBreak: 'CmdOrCtrl+Shift+S',
    toggleOverlay: 'CmdOrCtrl+Shift+O',
  },
  stats: {
    enabled: true,
  },
  hints: {
    trayBalloonShown: false,
    overlayCoachMarkShown: false,
  },
  setup: {
    completed: false,
    completedAt: null,
    version: CURRENT_SETTINGS_VERSION,
  },
} satisfies Settings)
