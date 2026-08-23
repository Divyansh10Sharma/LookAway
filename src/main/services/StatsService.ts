/**
 * Rolling session history: breaks taken, breaks skipped, screen time, and
 * glasses compliance, for the last thirty days.
 *
 * Responsibility: keep one bucket per calendar day, drop anything older than
 * the retention window, and compute the summary the dashboard shows. It
 * subscribes to `TimerService` rather than being told what to record, so
 * nothing has to remember to log.
 *
 * Lifecycle: created during bootstrap, drains the timer's screen-time
 * accumulator on a slow interval, and flushes on quit.
 *
 * Everything here stays on the machine. There is no identifier of any kind in
 * a bucket — only counts and durations (SPEC.md §2).
 */

import ElectronStore from 'electron-store'
import { STATS_RETENTION_DAYS } from '@shared/constants'
import { dayKeyBefore, toDayKey } from '@shared/utils/time'
import type { DailyStats, StatsExport, StatsSummary } from '@shared/types/stats'
import type { GlassesResult } from '@shared/types/glasses'
import type { SettingsService } from '@main/services/SettingsService'
import type { TimerService } from '@main/services/TimerService'
import { createLogger, type Logger } from '@main/app/logging'

const STORE_NAME = 'stats'
const STORE_KEY = 'daily'
/** How often accumulated screen time is banked into today's bucket. */
const FLUSH_INTERVAL_MS = 60_000

/** The store slice this service needs, so tests can substitute one. */
export interface StatsStore {
  get(key: string): unknown
  set(key: string, value: unknown): void
  clear(): void
}

export interface StatsServiceDeps {
  readonly settings: SettingsService
  readonly timer: TimerService
  readonly appVersion: string
  readonly store?: StatsStore
  readonly logger?: Logger
  readonly now?: () => Date
  readonly setInterval?: (handler: () => void, ms: number) => ReturnType<typeof setInterval>
  readonly clearInterval?: (handle: ReturnType<typeof setInterval>) => void
}

/** A mutable day bucket. `DailyStats` is the readonly shape handed outwards. */
interface DayBucket {
  breaksCompleted: number
  breaksSkipped: number
  naturalBreaks: number
  screenTimeMs: number
  glassesChecks: number
  glassesChecksWithFace: number
  glassesChecksWearing: number
}

function emptyBucket(): DayBucket {
  return {
    breaksCompleted: 0,
    breaksSkipped: 0,
    naturalBreaks: 0,
    screenTimeMs: 0,
    glassesChecks: 0,
    glassesChecksWithFace: 0,
    glassesChecksWearing: 0,
  }
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/** Reads one bucket out of raw store data, ignoring anything malformed. */
function parseBucket(input: unknown): DayBucket | null {
  if (typeof input !== 'object' || input === null) return null
  const raw = input as Record<string, unknown>
  const bucket = emptyBucket()
  for (const key of Object.keys(bucket) as Array<keyof DayBucket>) {
    const value = raw[key]
    if (isPositiveInteger(value)) bucket[key] = value
  }
  return bucket
}

export class StatsService {
  private readonly log: Logger
  private readonly store: StatsStore
  private readonly now: () => Date
  private readonly schedule: (handler: () => void, ms: number) => ReturnType<typeof setInterval>
  private readonly unschedule: (handle: ReturnType<typeof setInterval>) => void
  private readonly unsubscribes: Array<() => void> = []

  private days = new Map<string, DayBucket>()
  private flusher: ReturnType<typeof setInterval> | null = null

  constructor(private readonly deps: StatsServiceDeps) {
    this.log = deps.logger ?? createLogger('stats')
    this.store = deps.store ?? new ElectronStore({ name: STORE_NAME })
    this.now = deps.now ?? (() => new Date())
    this.schedule = deps.setInterval ?? ((handler, ms) => setInterval(handler, ms))
    this.unschedule = deps.clearInterval ?? ((handle) => clearInterval(handle))

    this.days = this.load()
  }

  start(): void {
    if (this.flusher !== null) return

    this.unsubscribes.push(
      this.deps.timer.on('breakEnded', ({ outcome }) => {
        if (outcome === 'completed') this.bump('breaksCompleted')
        else if (outcome === 'skipped') this.bump('breaksSkipped')
      }),
    )
    this.unsubscribes.push(this.deps.timer.on('naturalBreak', () => this.bump('naturalBreaks')))

    this.flusher = this.schedule(() => this.flushScreenTime(), FLUSH_INTERVAL_MS)
  }

  /** Records the outcome of one glasses check. Called by `GlassesService`. */
  recordGlassesCheck(result: GlassesResult): void {
    if (!this.enabled()) return
    const bucket = this.today()
    bucket.glassesChecks += 1
    if (result.faceFound) bucket.glassesChecksWithFace += 1
    if (result.wearing === true) bucket.glassesChecksWearing += 1
    this.persist()
  }

  /** The retained history, oldest day first. */
  getDaily(): readonly DailyStats[] {
    this.flushScreenTime()
    return [...this.days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, bucket]) => ({ day, ...bucket }))
  }

  /** The last `days` calendar days, including days with no activity. */
  getRecent(days: number): readonly DailyStats[] {
    this.flushScreenTime()
    const today = this.now()
    const result: DailyStats[] = []
    for (let offset = days - 1; offset >= 0; offset -= 1) {
      const key = dayKeyBefore(today, offset)
      result.push({ day: key, ...(this.days.get(key) ?? emptyBucket()) })
    }
    return result
  }

  getSummary(): StatsSummary {
    const daily = this.getDaily()

    let breaksCompleted = 0
    let breaksSkipped = 0
    let screenTimeMs = 0
    let checksWithFace = 0
    let checksWearing = 0

    for (const day of daily) {
      breaksCompleted += day.breaksCompleted
      breaksSkipped += day.breaksSkipped
      screenTimeMs += day.screenTimeMs
      checksWithFace += day.glassesChecksWithFace
      checksWearing += day.glassesChecksWearing
    }

    const attempted = breaksCompleted + breaksSkipped

    return {
      breaksCompleted,
      breaksSkipped,
      screenTimeMs,
      longestStreak: this.longestStreak,
      adherence: attempted === 0 ? null : breaksCompleted / attempted,
      glassesCompliance: checksWithFace === 0 ? null : checksWearing / checksWithFace,
      daysTracked: daily.filter((day) => day.breaksCompleted + day.breaksSkipped > 0).length,
    }
  }

  /** Everything "Export data (JSON)" writes out. */
  export(): StatsExport {
    return {
      exportedAt: this.now().toISOString(),
      appVersion: this.deps.appVersion,
      retentionDays: STATS_RETENTION_DAYS,
      summary: this.getSummary(),
      daily: this.getDaily(),
    }
  }

  /** Erases every bucket. There is no undo, which the UI says before calling. */
  clear(): void {
    this.days = new Map()
    this.streak = 0
    this.longestStreak = 0
    // Drain the accumulator too, so the next flush does not resurrect today.
    this.deps.timer.takeWorkTimeDelta()
    try {
      this.store.clear()
    } catch (error) {
      this.log.error('Could not clear the stats store.', error)
    }
    this.log.info('Statistics cleared')
  }

  dispose(): void {
    this.flushScreenTime()
    if (this.flusher !== null) {
      this.unschedule(this.flusher)
      this.flusher = null
    }
    for (const unsubscribe of this.unsubscribes) unsubscribe()
    this.unsubscribes.length = 0
  }

  // --------------------------------------------------------------- internals

  /** Consecutive completed breaks, and the longest such run seen. */
  private streak = 0
  private longestStreak = 0

  private enabled(): boolean {
    return this.deps.settings.get('stats.enabled')
  }

  private today(): DayBucket {
    const key = toDayKey(this.now())
    let bucket = this.days.get(key)
    if (!bucket) {
      bucket = emptyBucket()
      this.days.set(key, bucket)
      this.prune()
    }
    return bucket
  }

  private bump(field: 'breaksCompleted' | 'breaksSkipped' | 'naturalBreaks'): void {
    if (!this.enabled()) return

    const bucket = this.today()
    bucket[field] += 1

    if (field === 'breaksCompleted') {
      this.streak += 1
      this.longestStreak = Math.max(this.longestStreak, this.streak)
    } else if (field === 'breaksSkipped') {
      this.streak = 0
    }

    this.persist()
  }

  /** Banks the screen time the timer has accumulated since the last flush. */
  private flushScreenTime(): void {
    const delta = this.deps.timer.takeWorkTimeDelta()
    if (delta <= 0) return
    if (!this.enabled()) return

    this.today().screenTimeMs += delta
    this.persist()
  }

  /** Drops buckets older than the retention window. */
  private prune(): void {
    const cutoff = dayKeyBefore(this.now(), STATS_RETENTION_DAYS - 1)
    for (const key of [...this.days.keys()]) {
      if (key < cutoff) this.days.delete(key)
    }
  }

  private load(): Map<string, DayBucket> {
    const days = new Map<string, DayBucket>()

    let raw: unknown
    try {
      raw = this.store.get(STORE_KEY)
    } catch (error) {
      this.log.error('Could not read the stats store; starting empty.', error)
      return days
    }

    if (typeof raw !== 'object' || raw === null) return days

    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      // A day key is `YYYY-MM-DD`; anything else is not ours.
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue
      const bucket = parseBucket(value)
      if (bucket) days.set(key, bucket)
    }

    // Rebuild the streak from history: a run of days with no skips.
    this.streak = 0
    this.longestStreak = 0
    for (const [, bucket] of [...days.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      if (bucket.breaksSkipped > 0) this.streak = 0
      this.streak += bucket.breaksCompleted
      this.longestStreak = Math.max(this.longestStreak, this.streak)
    }

    return days
  }

  private persist(): void {
    try {
      this.store.set(STORE_KEY, Object.fromEntries(this.days))
    } catch (error) {
      this.log.error('Could not persist statistics.', error)
    }
  }
}
