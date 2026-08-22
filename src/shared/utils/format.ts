/** Pure display formatters. Safe to import from any process. */

import { SECOND_MS, MINUTE_MS, HOUR_MS } from './time'

/** `MM:SS`, always zero-padded, never negative. Used for every countdown. */
export function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / SECOND_MS))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

/** Whole minutes remaining, rounded up — what the compact overlay ring shows. */
export function formatMinutesRemaining(remainingMs: number): string {
  return String(Math.max(0, Math.ceil(remainingMs / MINUTE_MS)))
}

/** Human duration for tooltips and stats: `2h 15m`, `45m`, `30s`. */
export function formatDuration(ms: number): string {
  if (ms < MINUTE_MS) return `${Math.max(0, Math.round(ms / SECOND_MS))}s`
  const hours = Math.floor(ms / HOUR_MS)
  const minutes = Math.round((ms % HOUR_MS) / MINUTE_MS)
  if (hours === 0) return `${minutes}m`
  if (minutes === 0) return `${hours}h`
  return `${hours}h ${minutes}m`
}

/** A percentage `0`–`100`, clamped and rounded, for progress rings and rates. */
export function formatPercent(fraction: number): string {
  if (!Number.isFinite(fraction)) return '—'
  return `${Math.round(Math.min(Math.max(fraction, 0), 1) * 100)}%`
}
