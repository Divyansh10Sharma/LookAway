/** Global shortcut state, shared with the dashboard so it can explain failures. */

import type { ShortcutSettings } from '../schema/settings'

export type ShortcutAction = keyof ShortcutSettings

/** Why a shortcut is not currently working, if it is not. */
export type ShortcutProblem = 'taken-by-another-app' | 'duplicate' | 'invalid' | null

export interface ShortcutStatus {
  readonly action: ShortcutAction
  readonly accelerator: string
  readonly registered: boolean
  readonly problem: ShortcutProblem
}
