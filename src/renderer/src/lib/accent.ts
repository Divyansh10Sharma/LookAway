/**
 * The accent palette, and the colour each timer phase paints its ring.
 *
 * **Each accent has two shades.** A single hex cannot serve both themes: a
 * colour bright enough to read as a ring on a near-black card is too light to
 * carry text as a button fill on white, and vice versa. The Phase 10 contrast
 * audit found white-on-emerald at 2.54:1 and white-on-amber at 2.15:1 — both
 * genuinely hard to read, against a 4.5:1 requirement (SPEC.md §8).
 *
 * So each accent carries a light-theme shade and a dark-theme shade, and each
 * shade carries the foreground colour that reads best on it. Every one of the
 * ten resulting combinations clears 4.5:1, verified in `tests/unit/contrast.test.ts`
 * rather than asserted here.
 *
 * Phase colour is never the only signal — the icon and the countdown text
 * change too — so the widget stays readable without colour vision.
 */

import type { Accent } from '@shared/schema/settings'
import type { TimerPhase } from '@shared/types/timer'

/** Text on an accent fill. Near-black rather than pure black, to match `--fg`. */
export const ON_ACCENT_LIGHT = '#ffffff'
export const ON_ACCENT_DARK = '#18181b'

export interface AccentShade {
  /** The fill or stroke colour. */
  readonly hex: string
  /** The text colour that reads on it. */
  readonly foreground: string
}

export interface AccentDefinition {
  readonly light: AccentShade
  readonly dark: AccentShade
}

export const ACCENTS: Record<Accent, AccentDefinition> = {
  blue: {
    light: { hex: '#2563eb', foreground: ON_ACCENT_LIGHT },
    dark: { hex: '#3b82f6', foreground: ON_ACCENT_DARK },
  },
  violet: {
    light: { hex: '#7c3aed', foreground: ON_ACCENT_LIGHT },
    dark: { hex: '#a78bfa', foreground: ON_ACCENT_DARK },
  },
  emerald: {
    light: { hex: '#047857', foreground: ON_ACCENT_LIGHT },
    dark: { hex: '#10b981', foreground: ON_ACCENT_DARK },
  },
  amber: {
    light: { hex: '#b45309', foreground: ON_ACCENT_LIGHT },
    dark: { hex: '#f59e0b', foreground: ON_ACCENT_DARK },
  },
  rose: {
    light: { hex: '#e11d48', foreground: ON_ACCENT_LIGHT },
    dark: { hex: '#f43f5e', foreground: ON_ACCENT_DARK },
  },
}

/** The shade to use for a resolved theme. */
export function accentShade(accent: Accent, theme: 'light' | 'dark'): AccentShade {
  return ACCENTS[accent][theme]
}

/**
 * The swatch shown in the accent picker.
 *
 * Uses the dark shade, which is the more saturated of the two and reads as
 * "the colour" rather than "the colour as painted on this particular theme".
 */
export function accentSwatch(accent: Accent): string {
  return ACCENTS[accent].dark.hex
}

/**
 * Amber for the heads-up window, green for a break in progress, grey when held.
 *
 * These are fixed rather than themed: every surface that shows a timer ring —
 * the overlay, the break screen, the toast — is dark whatever the theme, so
 * the dark-theme shades are the right ones throughout.
 */
const PHASE_HEX: Partial<Record<TimerPhase, string>> = {
  PRE_BREAK: '#f59e0b',
  BREAK: '#34d399',
  PAUSED: '#71717a',
  AUTO_PAUSED: '#71717a',
  IDLE: '#52525b',
}

export function ringColor(phase: TimerPhase, accent: Accent): string {
  return PHASE_HEX[phase] ?? ACCENTS[accent].dark.hex
}

/** Kept for surfaces that are dark regardless of theme. */
export const ACCENT_HEX: Record<Accent, string> = {
  blue: ACCENTS.blue.dark.hex,
  violet: ACCENTS.violet.dark.hex,
  emerald: ACCENTS.emerald.dark.hex,
  amber: ACCENTS.amber.dark.hex,
  rose: ACCENTS.rose.dark.hex,
}
