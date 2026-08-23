/**
 * The break screen.
 *
 * One of these fills the work area of every display for the length of a break.
 * It has one job: make looking away from the screen the easy thing to do. So
 * the countdown is large and calm, the pacing animation gives the eye somewhere
 * undemanding to rest, and the controls that end the break early are quiet but
 * always there.
 *
 * The exception is strict mode, where the skip button is hidden — but even
 * then the screen states its own escape hatch, because trapping someone in
 * front of their machine is never the right answer.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { formatCountdown } from '@shared/utils/format'
import type { BreakOutcome } from '@shared/types/timer'
import { ipc } from '@renderer/lib/ipc'
import { cn } from '@renderer/lib/cn'
import { ACCENT_HEX } from '@renderer/lib/accent'
import { useSettings } from '@renderer/hooks/useSettings'
import { useTimerState } from '@renderer/hooks/useTimerState'
import { useSoundHost } from '@renderer/hooks/useSoundHost'
import { BreathingCircle } from './BreathingCircle'
import { SkipButton } from './SkipButton'
import { pickTip } from './tips'

/** Presses of Esc needed to leave a strict-mode break early. */
const STRICT_ESCAPE_PRESSES = 3
/** How long those presses have to arrive within. */
const STRICT_ESCAPE_WINDOW_MS = 1500

export function BreakApp(): React.JSX.Element | null {
  const settings = useSettings()
  const state = useTimerState()
  const [ended, setEnded] = useState<BreakOutcome | null>(null)
  const [postponeRefused, setPostponeRefused] = useState(false)

  useSoundHost()

  // Chosen once per mount: the break screen is created fresh for each break.
  const tip = useMemo(() => pickTip(), [])

  const strictMode = settings?.timer.strictMode ?? false
  const canPostpone = state?.canPostpone ?? false

  const skip = useCallback(() => {
    void ipc.timer.skipBreak()
  }, [])

  const postpone = useCallback(() => {
    void ipc.timer.postpone(5).then((result) => {
      if (!result.accepted) setPostponeRefused(true)
    })
  }, [])

  useEffect(() => {
    const unsubscribe = ipc.timer.onBreakEnded(({ outcome }) => setEnded(outcome))
    return unsubscribe
  }, [])

  useEffect(() => {
    let escapePresses = 0
    let escapeTimer: ReturnType<typeof setTimeout> | null = null

    const resetEscapes = (): void => {
      escapePresses = 0
      escapeTimer = null
    }

    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()

        if (!strictMode) {
          skip()
          return
        }

        escapePresses += 1
        if (escapeTimer !== null) clearTimeout(escapeTimer)
        escapeTimer = setTimeout(resetEscapes, STRICT_ESCAPE_WINDOW_MS)

        if (escapePresses >= STRICT_ESCAPE_PRESSES) {
          resetEscapes()
          skip()
        }
        return
      }

      if (event.key === ' ' || event.code === 'Space') {
        event.preventDefault()
        if (!strictMode && canPostpone) postpone()
      }
    }

    window.addEventListener('keydown', handleKey)
    return () => {
      if (escapeTimer !== null) clearTimeout(escapeTimer)
      window.removeEventListener('keydown', handleKey)
    }
  }, [strictMode, canPostpone, skip, postpone])

  if (!settings || !state) return null

  const accent = ACCENT_HEX[settings.accent]
  const remainingMs = state.phase === 'BREAK' ? state.remainingMs : 0

  return (
    <main
      className={cn(
        'break-backdrop relative grid h-screen w-screen place-items-center overflow-hidden',
        'text-zinc-100 select-none',
      )}
      role="dialog"
      aria-modal="true"
      aria-label="Time to look away"
    >
      {ended ? (
        <div className="break-confirmation text-center">
          <p className="text-3xl font-semibold tracking-tight">Nice — back to it</p>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-10 px-8 text-center">
          <BreathingCircle color={accent} size={320}>
            <div className="flex flex-col items-center gap-1">
              <span className="text-6xl font-semibold tabular-nums tracking-tight" aria-live="off">
                {formatCountdown(remainingMs)}
              </span>
              <span className="text-xs tracking-[0.2em] text-zinc-400 uppercase">remaining</span>
            </div>
          </BreathingCircle>

          <div className="flex max-w-xl flex-col items-center gap-3">
            <h1 className="text-4xl font-semibold tracking-tight">Look 20 feet away</h1>
            <p className="text-base leading-relaxed text-zinc-400">{tip}</p>
          </div>

          <div className="flex flex-col items-center gap-4">
            <div className="flex items-center gap-3">
              {strictMode ? null : <SkipButton onSkip={skip} />}
              <button
                type="button"
                disabled={!canPostpone || strictMode}
                onClick={postpone}
                title={
                  canPostpone
                    ? 'Push this break back by five minutes'
                    : 'You have postponed this break as many times as your settings allow'
                }
                className={cn(
                  'rounded-xl border border-white/10 px-5 py-2.5 text-sm',
                  'transition-colors duration-150',
                  'focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none',
                  canPostpone && !strictMode
                    ? 'text-zinc-300 hover:border-white/20 hover:text-zinc-100'
                    : 'cursor-not-allowed text-zinc-600',
                )}
              >
                Postpone 5 min
              </button>
            </div>

            <p className="text-xs text-zinc-500">
              {strictMode
                ? 'Strict mode is on. Press Esc three times to leave early.'
                : 'Esc to skip · Space to postpone'}
            </p>

            {postponeRefused ? (
              <p className="text-xs text-amber-400/90" role="status">
                That is the last postpone for this break. Twenty seconds — your eyes will thank you.
              </p>
            ) : null}
          </div>
        </div>
      )}
    </main>
  )
}
