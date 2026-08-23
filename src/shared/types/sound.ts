/** The bundled notification sounds. Both live in `resources/sounds/`. */

export const SOUND_NAMES = ['chime', 'soft-ding'] as const
export type SoundName = (typeof SOUND_NAMES)[number]

export interface PlaySoundPayload {
  readonly sound: SoundName
  /** 0–1, already resolved from settings by the main process. */
  readonly volume: number
}
