/**
 * Global keyboard shortcuts.
 *
 * Responsibility: register the user's accelerators with the OS, notice when one
 * cannot be taken, and report which ones worked so the dashboard can say so
 * plainly rather than failing in silence.
 *
 * Lifecycle: created during bootstrap, re-registers whenever the shortcut
 * settings change, unregisters everything on quit.
 *
 * A global shortcut is a shared resource: another application may already own
 * the combination, in which case registration simply fails. That is a normal
 * outcome, not an error — SPEC.md §7 asks for an inline warning, and this
 * service produces the information that warning needs.
 */

import { globalShortcut } from 'electron'
import type { ShortcutAction, ShortcutProblem, ShortcutStatus } from '@shared/types/shortcuts'
import type { SettingsService } from '@main/services/SettingsService'
import type { TimerService } from '@main/services/TimerService'
import { createLogger, type Logger } from '@main/app/logging'

export type { ShortcutAction, ShortcutProblem, ShortcutStatus }

export const SHORTCUT_LABELS: Record<ShortcutAction, string> = {
  toggleTimer: 'Pause or resume the timer',
  breakNow: 'Take a break now',
  skipBreak: 'Skip the next break',
  toggleOverlay: 'Show or hide the overlay',
}

export interface ShortcutServiceDeps {
  readonly settings: SettingsService
  readonly timer: TimerService
  readonly logger?: Logger
  /** Injected so the registration boundary can be tested without an OS. */
  readonly shortcuts?: ShortcutBackend
}

/** The slice of Electron's `globalShortcut` this service uses. */
export interface ShortcutBackend {
  register(accelerator: string, callback: () => void): boolean
  isRegistered(accelerator: string): boolean
  unregister(accelerator: string): void
  unregisterAll(): void
}

const electronBackend: ShortcutBackend = {
  register: (accelerator, callback) => globalShortcut.register(accelerator, callback),
  isRegistered: (accelerator) => globalShortcut.isRegistered(accelerator),
  unregister: (accelerator) => globalShortcut.unregister(accelerator),
  unregisterAll: () => globalShortcut.unregisterAll(),
}

/**
 * A rough sanity check before handing a string to the OS.
 *
 * Electron throws on a malformed accelerator rather than returning false, and
 * an exception during bootstrap over a bad settings value would be a poor
 * trade. Anything that passes this and still fails is reported as `invalid`.
 */
export function looksLikeAccelerator(value: string): boolean {
  if (value.trim() === '') return false
  const parts = value.split('+').map((part) => part.trim())
  if (parts.some((part) => part === '')) return false
  // A bare modifier is not a shortcut.
  const last = parts[parts.length - 1] ?? ''
  return !/^(cmd|command|control|ctrl|cmdorctrl|commandorcontrol|alt|option|shift|super|meta)$/i.test(
    last,
  )
}

export class ShortcutService {
  private readonly log: Logger
  private readonly backend: ShortcutBackend
  private statuses: ShortcutStatus[] = []
  private registered: string[] = []
  private listeners = new Set<(statuses: readonly ShortcutStatus[]) => void>()

  constructor(private readonly deps: ShortcutServiceDeps) {
    this.log = deps.logger ?? createLogger('shortcuts')
    this.backend = deps.shortcuts ?? electronBackend
  }

  /** The current state of every shortcut, for the dashboard to display. */
  getStatuses(): readonly ShortcutStatus[] {
    return this.statuses
  }

  onChange(listener: (statuses: readonly ShortcutStatus[]) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Applies the accelerators in settings, replacing whatever was registered. */
  apply(): readonly ShortcutStatus[] {
    this.unregisterAll()

    const settings = this.deps.settings.get('shortcuts')
    const seen = new Set<string>()
    const statuses: ShortcutStatus[] = []

    for (const action of Object.keys(SHORTCUT_LABELS) as ShortcutAction[]) {
      statuses.push(this.registerOne(action, settings[action], seen))
    }

    this.statuses = statuses

    const failed = statuses.filter((status) => !status.registered)
    if (failed.length > 0) {
      this.log.warn(
        `Could not register ${failed.length} shortcut(s): ${failed
          .map((status) => `${status.action} (${status.accelerator})`)
          .join(', ')}`,
      )
    }

    for (const listener of this.listeners) listener(statuses)
    return statuses
  }

  unregisterAll(): void {
    for (const accelerator of this.registered) {
      try {
        this.backend.unregister(accelerator)
      } catch {
        // Already gone, or never taken. Either way there is nothing to do.
      }
    }
    this.registered = []
  }

  dispose(): void {
    this.unregisterAll()
    this.backend.unregisterAll()
    this.listeners.clear()
  }

  // --------------------------------------------------------------- internals

  private registerOne(
    action: ShortcutAction,
    accelerator: string,
    seen: Set<string>,
  ): ShortcutStatus {
    const normalised = accelerator.trim()

    if (!looksLikeAccelerator(normalised)) {
      return { action, accelerator: normalised, registered: false, problem: 'invalid' }
    }

    const key = normalised.toLowerCase()
    if (seen.has(key)) {
      return { action, accelerator: normalised, registered: false, problem: 'duplicate' }
    }
    seen.add(key)

    let ok = false
    try {
      ok = this.backend.register(normalised, () => this.run(action))
    } catch (error) {
      this.log.warn(`Electron rejected the accelerator "${normalised}"`, error)
      return { action, accelerator: normalised, registered: false, problem: 'invalid' }
    }

    if (!ok) {
      return {
        action,
        accelerator: normalised,
        registered: false,
        problem: 'taken-by-another-app',
      }
    }

    this.registered.push(normalised)
    return { action, accelerator: normalised, registered: true, problem: null }
  }

  private run(action: ShortcutAction): void {
    const { timer, settings } = this.deps
    switch (action) {
      case 'toggleTimer':
        timer.togglePause()
        return
      case 'breakNow':
        timer.breakNow()
        return
      case 'skipBreak':
        timer.skipBreak()
        return
      case 'toggleOverlay':
        settings.set('overlay.visible', !settings.get('overlay.visible'))
        return
    }
  }
}
