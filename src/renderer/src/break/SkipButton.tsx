/**
 * Skipping takes deliberate effort.
 *
 * A single reflexive click must not dismiss a break — that is how a break
 * reminder becomes something you swat away without noticing. Holding the
 * button for 600ms works, and so does clicking it twice; either way the user
 * has to mean it. The fill shows the hold progressing so nothing feels stuck.
 *
 * It is styled as a quiet tertiary control on purpose. It is always available
 * (except in strict mode) but it should never be the obvious thing to press.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { cn } from '@renderer/lib/cn'

const HOLD_MS = 600
/** How long a first click stays "armed" waiting for the second. */
const ARM_WINDOW_MS = 2000

export interface SkipButtonProps {
  readonly onSkip: () => void
  readonly label?: string
}

export function SkipButton({ onSkip, label = 'Skip' }: SkipButtonProps): React.JSX.Element {
  const [holding, setHolding] = useState(false)
  const [armed, setArmed] = useState(false)
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const completed = useRef(false)

  const clearTimers = useCallback(() => {
    if (holdTimer.current !== null) clearTimeout(holdTimer.current)
    if (armTimer.current !== null) clearTimeout(armTimer.current)
    holdTimer.current = null
    armTimer.current = null
  }, [])

  useEffect(() => clearTimers, [clearTimers])

  const beginHold = useCallback(() => {
    completed.current = false
    setHolding(true)
    holdTimer.current = setTimeout(() => {
      completed.current = true
      setHolding(false)
      onSkip()
    }, HOLD_MS)
  }, [onSkip])

  const endHold = useCallback(() => {
    if (holdTimer.current !== null) {
      clearTimeout(holdTimer.current)
      holdTimer.current = null
    }
    setHolding(false)

    // The hold already fired; this pointer-up is just the tail of it.
    if (completed.current) {
      completed.current = false
      return
    }

    if (armed) {
      setArmed(false)
      onSkip()
      return
    }

    setArmed(true)
    armTimer.current = setTimeout(() => setArmed(false), ARM_WINDOW_MS)
  }, [armed, onSkip])

  return (
    <button
      type="button"
      className={cn(
        'relative overflow-hidden rounded-xl border border-white/10 px-5 py-2.5',
        'text-sm text-zinc-400 transition-colors duration-150',
        'hover:border-white/20 hover:text-zinc-100',
        'focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none',
        armed && 'border-white/25 text-zinc-100',
      )}
      onPointerDown={beginHold}
      onPointerUp={endHold}
      onPointerLeave={() => {
        if (holdTimer.current === null) return
        clearTimeout(holdTimer.current)
        holdTimer.current = null
        setHolding(false)
      }}
    >
      <span
        className="absolute inset-y-0 left-0 bg-white/10"
        style={{
          width: holding ? '100%' : '0%',
          transition: holding ? `width ${HOLD_MS}ms linear` : 'width 150ms ease-out',
        }}
        aria-hidden="true"
      />
      <span className="relative">{armed ? 'Click again to skip' : label}</span>
    </button>
  )
}
