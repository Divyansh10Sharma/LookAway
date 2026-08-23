/**
 * Accumulates elapsed wall-clock time across start/stop episodes.
 *
 * Used to measure screen time without the caller having to remember when the
 * clock was last started. `take()` banks whatever is in flight and hands back
 * everything accrued since the previous call, so a poller can drain it on its
 * own schedule without double-counting.
 */
export class ElapsedAccumulator {
  private startedAt: number | null = null
  private banked = 0

  constructor(private readonly now: () => number) {}

  /** Begins accruing. Calling it while already running does nothing. */
  start(): void {
    if (this.startedAt !== null) return
    this.startedAt = this.now()
  }

  /** Stops accruing, banking the time since `start()`. */
  stop(): void {
    if (this.startedAt === null) return
    this.banked += Math.max(0, this.now() - this.startedAt)
    this.startedAt = null
  }

  /** Whether the accumulator is currently running. */
  isRunning(): boolean {
    return this.startedAt !== null
  }

  /**
   * Everything accrued since the last call, including time still in flight.
   * Resets the total but leaves a running accumulator running.
   */
  take(): number {
    const running = this.startedAt !== null
    this.stop()
    const total = this.banked
    this.banked = 0
    if (running) this.start()
    return total
  }
}
