/**
 * The glasses reminder.
 *
 * Small, quiet, and gone in six seconds. It slides in from the right, shows a
 * thin line counting down its own remaining time, and pauses that countdown
 * while the pointer is on it — because a reminder you are in the middle of
 * reading should not vanish (SPEC.md §6).
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Glasses, Move, X } from 'lucide-react'
import type { ToastPayload } from '@shared/types/camera'
import { ipc } from '@renderer/lib/ipc'
import { cn } from '@renderer/lib/cn'
import { useSoundHost } from '@renderer/hooks/useSoundHost'

/** How often the progress line is redrawn. */
const TICK_MS = 50

export function ToastApp(): React.JSX.Element | null {
  const [payload, setPayload] = useState<ToastPayload | null>(null)
  const [remaining, setRemaining] = useState(0)
  const [hovered, setHovered] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const dismissed = useRef(false)

  useSoundHost()

  const close = useCallback(() => {
    if (dismissed.current) return
    dismissed.current = true
    setLeaving(true)
    // Let the exit animation finish before the window goes.
    setTimeout(() => void ipc.window.closeSelf(), 200)
  }, [])

  useEffect(() => {
    const unsubscribe = ipc.toast.onShow((next) => {
      dismissed.current = false
      setLeaving(false)
      setPayload(next)
      setRemaining(next.durationMs)
    })
    return unsubscribe
  }, [])

  useEffect(() => {
    if (!payload || hovered || leaving) return

    const handle = setInterval(() => {
      setRemaining((value) => {
        const next = value - TICK_MS
        if (next <= 0) {
          close()
          return 0
        }
        return next
      })
    }, TICK_MS)

    return () => clearInterval(handle)
  }, [payload, hovered, leaving, close])

  if (!payload) return null

  const progress = payload.durationMs > 0 ? remaining / payload.durationMs : 0

  return (
    <div
      className={cn(
        'toast-surface relative flex h-screen w-screen cursor-pointer items-center gap-3',
        'overflow-hidden rounded-2xl border border-white/10 bg-zinc-900/95 px-4',
        'text-zinc-100 backdrop-blur-xl select-none',
        leaving ? 'toast-out' : 'toast-in',
      )}
      role="alert"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onClick={() => {
        // A coach-mark is a hint, not a link: clicking it just dismisses it.
        if (payload.variant === 'reminder') void ipc.window.openMain()
        close()
      }}
    >
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10">
        {payload.variant === 'coach' ? (
          <Move className="h-5 w-5" aria-hidden />
        ) : (
          <Glasses className="h-5 w-5" aria-hidden />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold tracking-tight">{payload.title}</p>
        <p className="mt-0.5 truncate text-[12px] text-zinc-400">{payload.body}</p>
      </div>

      <div className="flex shrink-0 items-center gap-1" data-no-drag>
        {payload.variant === 'reminder' ? (
          <button
            type="button"
            className={cn(
              'rounded-lg px-2 py-1.5 text-[12px] text-zinc-300',
              'transition-colors duration-150 hover:bg-white/10 hover:text-zinc-100',
              'focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none',
            )}
            onClick={(event) => {
              event.stopPropagation()
              void ipc.glasses.snooze(payload.snoozeMinutes)
              close()
            }}
          >
            Snooze {payload.snoozeMinutes}m
          </button>
        ) : null}
        <button
          type="button"
          aria-label="Dismiss"
          className={cn(
            'grid h-7 w-7 place-items-center rounded-lg text-zinc-400',
            'transition-colors duration-150 hover:bg-white/10 hover:text-zinc-100',
            'focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none',
          )}
          onClick={(event) => {
            event.stopPropagation()
            close()
          }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <span
        className="absolute bottom-0 left-0 h-[2px] bg-[var(--accent,#3b82f6)]"
        style={{ width: `${Math.max(0, progress) * 100}%` }}
        aria-hidden
      />
    </div>
  )
}
