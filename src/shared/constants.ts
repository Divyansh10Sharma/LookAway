/** Values shared by the main and renderer processes. No Node or DOM APIs here. */

/** Name of the app as shown to the user. */
export const APP_NAME = 'LookAway'

/** electron-store file name (without extension), under the app's userData directory. */
export const SETTINGS_STORE_NAME = 'settings'

/** Key under which the whole settings blob is persisted in the store. */
export const SETTINGS_STORE_KEY = 'settings'

/** How often the timer recomputes its remaining time. */
export const TIMER_TICK_MS = 250

/** Upper bound on how often timer state is broadcast to renderer windows. */
export const TIMER_BROADCAST_MS = 250

/** Bounds enforced by the settings schema, reused by the UI to configure sliders. */
export const LIMITS = {
  workMinutes: { min: 1, max: 180 },
  breakSeconds: { min: 5, max: 600 },
  preBreakWarningSeconds: { min: 0, max: 120 },
  idleResetSeconds: { min: 30, max: 1800 },
  maxPostpones: { min: 0, max: 10 },
  overlayOpacity: { min: 0.2, max: 1 },
  glassesIntervalMinutes: { min: 1, max: 60 },
  toastDurationMs: { min: 1500, max: 30_000 },
  minToastGapMinutes: { min: 0, max: 120 },
  soundVolume: { min: 0, max: 1 },
} as const

/**
 * Pixel size of the overlay widget in each mode. The window is sized exactly to
 * its content: a transparent window is hit-testable across its whole rectangle,
 * so any padding would swallow clicks meant for what is behind it.
 */
export const OVERLAY_SIZES = {
  compact: { width: 64, height: 64 },
  expanded: { width: 232, height: 64 },
} as const

/** How long the magnet animation takes when the widget snaps to an edge. */
export const OVERLAY_SNAP_ANIMATION_MS = 140

/** Pointer dwell needed to make a click-through overlay interactive again. */
export const OVERLAY_DWELL_MS = 400

/** Postpone durations offered on the pre-break heads-up and the break screen. */
export const POSTPONE_MINUTES = [2, 5, 10] as const

/** How long a glasses snooze lasts. */
export const GLASSES_SNOOZE_MINUTES = 30

/** Days of history kept by StatsService. */
export const STATS_RETENTION_DAYS = 30
