/** Rolling session statistics. Local only, never transmitted. */

/** One calendar day of activity, keyed `YYYY-MM-DD`. */
export interface DailyStats {
  readonly day: string
  readonly breaksCompleted: number
  readonly breaksSkipped: number
  /** Breaks the user took by walking away, detected via idle time. */
  readonly naturalBreaks: number
  readonly screenTimeMs: number
  readonly glassesChecks: number
  readonly glassesChecksWithFace: number
  readonly glassesChecksWearing: number
}

export interface StatsSummary {
  readonly breaksCompleted: number
  readonly breaksSkipped: number
  readonly screenTimeMs: number
  /** Longest run of consecutive completed breaks in the retained window. */
  readonly longestStreak: number
  /** Completed ÷ (completed + skipped). Null when there is nothing to divide. */
  readonly adherence: number | null
  /** Checks wearing glasses ÷ checks with a face found. Null when no checks. */
  readonly glassesCompliance: number | null
  readonly daysTracked: number
}

/** Everything "Export data (JSON)" writes out. */
export interface StatsExport {
  readonly exportedAt: string
  readonly appVersion: string
  readonly retentionDays: number
  readonly summary: StatsSummary
  readonly daily: readonly DailyStats[]
}
