/**
 * The floating timer widget.
 *
 * Two size modes over the same state: `compact` is a 64px ring with the minutes
 * left inside it, `expanded` adds the exact countdown and inline controls. A
 * single click toggles between them; a double click walks the widget round the
 * corners; a right click opens the native context menu.
 *
 * The widget is dark in both themes — it floats over the user's work, where a
 * light surface would glare (SPEC.md §8).
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Coffee, Pause, Play, Settings, SkipForward } from 'lucide-react'
import { formatCountdown, formatMinutesRemaining } from '@shared/utils/format'
import type { TimerPhase } from '@shared/types/timer'
import { ipc } from '@renderer/lib/ipc'
import { cn } from '@renderer/lib/cn'
import { ringColor } from '@renderer/lib/accent'
import { ringTransitionMs } from '@renderer/lib/ringMotion'
import { useSettings } from '@renderer/hooks/useSettings'
import { useTimerState } from '@renderer/hooks/useTimerState'
import { useOverlayDrag } from '@renderer/hooks/useOverlayDrag'
import { useClickThrough } from '@renderer/hooks/useClickThrough'
import { ProgressRing } from './ProgressRing'

/** How long a single click waits to see whether a double click follows. */
const DOUBLE_CLICK_GRACE_MS = 220

/**
 * Whether the ring is counting at all. How *long* the sweep takes is decided by
 * `ringTransitionMs`, which animates short intervals and steps long ones — see
 * the note there for what that costs when it is got wrong.
 */
function isCounting(phase: TimerPhase): boolean {
  return phase === 'WORK' || phase === 'PRE_BREAK' || phase === 'BREAK'
}

function phaseLabel(phase: TimerPhase, remainingMs: number): string {
  switch (phase) {
    case 'IDLE':
      return 'Timer stopped'
    case 'WORK':
    case 'PRE_BREAK':
      return `Next break in ${formatCountdown(remainingMs)}`
    case 'BREAK':
      return `Break: ${formatCountdown(remainingMs)} left`
    case 'PAUSED':
      return 'Paused'
    case 'AUTO_PAUSED':
      return 'Paused automatically'
  }
}

export function OverlayApp(): React.JSX.Element | null {
  const settings = useSettings()
  const state = useTimerState()
  const drag = useOverlayDrag()

  const [hovered, setHovered] = useState(false)
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useClickThrough(settings?.overlay.clickThrough ?? false)

  useEffect(
    () => () => {
      if (clickTimer.current !== null) clearTimeout(clickTimer.current)
    },
    [],
  )

  const toggleSize = useCallback(() => {
    if (!settings) return
    void ipc.settings.set(
      'overlay.size',
      settings.overlay.size === 'compact' ? 'expanded' : 'compact',
    )
  }, [settings])

  const handleClick = useCallback(() => {
    // A click that ended a drag is not a click.
    if (drag.consumeWasDrag()) return
    if (clickTimer.current !== null) return
    clickTimer.current = setTimeout(() => {
      clickTimer.current = null
      toggleSize()
    }, DOUBLE_CLICK_GRACE_MS)
  }, [drag, toggleSize])

  const handleDoubleClick = useCallback(() => {
    if (clickTimer.current !== null) {
      clearTimeout(clickTimer.current)
      clickTimer.current = null
    }
    void ipc.window.cycleOverlayCorner()
  }, [])

  const handleContextMenu = useCallback((event: React.MouseEvent) => {
    event.preventDefault()
    void ipc.window.showOverlayMenu()
  }, [])

  if (!settings || !state) return null

  const { phase, remainingMs, totalMs } = state
  const expanded = settings.overlay.size === 'expanded'
  const paused = phase === 'PAUSED' || phase === 'AUTO_PAUSED'
  const fraction = totalMs > 0 ? remainingMs / totalMs : 0
  const color = ringColor(phase, settings.accent)

  return (
    <div
      className={cn(
        'flex h-screen w-screen items-center overflow-hidden select-none',
        'border border-white/10 bg-zinc-900/90 text-zinc-100 backdrop-blur-xl',
        'overlay-surface',
        expanded ? 'gap-2 rounded-[32px] px-2.5' : 'justify-center rounded-full',
        drag.dragging ? 'cursor-grabbing' : 'cursor-grab',
      )}
      style={{ opacity: hovered ? 1 : settings.overlay.opacity }}
      role="group"
      aria-label={phaseLabel(phase, remainingMs)}
      onPointerDown={drag.onPointerDown}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
    >
      <ProgressRing
        key={phase}
        fraction={fraction}
        color={color}
        diameter={expanded ? 36 : 56}
        thickness={expanded ? 3.5 : 4}
        transitionMs={ringTransitionMs(totalMs, isCounting(phase))}
        pulsing={phase === 'PRE_BREAK'}
      >
        {paused ? (
          <Pause className={cn(expanded ? 'h-3.5 w-3.5' : 'h-5 w-5', 'text-zinc-400')} />
        ) : phase === 'BREAK' ? (
          <Coffee className={cn(expanded ? 'h-3.5 w-3.5' : 'h-5 w-5')} style={{ color }} />
        ) : (
          <span
            className={cn(
              'font-semibold tabular-nums tracking-tight',
              expanded ? 'text-[11px]' : 'text-lg',
            )}
          >
            {formatMinutesRemaining(remainingMs)}
          </span>
        )}
      </ProgressRing>

      {expanded ? (
        <>
          <div className="min-w-0 flex-1">
            <div className="font-semibold tabular-nums tracking-tight text-[15px] leading-none">
              {formatCountdown(remainingMs)}
            </div>
            <div className="mt-1 truncate text-[10px] leading-none tracking-wide text-zinc-400 uppercase">
              {phase === 'BREAK' ? 'Look away' : paused ? 'Paused' : 'To break'}
            </div>
          </div>

          <div className="flex items-center gap-0.5" data-no-drag>
            <IconButton
              label={paused ? 'Resume the timer' : 'Pause the timer'}
              onClick={() => void ipc.timer.togglePause()}
            >
              {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            </IconButton>
            <IconButton
              label={phase === 'BREAK' ? 'Skip this break' : 'Skip the next break'}
              onClick={() => void ipc.timer.skipBreak()}
            >
              <SkipForward className="h-4 w-4" />
            </IconButton>
            <IconButton label="Open the dashboard" onClick={() => void ipc.window.openMain()}>
              <Settings className="h-4 w-4" />
            </IconButton>
          </div>
        </>
      ) : null}
    </div>
  )
}

interface IconButtonProps {
  readonly label: string
  readonly onClick: () => void
  readonly children: React.ReactNode
}

function IconButton({ label, onClick, children }: IconButtonProps): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'grid h-7 w-7 place-items-center rounded-lg text-zinc-400',
        'transition-colors duration-150 hover:bg-white/10 hover:text-zinc-100',
        'focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none',
      )}
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
    >
      {children}
    </button>
  )
}
