/**
 * Live settings for a renderer surface.
 *
 * Loads once, then follows the `settings:changed` broadcast, so every window
 * reflects a change the moment it is made without polling or a restart.
 */

import { useEffect, useState } from 'react'
import { ipc } from '@renderer/lib/ipc'
import type { Settings } from '@shared/schema/settings'

export function useSettings(): Settings | null {
  const [settings, setSettings] = useState<Settings | null>(null)

  useEffect(() => {
    let cancelled = false

    void ipc.settings.getAll().then((loaded) => {
      if (!cancelled) setSettings(loaded)
    })

    const unsubscribe = ipc.settings.onChanged((next) => setSettings(next))

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  return settings
}
