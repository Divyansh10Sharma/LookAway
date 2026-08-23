/**
 * The 20-20-20 cycle, as a finite state machine.
 *
 * Responsibility: own the current phase and its deadline, apply every input
 * that can change them — user actions, setting changes, idle, sleep, fullscreen
 * — and emit typed events describing what happened. It draws nothing and knows
 * about no window.
 *
 * Lifecycle: constructed after settings are available, `start()`ed when the app
 * decides the timer should run, `dispose()`d on quit.
 *
 * Time handling: the machine stores an absolute deadline and derives remaining
 * time from the clock on every read. A tick that fires late — because the
 * machine was busy, or the event loop was blocked — costs no accuracy, which a
 * counter of elapsed ticks would. The clock is injected so tests can drive it.
 */

import { MINUTE_MS, SECOND_MS, clamp } from '@shared/utils/time'
import { Emitter, type Unsubscribe } from '@shared/utils/emitter'
import { ElapsedAccumulator } from '@shared/utils/elapsed'
import type { TimerSettings } from '@shared/schema/settings'
import type {
  AutoPauseReason,
  BreakOutcome,
  PostponeMinutes,
  TimerPhase,
  TimerSnapshot,
} from '@shared/types/timer'
import { TIMER_TICK_MS } from '@shared/constants'
import { createLogger, type Logger } from '@main/app/logging'

export interface TimerEvents {
  /** The current state, emitted on every tick of a counting phase and on every transition. */
  state: TimerSnapshot
  /** A phase boundary was crossed. */
  phaseChange: { from: TimerPhase; to: TimerPhase; snapshot: TimerSnapshot }
  /** The break heads-up window opened. */
  preBreak: TimerSnapshot
  breakStarted: TimerSnapshot
  breakEnded: { outcome: BreakOutcome; snapshot: TimerSnapshot }
  /** The user was away long enough that the time counted as a break on its own. */
  naturalBreak: { awayMs: number; source: 'idle' | 'wake' }
}

/** Everything the machine needs from the outside world. */
export interface TimerDeps {
  /** Read fresh on every use, so a settings change takes effect without a restart. */
  readonly getSettings: () => TimerSettings
  /** Epoch milliseconds. Injected so tests can control time exactly. */
  readonly now?: () => number
  readonly setInterval?: (handler: () => void, ms: number) => ReturnType<typeof setInterval>
  readonly clearInterval?: (handle: ReturnType<typeof setInterval>) => void
  readonly logger?: Logger
}

/** Phases in which the timer is actively counting down. */
const COUNTING_PHASES: ReadonlySet<TimerPhase> = new Set<TimerPhase>(['WORK', 'PRE_BREAK', 'BREAK'])

/** Phases that count as the user being at their screen, working. */
const WORKING_PHASES: ReadonlySet<TimerPhase> = new Set<TimerPhase>(['WORK', 'PRE_BREAK'])

export class TimerService {
  private readonly events: Emitter<TimerEvents>
  private readonly log: Logger
  private readonly now: () => number
  private readonly schedule: (handler: () => void, ms: number) => ReturnType<typeof setInterval>
  private readonly unschedule: (handle: ReturnType<typeof setInterval>) => void

  private phase: TimerPhase = 'IDLE'
  private phaseTotalMs = 0
  private phaseEndsAt = 0

  /** Remaining time and phase remembered across a pause. */
  private pausedRemainingMs = 0
  private pausedPhase: TimerPhase | null = null
  private autoPauseReason: AutoPauseReason | null = null

  private postponesUsed = 0
  /** Set by `skipBreak()` during WORK: the break is skipped when it comes due. */
  private skipNextBreak = false

  private suspendedAt: number | null = null
  /** True while the current idle episode has already been counted as a break. */
  private idleEpisodeHandled = false
  private fullscreenActive = false

  /** Screen time accrued while working, drained by StatsService. */
  private readonly screenTime: ElapsedAccumulator

  private ticker: ReturnType<typeof setInterval> | null = null
  private lastEmittedSecond = -1
  private settingsSnapshot: TimerSettings

  constructor(private readonly deps: TimerDeps) {
    this.log = deps.logger ?? createLogger('timer')
    this.now = deps.now ?? Date.now
    this.schedule = deps.setInterval ?? ((handler, ms) => setInterval(handler, ms))
    this.unschedule = deps.clearInterval ?? ((handle) => clearInterval(handle))
    this.events = new Emitter<TimerEvents>((event, error) => {
      this.log.error(`A ${event} listener threw.`, error)
    })
    this.settingsSnapshot = { ...deps.getSettings() }
    this.screenTime = new ElapsedAccumulator(this.now)
  }

  // ---------------------------------------------------------------- reading

  getSnapshot(): TimerSnapshot {
    const counting = COUNTING_PHASES.has(this.phase)
    const paused = this.phase === 'PAUSED' || this.phase === 'AUTO_PAUSED'

    const totalMs = this.phaseTotalMs
    const remainingMs = counting ? this.remainingMs() : paused ? this.pausedRemainingMs : 0

    return {
      phase: this.phase,
      remainingMs,
      totalMs,
      progress: totalMs > 0 ? clamp(1 - remainingMs / totalMs, 0, 1) : 0,
      resumePhase: this.pausedPhase,
      autoPauseReason: this.autoPauseReason,
      postponesUsed: this.postponesUsed,
      canPostpone: this.postponesUsed < this.settings().maxPostpones,
      endsAt: counting ? this.phaseEndsAt : null,
    }
  }

  /**
   * Screen time accumulated since the last call, in milliseconds. Reading it
   * clears the accumulator, so `StatsService` can poll without double-counting.
   */
  takeWorkTimeDelta(): number {
    return this.screenTime.take()
  }

  on<E extends keyof TimerEvents>(
    event: E,
    listener: (payload: TimerEvents[E]) => void,
  ): Unsubscribe {
    return this.events.on(event, listener)
  }

  // ------------------------------------------------------------ user inputs

  /** Starts a fresh work interval. A no-op if the timer is already running. */
  start(): void {
    if (this.phase !== 'IDLE') return
    this.postponesUsed = 0
    this.skipNextBreak = false
    this.beginWork(this.workMs())
    this.startTicking()
  }

  /** Stops the machine and returns it to `IDLE`. */
  stop(): void {
    this.stopTicking()
    this.transitionTo('IDLE', 0, 0)
  }

  pause(): void {
    if (!COUNTING_PHASES.has(this.phase)) return
    this.enterPause('PAUSED', null)
  }

  /**
   * Resumes from either kind of pause. Resuming out of an automatic pause is
   * allowed: the user overriding the machine should always win.
   */
  resume(): void {
    if (this.phase !== 'PAUSED' && this.phase !== 'AUTO_PAUSED') return

    const target = this.pausedPhase ?? 'WORK'
    const remaining = this.pausedRemainingMs

    this.autoPauseReason = null
    this.suspendedAt = null
    this.pausedPhase = null

    this.transitionTo(target, this.phaseTotalMs, remaining)
    this.startTicking()
  }

  togglePause(): void {
    if (COUNTING_PHASES.has(this.phase)) this.pause()
    else if (this.phase === 'PAUSED' || this.phase === 'AUTO_PAUSED') this.resume()
    else if (this.phase === 'IDLE') this.start()
  }

  /** Starts a break right now, from any phase including `IDLE`. */
  breakNow(): void {
    if (this.phase === 'BREAK') return
    this.beginBreak()
  }

  /**
   * Skips a break.
   *
   * During a break or its heads-up window the break ends immediately. During
   * work it arms a flag, so the break that is coming is skipped when it falls
   * due — which is what "skip next break" means in the tray menu.
   */
  skipBreak(): void {
    if (this.phase === 'BREAK' || this.phase === 'PRE_BREAK') {
      this.endBreak('skipped')
      return
    }
    if (this.phase === 'WORK') {
      this.skipNextBreak = true
      this.emitState(true)
    }
  }

  /** True when a break is armed to be skipped on arrival. */
  isSkipArmed(): boolean {
    return this.skipNextBreak
  }

  /**
   * Puts the break off by `minutes`. Returns false when the consecutive
   * postpone cap has been reached, so the caller can explain why.
   */
  postpone(minutes: PostponeMinutes): boolean {
    if (this.phase !== 'PRE_BREAK' && this.phase !== 'BREAK') return false
    if (this.postponesUsed >= this.settings().maxPostpones) return false

    this.postponesUsed += 1
    this.log.info(`Break postponed by ${minutes}m (${this.postponesUsed} in a row)`)
    this.beginWork(minutes * MINUTE_MS)
    this.startTicking()
    return true
  }

  // ---------------------------------------------------------- system inputs

  /** The machine is going to sleep, or the screen has locked. */
  notifySuspend(reason: Extract<AutoPauseReason, 'suspend' | 'lock'>): void {
    this.suspendedAt = this.now()
    if (!COUNTING_PHASES.has(this.phase)) return
    this.enterPause('AUTO_PAUSED', reason)
    this.log.info(`Auto-paused: ${reason}`)
  }

  /**
   * The machine woke, or the screen unlocked.
   *
   * A short absence just resumes. An absence longer than the work time that was
   * left means the user has already had their break, so `timer.onWakeBehavior`
   * decides what happens — and the absence is logged as a natural break if it
   * was long enough to be one.
   */
  notifyResume(): void {
    const suspendedAt = this.suspendedAt
    this.suspendedAt = null

    if (this.phase !== 'AUTO_PAUSED') return
    if (this.autoPauseReason !== 'suspend' && this.autoPauseReason !== 'lock') return

    const awayMs = suspendedAt === null ? 0 : Math.max(0, this.now() - suspendedAt)
    const wasWorking = this.pausedPhase === null || WORKING_PHASES.has(this.pausedPhase)
    const sleptPastTheBreak = awayMs >= this.pausedRemainingMs

    this.log.info(`Resumed after ${Math.round(awayMs / SECOND_MS)}s away`)

    if (awayMs >= this.settings().idleResetSeconds * SECOND_MS) {
      this.events.emit('naturalBreak', { awayMs, source: 'wake' })
    }

    // A nap shorter than the work that was left changes nothing: pick up where
    // the timer left off. So does waking mid-break.
    if (!wasWorking || !sleptPastTheBreak || this.settings().onWakeBehavior === 'resume') {
      this.resume()
      return
    }

    this.autoPauseReason = null
    this.pausedPhase = null

    if (this.settings().onWakeBehavior === 'breakNow') {
      this.beginBreak()
      return
    }

    this.postponesUsed = 0
    this.beginWork(this.workMs())
    this.startTicking()
  }

  /**
   * The current system idle time, polled by `IdleService`.
   *
   * Crossing `idleResetSeconds` while working means the user got up: the time
   * away counts as a break and the work interval starts over. This is the
   * detail that stops the app nagging someone who just came back from lunch, so
   * it fires once per idle episode and rearms only when the user returns.
   */
  notifyIdle(idleMs: number): void {
    const threshold = this.settings().idleResetSeconds * SECOND_MS

    if (idleMs < threshold) {
      this.idleEpisodeHandled = false
      return
    }

    if (this.idleEpisodeHandled) return
    if (!WORKING_PHASES.has(this.phase)) return

    this.idleEpisodeHandled = true
    this.log.info(`Away for ${Math.round(idleMs / SECOND_MS)}s; counting it as a break`)
    this.events.emit('naturalBreak', { awayMs: idleMs, source: 'idle' })

    this.postponesUsed = 0
    this.skipNextBreak = false
    this.beginWork(this.workMs())
  }

  /** A fullscreen app appeared or went away. */
  notifyFullscreen(active: boolean): void {
    if (active === this.fullscreenActive) return
    this.fullscreenActive = active

    // Releasing the guard is never gated on the setting. If it were, turning
    // `pauseOnFullscreen` off while the guard was applied would strand the
    // timer in AUTO_PAUSED with nothing left to release it.
    if (!active) {
      this.releaseFullscreenPause()
      return
    }

    if (!this.settings().pauseOnFullscreen) return
    if (!COUNTING_PHASES.has(this.phase)) return

    this.enterPause('AUTO_PAUSED', 'fullscreen')
    this.log.info('Auto-paused: a fullscreen app is in the foreground')
  }

  /** Resumes if, and only if, the current pause is the fullscreen guard's. */
  private releaseFullscreenPause(): void {
    if (this.phase !== 'AUTO_PAUSED') return
    if (this.autoPauseReason !== 'fullscreen') return
    this.resume()
  }

  /**
   * Timer settings changed.
   *
   * Changing the length of the interval you are currently in restarts that
   * interval. Scaling the remaining time instead would let a small edit fire a
   * break instantly, and every eye-care app the author has used restarts too —
   * it is the behaviour people expect from dragging the slider.
   */
  notifySettingsChanged(): void {
    const previous = this.settingsSnapshot
    const next = this.deps.getSettings()
    // Copied by value: the provider may hand back the same live object each time.
    this.settingsSnapshot = { ...next }

    if (WORKING_PHASES.has(this.phase) && next.workMinutes !== previous.workMinutes) {
      this.beginWork(this.workMs())
      return
    }

    if (this.phase === 'BREAK' && next.breakSeconds !== previous.breakSeconds) {
      this.beginBreak()
      return
    }

    // Switching the guard off should let the timer go immediately, rather than
    // waiting for the watcher's next poll to notice.
    if (previous.pauseOnFullscreen && !next.pauseOnFullscreen) {
      this.releaseFullscreenPause()
    }

    // A change to the heads-up window can move the PRE_BREAK boundary either way.
    if (WORKING_PHASES.has(this.phase)) this.evaluateWorkBoundary()

    this.emitState(true)
  }

  // ------------------------------------------------------------------- tick

  /**
   * Advances the machine. Driven by the internal interval in production and
   * called directly by tests, which is why it is public.
   */
  tick(): void {
    if (!COUNTING_PHASES.has(this.phase)) return

    const remaining = this.remainingMs()

    if (this.phase === 'BREAK') {
      if (remaining <= 0) this.endBreak('completed')
      else this.emitState(false)
      return
    }

    if (remaining <= 0) {
      if (this.skipNextBreak) {
        this.skipNextBreak = false
        this.log.info('Break skipped before it started')
        this.events.emit('breakEnded', { outcome: 'skipped', snapshot: this.getSnapshot() })
        this.postponesUsed = 0
        this.beginWork(this.workMs())
        return
      }
      this.beginBreak()
      return
    }

    this.evaluateWorkBoundary()
    this.emitState(false)
  }

  dispose(): void {
    this.stopTicking()
    this.events.removeAll()
  }

  // --------------------------------------------------------------- internals

  private settings(): TimerSettings {
    return this.deps.getSettings()
  }

  private workMs(): number {
    return this.settings().workMinutes * MINUTE_MS
  }

  private breakMs(): number {
    return this.settings().breakSeconds * SECOND_MS
  }

  private remainingMs(): number {
    // Clamped because a system clock adjustment can push the deadline out of
    // range in either direction mid-interval.
    return clamp(this.phaseEndsAt - this.now(), 0, this.phaseTotalMs)
  }

  /** Enters WORK (or PRE_BREAK, if the heads-up window already applies). */
  private beginWork(durationMs: number): void {
    this.transitionTo('WORK', durationMs, durationMs)
    this.evaluateWorkBoundary()
  }

  private beginBreak(): void {
    const duration = this.breakMs()
    this.skipNextBreak = false
    this.transitionTo('BREAK', duration, duration)
    this.events.emit('breakStarted', this.getSnapshot())
    this.startTicking()
  }

  private endBreak(outcome: Extract<BreakOutcome, 'completed' | 'skipped'>): void {
    this.log.info(`Break ${outcome}`)
    this.events.emit('breakEnded', { outcome, snapshot: this.getSnapshot() })
    this.postponesUsed = 0
    this.beginWork(this.workMs())
    this.startTicking()
  }

  /** Moves in and out of PRE_BREAK as the work deadline approaches. */
  private evaluateWorkBoundary(): void {
    if (!WORKING_PHASES.has(this.phase)) return

    const warningMs = this.settings().preBreakWarningSeconds * SECOND_MS
    const remaining = this.remainingMs()

    if (this.phase === 'WORK' && warningMs > 0 && remaining <= warningMs) {
      this.setPhase('PRE_BREAK')
      this.events.emit('preBreak', this.getSnapshot())
      this.emitState(true)
      return
    }

    if (this.phase === 'PRE_BREAK' && remaining > warningMs) {
      this.setPhase('WORK')
      this.emitState(true)
    }
  }

  private enterPause(
    phase: Extract<TimerPhase, 'PAUSED' | 'AUTO_PAUSED'>,
    reason: AutoPauseReason | null,
  ): void {
    this.pausedRemainingMs = this.remainingMs()
    this.pausedPhase = this.phase
    this.autoPauseReason = reason
    this.stopTicking()
    this.setPhase(phase)
    this.emitState(true)
  }

  /**
   * Moves to `phase` with a fresh deadline. The single place the phase, its
   * total and its deadline all change together.
   */
  private transitionTo(phase: TimerPhase, totalMs: number, remainingMs: number): void {
    this.phaseTotalMs = totalMs
    this.phaseEndsAt = this.now() + remainingMs
    this.setPhase(phase)
    this.emitState(true)
  }

  /**
   * The single place `phase` changes.
   *
   * Announcing the transition here rather than in `transitionTo` matters: the
   * two paths that move between phases without resetting a deadline — pausing,
   * and crossing the PRE_BREAK boundary — would otherwise change phase without
   * ever emitting `phaseChange`. Callers must have the deadline and the paused
   * remaining time in place before calling this, because the event carries a
   * snapshot.
   */
  private setPhase(phase: TimerPhase): void {
    const from = this.phase
    if (from === phase) return

    this.phase = phase
    if (WORKING_PHASES.has(phase)) this.screenTime.start()
    else this.screenTime.stop()

    this.events.emit('phaseChange', { from, to: phase, snapshot: this.getSnapshot() })
  }

  /**
   * Emits the current state. Ticks emit only when the displayed second has
   * actually changed, which holds the broadcast rate to the UI's needs rather
   * than the tick rate.
   */
  private emitState(force: boolean): void {
    const snapshot = this.getSnapshot()
    const second = Math.ceil(snapshot.remainingMs / SECOND_MS)

    if (!force && second === this.lastEmittedSecond) return

    this.lastEmittedSecond = second
    this.events.emit('state', snapshot)
  }

  private startTicking(): void {
    if (this.ticker !== null) return
    this.ticker = this.schedule(() => this.tick(), TIMER_TICK_MS)
  }

  private stopTicking(): void {
    if (this.ticker === null) return
    this.unschedule(this.ticker)
    this.ticker = null
  }
}
