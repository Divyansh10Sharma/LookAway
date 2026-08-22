/** The timer domain, shared between the state machine and every UI surface. */

export type TimerPhase = 'IDLE' | 'WORK' | 'PRE_BREAK' | 'BREAK' | 'PAUSED' | 'AUTO_PAUSED'

/** Why the timer paused itself, so the UI can explain it rather than just stopping. */
export type AutoPauseReason = 'idle' | 'fullscreen' | 'suspend' | 'lock'

/** How a break ended, for the stats log. */
export type BreakOutcome = 'completed' | 'skipped' | 'natural'

/**
 * The timer state as broadcast to renderers. Everything the UI needs to draw a
 * frame, and nothing it does not.
 */
export interface TimerSnapshot {
  readonly phase: TimerPhase
  /** Milliseconds left in the current phase. Zero outside a counting phase. */
  readonly remainingMs: number
  /** Total length of the current phase, for progress rings. */
  readonly totalMs: number
  /** 0–1 through the current phase. */
  readonly progress: number
  /** Phase the timer will return to when resumed. Null unless paused. */
  readonly resumePhase: TimerPhase | null
  readonly autoPauseReason: AutoPauseReason | null
  /** Consecutive postpones used against the current break. */
  readonly postponesUsed: number
  /** False once `maxPostpones` is reached. */
  readonly canPostpone: boolean
  /** Wall-clock epoch ms at which the current phase ends. Null when not counting. */
  readonly endsAt: number | null
}

export const POSTPONE_OPTIONS = [2, 5, 10] as const
export type PostponeMinutes = (typeof POSTPONE_OPTIONS)[number]
