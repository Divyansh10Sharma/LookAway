/**
 * Plays the app's notification sounds.
 *
 * Responsibility: decide whether a sound should play at all, and hand it to
 * exactly one renderer to actually play. The main process has no audio output
 * of its own, so playback happens in a window — but the *decision* belongs
 * here, where the settings are.
 *
 * Lifecycle: created during bootstrap, holds no state, needs no teardown.
 */

import type { SoundName } from '@shared/types/sound'
import { EVENT_CHANNELS } from '@shared/ipc/channels'
import type { WindowId } from '@shared/types/window'
import type { SettingsService } from '@main/services/SettingsService'
import type { WindowManager } from '@main/windows/WindowManager'
import { createLogger, type Logger } from '@main/app/logging'

/**
 * Which window gets asked to play, in order of preference.
 *
 * Exactly one window plays: break screens are created one per display, and
 * three monitors must not mean the same chime three times, slightly out of sync.
 * The break window is preferred while a break is running because it is
 * guaranteed to exist for both the start and the end of one.
 */
const HOST_PREFERENCE: readonly WindowId[] = ['toast', 'overlay', 'main']

export interface SoundServiceDeps {
  readonly settings: SettingsService
  readonly windows: WindowManager
  readonly logger?: Logger
}

export class SoundService {
  private readonly log: Logger

  constructor(private readonly deps: SoundServiceDeps) {
    this.log = deps.logger ?? createLogger('sound')
  }

  /** Plays `sound`, unless the user has turned sound off. */
  play(sound: SoundName): void {
    if (!this.deps.settings.get('sound.enabled')) return

    const volume = this.deps.settings.get('sound.volume')
    if (volume <= 0) return

    const target = this.resolveHost()
    if (!target) {
      this.log.debug(`No window available to play ${sound}`)
      return
    }

    target.webContents.send(EVENT_CHANNELS.SoundPlay, { sound, volume })
  }

  /** The single window that will play the next sound, or null if there is none. */
  private resolveHost(): Electron.BrowserWindow | null {
    const breakWindows = this.deps.windows.getBreakWindows()
    const first = breakWindows[0]
    if (first) return first

    for (const id of HOST_PREFERENCE) {
      const window = this.deps.windows.get(id)
      if (window) return window
    }
    return null
  }
}
