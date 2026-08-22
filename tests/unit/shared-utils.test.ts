import { describe, expect, it } from 'vitest'
import {
  clamp,
  dayKeyBefore,
  minutesToMs,
  msToSeconds,
  secondsToMs,
  toDayKey,
} from '@shared/utils/time'
import {
  formatCountdown,
  formatDuration,
  formatMinutesRemaining,
  formatPercent,
} from '@shared/utils/format'
import { err, isOk, ok, unwrapOr } from '@shared/utils/result'

describe('time helpers', () => {
  it('converts between units', () => {
    expect(minutesToMs(20)).toBe(1_200_000)
    expect(secondsToMs(20)).toBe(20_000)
    expect(msToSeconds(1500)).toBe(1.5)
  })

  it('clamps into range, treating NaN as the minimum', () => {
    expect(clamp(5, 1, 10)).toBe(5)
    expect(clamp(-1, 1, 10)).toBe(1)
    expect(clamp(99, 1, 10)).toBe(10)
    expect(clamp(Number.NaN, 1, 10)).toBe(1)
  })

  it('formats a local day key', () => {
    expect(toDayKey(new Date(2026, 0, 5))).toBe('2026-01-05')
    expect(toDayKey(new Date(2026, 11, 31))).toBe('2026-12-31')
  })

  it('walks back across a month boundary', () => {
    expect(dayKeyBefore(new Date(2026, 2, 2), 3)).toBe('2026-02-27')
    expect(dayKeyBefore(new Date(2026, 0, 1), 1)).toBe('2025-12-31')
  })
})

describe('formatters', () => {
  it('pads countdowns and never goes negative', () => {
    expect(formatCountdown(1_200_000)).toBe('20:00')
    expect(formatCountdown(65_000)).toBe('01:05')
    expect(formatCountdown(999)).toBe('00:01')
    expect(formatCountdown(0)).toBe('00:00')
    expect(formatCountdown(-5000)).toBe('00:00')
  })

  it('rounds countdown seconds up, so 00:00 means finished', () => {
    // A tick landing at 19.2s left must still read 20, not 19.
    expect(formatCountdown(19_200)).toBe('00:20')
  })

  it('shows whole minutes remaining for the compact overlay', () => {
    expect(formatMinutesRemaining(1_200_000)).toBe('20')
    expect(formatMinutesRemaining(61_000)).toBe('2')
    expect(formatMinutesRemaining(1)).toBe('1')
    expect(formatMinutesRemaining(0)).toBe('0')
  })

  it('formats human durations', () => {
    expect(formatDuration(30_000)).toBe('30s')
    expect(formatDuration(45 * 60_000)).toBe('45m')
    expect(formatDuration(2 * 3_600_000)).toBe('2h')
    expect(formatDuration(2 * 3_600_000 + 15 * 60_000)).toBe('2h 15m')
  })

  it('formats percentages, clamping and handling no-data', () => {
    expect(formatPercent(0.5)).toBe('50%')
    expect(formatPercent(0)).toBe('0%')
    expect(formatPercent(1)).toBe('100%')
    expect(formatPercent(1.4)).toBe('100%')
    expect(formatPercent(Number.NaN)).toBe('—')
  })
})

describe('Result', () => {
  it('narrows on ok', () => {
    const result = ok(42)
    expect(isOk(result)).toBe(true)
    if (result.ok) expect(result.value).toBe(42)
  })

  it('carries an error', () => {
    const result = err('camera busy')
    expect(isOk(result)).toBe(false)
    expect(unwrapOr(result, 'fallback')).toBe('fallback')
  })

  it('unwraps a success to its value', () => {
    expect(unwrapOr(ok('yes'), 'no')).toBe('yes')
  })
})
