/**
 * The setup flow's contract.
 *
 * These types live here, in `src/shared/types`, rather than beside the setup
 * module — because the setup module is *removable* and this directory is not
 * (SPEC.md §9). `lifecycle.ts` has to describe the shape of something that may
 * not exist, and this is where that shape is kept.
 *
 * Nothing here imports from `src/main`. `SetupDeps` is expressed entirely as
 * plain functions, so the removable module depends on capabilities rather than
 * on any particular service.
 */

import type { SettingsPath, SettingsValue } from '../schema/paths'

/** How a run of the setup flow ended. */
export type SetupOutcome = 'completed' | 'skipped' | 'unavailable'

/** What the wizard's renderer needs to know about where it is. */
export interface SetupState {
  readonly completed: boolean
  readonly completedAt: string | null
  readonly version: number
  /** True while the wizard window is actually open. */
  readonly running: boolean
}

/** A named work/break rhythm offered on the second step. */
export interface RhythmPreset {
  readonly id: string
  readonly label: string
  readonly description: string
  readonly workMinutes: number
  readonly breakSeconds: number
}

/** The presets SPEC.md §9 asks for, plus the custom escape hatch. */
export const RHYTHM_PRESETS: readonly RhythmPreset[] = [
  {
    id: 'classic',
    label: 'Classic 20-20-20',
    description: 'Every 20 minutes, look away for 20 seconds. The rule as written.',
    workMinutes: 20,
    breakSeconds: 20,
  },
  {
    id: 'relaxed',
    label: 'Relaxed 30-30',
    description: 'Every 30 minutes, for 30 seconds. Fewer interruptions, longer pauses.',
    workMinutes: 30,
    breakSeconds: 30,
  },
  {
    id: 'intense',
    label: 'Intense 15-20',
    description: 'Every 15 minutes, for 20 seconds. For long editing or reading sessions.',
    workMinutes: 15,
    breakSeconds: 20,
  },
]

/**
 * What the setup module is handed.
 *
 * Capabilities, not services: the module can read and write settings, open its
 * own window, and log. It is given no access to the timer, the tray, or
 * anything else, which is what makes it safe to delete.
 */
export interface SetupDeps {
  readonly settings: {
    get<P extends SettingsPath>(path: P): SettingsValue<P>
    set<P extends SettingsPath>(path: P, value: SettingsValue<P>): boolean
  }
  /** Opens the wizard window and resolves once it has closed. */
  readonly showSetupWindow: () => Promise<void>
  readonly log: {
    info(message: string): void
    warn(message: string, error?: unknown): void
  }
}

/** The interface `setupModule.ts` default-exports a factory for. */
export interface SetupModule {
  shouldRun(): boolean
  run(): Promise<SetupOutcome>
}
