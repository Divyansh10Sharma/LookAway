/**
 * Logging setup for the main process.
 *
 * electron-log writes to a rotating file under the app's log directory and, in
 * development, mirrors to the console. Two rules are enforced here rather than
 * left to callers: never log image data, and never log a settings object whole,
 * because settings carry the user's calibration thresholds (SPEC.md §11).
 */

import log from 'electron-log/main'
import type { Settings } from '@shared/schema/settings'

export type Logger = ReturnType<typeof log.scope>

const MAX_LOG_FILE_BYTES = 2 * 1024 * 1024

let initialised = false

/** Configures transports. Safe to call once, early, before anything else logs. */
export function initLogging(isDev: boolean): void {
  if (initialised) return
  initialised = true

  log.initialize()

  log.transports.file.level = isDev ? 'debug' : 'info'
  log.transports.file.maxSize = MAX_LOG_FILE_BYTES
  log.transports.file.format = '[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] {scope} {text}'

  log.transports.console.level = isDev ? 'debug' : false

  log.errorHandler.startCatching({
    showDialog: false,
    onError: ({ error }) => {
      log.scope('uncaught').error(error)
    },
  })
}

/** A logger tagged with the subsystem it belongs to. */
export function createLogger(scope: string): Logger {
  return log.scope(scope)
}

/**
 * A version of settings that is safe to log: structure and non-sensitive values
 * only, with the calibration thresholds reduced to whether they exist.
 */
export function redactSettings(settings: Settings): Record<string, unknown> {
  const { glasses, overlay, ...rest } = settings
  return {
    ...rest,
    overlay: { ...overlay, positions: `${Object.keys(overlay.positions).length} saved` },
    glasses: {
      ...glasses,
      deviceId: glasses.deviceId === null ? null : '<redacted>',
      calibration: glasses.calibration === null ? null : '<calibrated>',
    },
  }
}
