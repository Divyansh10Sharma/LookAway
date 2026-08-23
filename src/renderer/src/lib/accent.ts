/**
 * The accent palette, and the colour each timer phase paints its ring.
 *
 * Phase colour is never the only signal — the icon and the countdown text
 * change too — so the widget stays readable without colour vision (SPEC.md §8).
 */

import type { Accent } from '@shared/schema/settings'
import type { TimerPhase } from '@shared/types/timer'

export const ACCENT_HEX: Record<Accent, string> = {
  blue: '#3b82f6',
  violet: '#8b5cf6',
  emerald: '#10b981',
  amber: '#f59e0b',
  rose: '#f43f5e',
}

/** Amber for the heads-up window, green for a break in progress, grey when held. */
const PHASE_HEX: Partial<Record<TimerPhase, string>> = {
  PRE_BREAK: '#f59e0b',
  BREAK: '#34d399',
  PAUSED: '#71717a',
  AUTO_PAUSED: '#71717a',
  IDLE: '#52525b',
}

export function ringColor(phase: TimerPhase, accent: Accent): string {
  return PHASE_HEX[phase] ?? ACCENT_HEX[accent]
}
