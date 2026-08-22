/** Pure time helpers. Safe to import from any process. */

export const SECOND_MS = 1000
export const MINUTE_MS = 60 * SECOND_MS
export const HOUR_MS = 60 * MINUTE_MS
export const DAY_MS = 24 * HOUR_MS

export function minutesToMs(minutes: number): number {
  return Math.round(minutes * MINUTE_MS)
}

export function secondsToMs(seconds: number): number {
  return Math.round(seconds * SECOND_MS)
}

export function msToSeconds(ms: number): number {
  return ms / SECOND_MS
}

/** Constrains `value` to the inclusive range [`min`, `max`]. */
export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min
  return Math.min(Math.max(value, min), max)
}

/** The local calendar day for `date`, as `YYYY-MM-DD`. Used as the stats bucket key. */
export function toDayKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** The day key `daysAgo` days before `from`. */
export function dayKeyBefore(from: Date, daysAgo: number): string {
  const date = new Date(from)
  date.setDate(date.getDate() - daysAgo)
  return toDayKey(date)
}
