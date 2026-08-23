/**
 * Live timer state for a renderer surface.
 *
 * Reads the current snapshot on mount, then follows the `timer:state`
 * broadcast. The main process emits at most once per displayed second, so this
 * hook re-renders about once a second — the smooth part of the animation is
 * CSS, not React.
 */

import { useEffect, useState } from 'react'
import { ipc } from '@renderer/lib/ipc'
import type { TimerSnapshot } from '@shared/types/timer'

export function useTimerState(): TimerSnapshot | null {
  const [state, setState] = useState<TimerSnapshot | null>(null)

  useEffect(() => {
    let cancelled = false

    void ipc.timer.getState().then((snapshot) => {
      if (!cancelled) setState(snapshot)
    })

    const unsubscribe = ipc.timer.onState((snapshot) => setState(snapshot))

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  return state
}
