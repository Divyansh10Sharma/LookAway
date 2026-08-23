/**
 * Writing a setting from the UI.
 *
 * Every control writes through here so the pattern is identical everywhere: a
 * change goes straight to the main process, which validates it, persists it,
 * and broadcasts the result. The renderer holds no local copy to fall out of
 * step — `useSettings` picks up the broadcast a moment later.
 *
 * Sliders are the exception. Dragging one fires dozens of changes a second,
 * and each would be a disk write, so `Slider` holds its value locally while
 * the pointer is down and calls `write` once, on release.
 */

import { useCallback, useState } from 'react'
import { ipc } from '@renderer/lib/ipc'
import type { SettingsPath, SettingsValue } from '@shared/schema/paths'

export interface SettingWriter {
  write: <P extends SettingsPath>(path: P, value: SettingsValue<P>) => void
  /** The last write that was rejected, for an inline message. */
  readonly error: string | null
  readonly clearError: () => void
}

export function useSettingWriter(): SettingWriter {
  const [error, setError] = useState<string | null>(null)

  const write = useCallback(<P extends SettingsPath>(path: P, value: SettingsValue<P>): void => {
    void ipc.settings
      .set(path, value)
      .then(() => setError(null))
      .catch(() => setError(`That value could not be saved.`))
  }, [])

  return { write, error, clearError: useCallback(() => setError(null), []) }
}
