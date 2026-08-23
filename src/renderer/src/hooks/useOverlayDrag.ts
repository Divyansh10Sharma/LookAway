/**
 * Pointer-driven dragging for the overlay widget.
 *
 * `-webkit-app-region: drag` is not used: it swallows hover and pointer events
 * on everything inside the dragged region, which would cost the widget its
 * buttons, and it moves the window in the compositor's own coordinate space,
 * which drifts across monitors with different scale factors (SPEC.md §5).
 *
 * Instead the widget captures the pointer and reports absolute screen
 * coordinates to the main process, which is the only place that knows about
 * work areas, edges and displays. Moves are coalesced to one per animation
 * frame so a fast drag cannot flood the IPC channel.
 *
 * Anything inside an element marked `data-no-drag` starts no drag, so the
 * pause and skip buttons stay clickable.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { ipc } from '@renderer/lib/ipc'

/** Movement under this many pixels is a click, not a drag. */
const DRAG_THRESHOLD_PX = 4

interface DragOrigin {
  readonly pointerId: number
  /** Pointer position within the window, held constant for the whole drag. */
  readonly offsetX: number
  readonly offsetY: number
  readonly startScreenX: number
  readonly startScreenY: number
}

export interface OverlayDrag {
  readonly dragging: boolean
  readonly onPointerDown: (event: React.PointerEvent<HTMLElement>) => void
  /** True if the gesture that just ended moved far enough to be a drag. */
  readonly consumeWasDrag: () => boolean
}

export function useOverlayDrag(): OverlayDrag {
  const origin = useRef<DragOrigin | null>(null)
  const pending = useRef<{ x: number; y: number } | null>(null)
  const frame = useRef<number | null>(null)
  const moved = useRef(false)
  const [dragging, setDragging] = useState(false)

  const flush = useCallback(() => {
    frame.current = null
    const next = pending.current
    if (!next) return
    pending.current = null
    void ipc.window.setOverlayBounds(next.x, next.y, false)
  }, [])

  const schedule = useCallback(
    (x: number, y: number) => {
      pending.current = { x, y }
      if (frame.current !== null) return
      frame.current = requestAnimationFrame(flush)
    },
    [flush],
  )

  useEffect(() => {
    if (!dragging) return

    const handleMove = (event: PointerEvent): void => {
      const start = origin.current
      if (!start || event.pointerId !== start.pointerId) return

      const travelled =
        Math.abs(event.screenX - start.startScreenX) + Math.abs(event.screenY - start.startScreenY)
      if (travelled > DRAG_THRESHOLD_PX) moved.current = true

      schedule(event.screenX - start.offsetX, event.screenY - start.offsetY)
    }

    const finish = (event: PointerEvent): void => {
      const start = origin.current
      if (!start || event.pointerId !== start.pointerId) return

      if (frame.current !== null) {
        cancelAnimationFrame(frame.current)
        frame.current = null
      }
      pending.current = null

      // The commit pass is what snaps to an edge and remembers the position.
      void ipc.window.setOverlayBounds(
        event.screenX - start.offsetX,
        event.screenY - start.offsetY,
        true,
      )

      origin.current = null
      setDragging(false)
    }

    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)

    return () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
    }
  }, [dragging, schedule])

  const onPointerDown = useCallback((event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    if (event.target instanceof Element && event.target.closest('[data-no-drag]')) return

    // `window.screenX/Y` is the window's own position on the virtual desktop,
    // so the pointer's offset inside the window survives the window moving.
    origin.current = {
      pointerId: event.pointerId,
      offsetX: event.screenX - window.screenX,
      offsetY: event.screenY - window.screenY,
      startScreenX: event.screenX,
      startScreenY: event.screenY,
    }
    moved.current = false
    setDragging(true)
  }, [])

  const consumeWasDrag = useCallback(() => {
    const wasDrag = moved.current
    moved.current = false
    return wasDrag
  }, [])

  return { dragging, onPointerDown, consumeWasDrag }
}
