/**
 * Makes a click-through overlay usable again on demand.
 *
 * When `overlay.clickThrough` is on, the main process calls
 * `setIgnoreMouseEvents(true, { forward: true })`. Forwarding is the important
 * half: clicks pass through to whatever is behind, but the renderer still
 * *sees* mouse-move events. That is enough to notice two things the spec asks
 * for — the pointer resting on the widget for a moment, and a move made with
 * Alt held — and ask the main process for hit-testing back.
 *
 * Alt is read off the mouse event rather than a key listener because a
 * click-through window never receives keyboard focus, so `keydown` would never
 * arrive.
 */

import { useEffect, useRef } from 'react'
import { OVERLAY_DWELL_MS } from '@shared/constants'
import { ipc } from '@renderer/lib/ipc'

export function useClickThrough(enabled: boolean): void {
  /** What the main process currently believes. Avoids repeat IPC on every move. */
  const ignoring = useRef(true)
  const dwellTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const clearDwell = (): void => {
      if (dwellTimer.current === null) return
      clearTimeout(dwellTimer.current)
      dwellTimer.current = null
    }

    if (!enabled) {
      clearDwell()
      ignoring.current = false
      return
    }

    ignoring.current = true

    const setIgnore = (next: boolean): void => {
      if (ignoring.current === next) return
      ignoring.current = next
      void ipc.window.setIgnoreMouseEvents(next)
    }

    const handleMove = (event: MouseEvent): void => {
      if (event.altKey) {
        clearDwell()
        setIgnore(false)
        return
      }

      if (!ignoring.current) return

      // Restart the dwell clock on every move: it should fire when the pointer
      // has come to rest, not merely because it crossed the widget.
      clearDwell()
      dwellTimer.current = setTimeout(() => setIgnore(false), OVERLAY_DWELL_MS)
    }

    const handleLeave = (): void => {
      clearDwell()
      setIgnore(true)
    }

    window.addEventListener('mousemove', handleMove)
    document.addEventListener('mouseleave', handleLeave)

    return () => {
      clearDwell()
      window.removeEventListener('mousemove', handleMove)
      document.removeEventListener('mouseleave', handleLeave)
      // Leave the window interactive; the service reapplies the setting.
      void ipc.window.setIgnoreMouseEvents(false)
    }
  }, [enabled])
}
