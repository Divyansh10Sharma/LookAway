/**
 * Decides when to look, what to make of the answer, and whether to say
 * anything about it.
 *
 * Responsibility: the schedule, the suppression rules, the smoothing across
 * checks, and the rate limit on reminders. The capture itself belongs to the
 * hidden camera window; the maths belongs to `src/vision`. This is the part
 * that decides whether any of it should happen at all.
 *
 * Lifecycle: created during bootstrap, starts and stops with the
 * `glasses.enabled` setting, disposed on quit.
 *
 * Nearly every rule here exists to avoid nagging someone who does not deserve
 * it. A check is skipped during a break, while the timer is paused, and while
 * the user is away. A verdict is only acted on after two checks agree. A
 * reminder is rate-limited, and three ignored ones buy half an hour of silence.
 */

import { randomUUID } from 'node:crypto'
import { GLASSES_SNOOZE_MINUTES } from '@shared/constants'
import { MINUTE_MS, SECOND_MS } from '@shared/utils/time'
import type {
  CalibrationOutcome,
  CalibrationProgress,
  GlassesResult,
  GlassesStatus,
  GlassesUnavailableReason,
} from '@shared/types/glasses'
import type { CaptureReport, CaptureRequest } from '@shared/types/camera'
import type { TimerPhase } from '@shared/types/timer'
import {
  CALIBRATION_TARGET_PER_CLASS,
  fitCalibration,
  type CalibrationModel,
} from '@vision/calibration'
import type { FeatureVector } from '@vision/features'
import type { SettingsService } from '@main/services/SettingsService'
import type { TimerService } from '@main/services/TimerService'
import { createLogger, type Logger } from '@main/app/logging'

/** How far either side of the interval a check may drift. */
const JITTER_MS = 10 * SECOND_MS
/** How often the scheduler wakes to see whether a check is due. */
const TICK_MS = 5 * SECOND_MS
/** A capture that has not reported back by now is assumed lost. */
const CAPTURE_TIMEOUT_MS = 15 * SECOND_MS
/** Consecutive ignored reminders before the app gives up for a while. */
const IGNORED_TOASTS_BEFORE_SNOOZE = 3
/** Checks that must agree before the reported state changes. */
const AGREEING_CHECKS = 2
/** A single check this confident is enough on its own. */
const DECISIVE_CONFIDENCE = 0.85

/** Where a capture request is sent, and how a reminder is raised. */
export interface GlassesServiceDeps {
  readonly settings: SettingsService
  readonly timer: TimerService
  /** Sends a capture request to the camera window. False if there is none. */
  readonly requestCapture: (request: CaptureRequest) => boolean
  /** Raises the reminder toast. */
  readonly notify: () => void
  /** Called whenever the status changes, so the dashboard can follow it. */
  readonly onStatusChange: (status: GlassesStatus) => void
  readonly onResult: (result: GlassesResult) => void
  /** Records the check against the glasses-compliance statistic. */
  readonly recordCheck?: (result: GlassesResult) => void
  readonly logger?: Logger
  readonly now?: () => number
  readonly random?: () => number
  readonly setInterval?: (handler: () => void, ms: number) => ReturnType<typeof setInterval>
  readonly clearInterval?: (handle: ReturnType<typeof setInterval>) => void
}

/** A calibration session in progress. */
interface CalibrationSession {
  readonly wearing: FeatureVector[]
  readonly notWearing: FeatureVector[]
}

export class GlassesService {
  private readonly log: Logger
  private readonly now: () => number
  private readonly random: () => number
  private readonly schedule: (handler: () => void, ms: number) => ReturnType<typeof setInterval>
  private readonly unschedule: (handle: ReturnType<typeof setInterval>) => void

  private ticker: ReturnType<typeof setInterval> | null = null
  private nextCheckAt: number | null = null

  /** The capture we are waiting on, if any. */
  private inFlight: { requestId: string; startedAt: number; mode: 'detect' | 'sample' } | null =
    null
  /** Resolves `runCheckNow` and `submitSample` when the report arrives. */
  private pending: ((report: CaptureReport) => void) | null = null

  private lastResult: GlassesResult | null = null
  private lastCheckedAt: number | null = null
  private reason: GlassesUnavailableReason | null = null
  private snoozedUntil: number | null = null
  private lastToastAt: number | null = null
  private consecutiveIgnoredToasts = 0

  /** The last verdict that was acted on, and how many checks have agreed since. */
  private reportedWearing: boolean | null = null
  private pendingVerdict: { wearing: boolean; count: number } | null = null

  private calibration: CalibrationSession | null = null

  constructor(private readonly deps: GlassesServiceDeps) {
    this.log = deps.logger ?? createLogger('glasses')
    this.now = deps.now ?? Date.now
    this.random = deps.random ?? Math.random
    this.schedule = deps.setInterval ?? ((handler, ms) => setInterval(handler, ms))
    this.unschedule = deps.clearInterval ?? ((handle) => clearInterval(handle))
  }

  // ------------------------------------------------------------- lifecycle

  /** Brings the scheduler into line with `glasses.enabled`. */
  sync(): void {
    if (this.deps.settings.get('glasses.enabled')) this.start()
    else this.stop()
  }

  start(): void {
    if (this.ticker !== null) return
    this.reason = null
    this.scheduleNext()
    this.ticker = this.schedule(() => this.tick(), TICK_MS)
    this.log.info(`Glasses checks every ${this.deps.settings.get('glasses.intervalMinutes')} min`)
    this.emitStatus()
  }

  stop(): void {
    if (this.ticker !== null) {
      this.unschedule(this.ticker)
      this.ticker = null
    }
    this.nextCheckAt = null
    this.inFlight = null
    this.pending = null
    this.reason = this.deps.settings.get('glasses.enabled') ? this.reason : 'disabled'
    this.emitStatus()
  }

  dispose(): void {
    this.stop()
    this.calibration = null
  }

  // ---------------------------------------------------------------- status

  getStatus(): GlassesStatus {
    const enabled = this.deps.settings.get('glasses.enabled')
    return {
      kind: this.statusKind(enabled),
      enabled,
      nextCheckAt: this.nextCheckAt,
      lastResult: this.lastResult,
      lastCheckedAt: this.lastCheckedAt,
      reason: this.reason,
      snoozedUntil: this.snoozedUntil,
      consecutiveIgnoredToasts: this.consecutiveIgnoredToasts,
    }
  }

  private statusKind(enabled: boolean): GlassesStatus['kind'] {
    if (!enabled) return 'idle'
    if (this.reason) return 'unavailable'
    if (this.inFlight) return 'checking'
    if (this.snoozedUntil !== null && this.snoozedUntil > this.now()) return 'snoozed'
    return this.lastResult ? 'ok' : 'idle'
  }

  /** Suppresses checks for a while. Does not touch the break timer. */
  snooze(minutes = GLASSES_SNOOZE_MINUTES): GlassesStatus {
    this.snoozedUntil = this.now() + minutes * MINUTE_MS
    this.consecutiveIgnoredToasts = 0
    this.log.info(`Glasses checks snoozed for ${minutes} min`)
    this.emitStatus()
    return this.getStatus()
  }

  /** The user engaged with a reminder, so it was not ignored. */
  acknowledgeToast(): void {
    this.consecutiveIgnoredToasts = 0
    this.emitStatus()
  }

  // ----------------------------------------------------------------- checks

  /**
   * Whether a check may run right now.
   *
   * A deferred check is not dropped — the next eligible tick picks it up, which
   * is why `nextCheckAt` is left in the past rather than pushed forward.
   */
  private canCheckNow(): { ok: true } | { ok: false; why: string } {
    const phase: TimerPhase = this.deps.timer.getSnapshot().phase

    // The user is deliberately looking away from the screen.
    if (phase === 'BREAK') return { ok: false, why: 'a break is running' }
    if (phase === 'PAUSED' || phase === 'AUTO_PAUSED')
      return { ok: false, why: 'the timer is paused' }
    if (this.snoozedUntil !== null && this.snoozedUntil > this.now()) {
      return { ok: false, why: 'checks are snoozed' }
    }
    if (this.inFlight) return { ok: false, why: 'a check is already running' }
    if (this.calibration) return { ok: false, why: 'calibration is in progress' }
    return { ok: true }
  }

  private tick(): void {
    this.expireStaleCapture()

    if (this.snoozedUntil !== null && this.snoozedUntil <= this.now()) {
      this.snoozedUntil = null
      this.emitStatus()
    }

    if (this.nextCheckAt === null || this.now() < this.nextCheckAt) return

    const eligible = this.canCheckNow()
    if (!eligible.ok) {
      // Deliberately leaves the due time in the past: the check is deferred to
      // the next eligible moment, not skipped.
      return
    }

    this.beginCapture('detect')
  }

  /** Runs a check immediately, ignoring the schedule. */
  async runCheckNow(): Promise<GlassesResult | null> {
    const eligible = this.canCheckNow()
    if (!eligible.ok) {
      this.log.info(`Check requested but ${eligible.why}`)
      return null
    }

    const report = await this.captureAndWait('detect')
    if (!report || !report.ok) return null
    return report.result
  }

  private beginCapture(mode: 'detect' | 'sample', sampleWearing?: boolean): string | null {
    const requestId = randomUUID()
    const stored = this.deps.settings.get('glasses.calibration')

    const request: CaptureRequest = {
      requestId,
      mode,
      deviceId: this.deps.settings.get('glasses.deviceId'),
      thresholds: stored?.thresholds ?? null,
      ...(sampleWearing === undefined ? {} : { sampleWearing }),
    }

    const sent = this.deps.requestCapture(request)
    if (!sent) {
      this.fail('unknown-error', 'The camera window is not available.')
      return null
    }

    this.inFlight = { requestId, startedAt: this.now(), mode }
    this.emitStatus()
    return requestId
  }

  /** Starts a capture and resolves when its report arrives, or it times out. */
  private captureAndWait(
    mode: 'detect' | 'sample',
    sampleWearing?: boolean,
  ): Promise<CaptureReport | null> {
    return new Promise((resolve) => {
      const requestId = this.beginCapture(mode, sampleWearing)
      if (!requestId) {
        resolve(null)
        return
      }
      this.pending = (report) => resolve(report)
    })
  }

  /** Called by the IPC handler when the camera window reports back. */
  handleReport(report: CaptureReport): void {
    if (!this.inFlight || this.inFlight.requestId !== report.requestId) {
      // A report for a capture we have already given up on.
      return
    }

    const { mode } = this.inFlight
    this.inFlight = null
    this.lastCheckedAt = this.now()

    if (!report.ok) {
      this.fail(this.reasonFor(report.errorName), `Capture failed: ${report.errorName}`)
      this.scheduleNext()
      this.pending?.(report)
      this.pending = null
      return
    }

    this.reason = null
    this.lastResult = report.result

    // Numbers only. No image data reaches the log, ever (SPEC.md §11).
    const { wearing, confidence, cameraOnMs, durationMs } = report.result
    this.log.info(
      `Check: wearing=${wearing === null ? 'unknown' : wearing} ` +
        `confidence=${confidence.toFixed(2)} camera=${Math.round(cameraOnMs)}ms ` +
        `total=${Math.round(durationMs)}ms`,
    )

    this.deps.recordCheck?.(report.result)
    this.deps.onResult(report.result)

    if (mode === 'sample') {
      this.collectSample(report.features)
    } else {
      this.considerVerdict(report.result)
      this.scheduleNext()
    }

    this.emitStatus()
    this.pending?.(report)
    this.pending = null
  }

  private reasonFor(errorName: string): GlassesUnavailableReason {
    switch (errorName) {
      case 'NotAllowedError':
      case 'SecurityError':
        return 'permission-denied'
      case 'NotFoundError':
      case 'OverconstrainedError':
        return 'no-camera'
      case 'NotReadableError':
      case 'AbortError':
        return 'camera-busy'
      case 'model':
        return 'model-unavailable'
      default:
        return 'unknown-error'
    }
  }

  private fail(reason: GlassesUnavailableReason, message: string): void {
    this.reason = reason
    // Logged, never shown as a dialog: a camera problem must not interrupt
    // anyone (SPEC.md §6).
    this.log.warn(message)
    this.emitStatus()
  }

  private expireStaleCapture(): void {
    if (!this.inFlight) return
    if (this.now() - this.inFlight.startedAt < CAPTURE_TIMEOUT_MS) return

    this.log.warn('A capture never reported back; giving up on it.')
    this.inFlight = null
    this.pending?.({ requestId: '', ok: false, errorName: 'timeout' })
    this.pending = null
    this.scheduleNext()
    this.emitStatus()
  }

  // ------------------------------------------------------------- smoothing

  /**
   * Turns a single check into a decision, or waits for more evidence.
   *
   * A verdict has to be confirmed by a second agreeing check before it is acted
   * on — unless one check was very sure. Without this, a single frame caught
   * mid-blink or at an angle would produce a reminder, and the reminders would
   * flicker on and off (SPEC.md §6).
   */
  private considerVerdict(result: GlassesResult): void {
    if (result.wearing === null) {
      // No opinion: neither confirms nor resets the run.
      return
    }

    const decisive = result.confidence >= DECISIVE_CONFIDENCE

    if (this.pendingVerdict?.wearing === result.wearing) {
      this.pendingVerdict = { wearing: result.wearing, count: this.pendingVerdict.count + 1 }
    } else {
      this.pendingVerdict = { wearing: result.wearing, count: 1 }
    }

    if (!decisive && this.pendingVerdict.count < AGREEING_CHECKS) return

    const settled = this.pendingVerdict.wearing
    this.pendingVerdict = null

    const changed = settled !== this.reportedWearing
    this.reportedWearing = settled

    this.maybeNotify(settled, changed)
  }

  private maybeNotify(wearing: boolean, changed: boolean): void {
    const notifyWhen = this.deps.settings.get('glasses.notifyWhen')
    const shouldNotify = notifyWhen === 'absent' ? !wearing : wearing
    if (!shouldNotify) {
      // The good state. Nothing at all happens here — no sound, no chip, no
      // visual change (SPEC.md §1).
      this.consecutiveIgnoredToasts = 0
      return
    }

    const gapMinutes = this.deps.settings.get('glasses.minToastGapMinutes')
    const since = this.lastToastAt === null ? Infinity : this.now() - this.lastToastAt
    if (since < gapMinutes * MINUTE_MS) return

    // Three ignored in a row is the user telling us something.
    if (this.consecutiveIgnoredToasts >= IGNORED_TOASTS_BEFORE_SNOOZE) {
      this.log.info('Three reminders went unanswered; snoozing rather than continuing.')
      this.snooze()
      return
    }

    this.lastToastAt = this.now()
    this.consecutiveIgnoredToasts += 1
    this.log.info(`Reminding${changed ? '' : ' again'}: glasses ${wearing ? 'on' : 'off'}`)
    this.deps.notify()
  }

  // ----------------------------------------------------------- calibration

  startCalibration(): CalibrationProgress {
    this.calibration = { wearing: [], notWearing: [] }
    this.log.info('Calibration started')
    return this.calibrationProgress()
  }

  /** Captures one frame and files it under the class the user says it is. */
  async submitSample(wearing: boolean): Promise<CalibrationProgress> {
    if (!this.calibration) this.startCalibration()

    const report = await this.captureAndWait('sample', wearing)
    if (report?.ok && report.features) {
      const target = wearing ? this.calibration!.wearing : this.calibration!.notWearing
      target.push(report.features)
    } else {
      this.log.warn('A calibration sample produced no usable measurement.')
    }

    const progress = this.calibrationProgress()
    this.deps.onStatusChange(this.getStatus())
    return progress
  }

  finishCalibration(): CalibrationOutcome {
    const session = this.calibration
    this.calibration = null

    if (!session) {
      return { ok: false, thresholds: [], margin: 0, message: 'There was nothing to calibrate.' }
    }

    const fit = fitCalibration(session.wearing, session.notWearing)

    if (fit.ok && fit.model) {
      this.storeCalibration(fit.model)
      this.log.info(`Calibration stored, margin ${(fit.margin * 100).toFixed(0)}%`)
    }

    return {
      ok: fit.ok,
      thresholds: fit.model?.thresholds ?? [],
      margin: fit.margin,
      message: fit.message,
    }
  }

  cancelCalibration(): void {
    this.calibration = null
  }

  private calibrationProgress(): CalibrationProgress {
    return {
      wearingSamples: this.calibration?.wearing.length ?? 0,
      notWearingSamples: this.calibration?.notWearing.length ?? 0,
      targetPerClass: CALIBRATION_TARGET_PER_CLASS,
    }
  }

  private collectSample(features: readonly number[] | null): void {
    if (!features) this.log.warn('A calibration frame had no face in it.')
  }

  /** Stores the thresholds — and only the thresholds. */
  private storeCalibration(model: CalibrationModel): void {
    this.deps.settings.set('glasses.calibration', {
      thresholds: [...model.thresholds],
      margin: model.margin,
      calibratedAt: model.calibratedAt,
    })
  }

  // --------------------------------------------------------------- internals

  /** Picks the next check time, with jitter so captures do not sync to a clock. */
  private scheduleNext(): void {
    const interval = this.deps.settings.get('glasses.intervalMinutes') * MINUTE_MS
    const jitter = (this.random() * 2 - 1) * JITTER_MS
    this.nextCheckAt = this.now() + Math.max(SECOND_MS, interval + jitter)
  }

  private emitStatus(): void {
    this.deps.onStatusChange(this.getStatus())
  }
}
