/**
 * How long a countdown ring should take to slide to its new value.
 *
 * A ring is updated once a second, when the main process broadcasts. Giving
 * that update a one-second linear transition makes the arc sweep smoothly —
 * but it also means the ring is repainting on every frame, forever, and for
 * the overlay that repaint lands on a transparent always-on-top window, which
 * the compositor has to blend with everything beneath it.
 *
 * Measured during the Phase 10 profiling pass, that cost 54% of a core in the
 * GPU process and 26% in the renderer, against a target of 1%.
 *
 * The fix is to ask what the animation is actually worth. Over a twenty-minute
 * interval the arc advances 0.08% per second: nothing a person could see, paid
 * for at sixty frames a second. Over a twenty-second break it advances 5% per
 * second, which reads as motion and is worth having.
 *
 * So: animate short intervals, step long ones. The ring still updates every
 * second either way — it simply stops pretending that a countdown measured in
 * minutes needs interpolating.
 */

/** Intervals at or below this are short enough for the sweep to be visible. */
const SMOOTH_THRESHOLD_MS = 120_000

/** How long the sweep takes, matching the broadcast interval. */
const SWEEP_MS = 1000

export function ringTransitionMs(totalMs: number, counting: boolean): number {
  if (!counting) return 0
  if (totalMs <= 0) return 0
  return totalMs <= SMOOTH_THRESHOLD_MS ? SWEEP_MS : 0
}
