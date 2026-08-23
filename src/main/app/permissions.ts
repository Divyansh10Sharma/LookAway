/**
 * Camera permission.
 *
 * Only macOS has a permission state the app can query or request ahead of
 * time. Windows has a privacy setting the user controls in Settings, which an
 * app cannot read; Linux has nothing at all. On both, the only way to find out
 * is to try opening the camera, so that is what happens — and a refusal is
 * reported as a status, never as a dialog (SPEC.md §6).
 */

import { systemPreferences } from 'electron'
import { createLogger, type Logger } from '@main/app/logging'

export type CameraPermission = 'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown'

/** What the OS says right now, without prompting. */
export function getCameraPermission(): CameraPermission {
  if (process.platform !== 'darwin') return 'unknown'
  return systemPreferences.getMediaAccessStatus('camera') as CameraPermission
}

/**
 * Asks for camera access.
 *
 * On macOS this shows the system prompt the first time and resolves to the
 * user's answer. Elsewhere there is nothing to ask, so it resolves optimistic
 * and the real answer arrives when `getUserMedia` either works or does not.
 */
export async function requestCameraPermission(logger?: Logger): Promise<boolean> {
  const log = logger ?? createLogger('permissions')

  if (process.platform !== 'darwin') return true

  try {
    const granted = await systemPreferences.askForMediaAccess('camera')
    log.info(`Camera permission ${granted ? 'granted' : 'denied'}`)
    return granted
  } catch (error) {
    log.error('Could not ask for camera permission.', error)
    return false
  }
}

/**
 * Maps a `getUserMedia` failure onto the reason the dashboard shows.
 *
 * The names come from the WebRTC spec and are the same across platforms, which
 * is the one part of this that is portable.
 */
export function reasonFromMediaError(
  name: string,
): 'permission-denied' | 'no-camera' | 'camera-busy' | 'unknown-error' {
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'permission-denied'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'no-camera'
    case 'NotReadableError':
    case 'AbortError':
      return 'camera-busy'
    default:
      return 'unknown-error'
  }
}
