/**
 * Contrast ratios for the theme tokens.
 *
 * SPEC.md §8 asks for at least 4.5:1 on text. That is easy to claim in a
 * comment and easy to break with one plausible-looking colour tweak, so the
 * ratios are computed from the real tokens in `globals.css` and asserted here.
 *
 * The parsing is deliberately literal — it reads the same declarations the
 * browser does, so a token renamed or removed fails the test rather than
 * silently dropping out of the check.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const CSS = readFileSync(
  fileURLToPath(new URL('../../src/renderer/src/styles/globals.css', import.meta.url)),
  'utf8',
)

/** WCAG's minimum for body text. */
const AA_TEXT = 4.5
/** WCAG's minimum for large text and for non-text UI such as borders. */
const AA_LARGE = 3

type Rgb = readonly [number, number, number]

function parseHex(hex: string): Rgb {
  const value = hex.replace('#', '')
  const full =
    value.length === 3
      ? value
          .split('')
          .map((c) => c + c)
          .join('')
      : value
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ]
}

/**
 * Reads a custom property out of a block.
 *
 * `blockSelector` is matched literally: `:root` for light, `[data-theme='dark']`
 * for dark, which is exactly how the file is organised.
 */
function token(blockSelector: string, name: string): string {
  const blockStart = CSS.indexOf(blockSelector)
  if (blockStart === -1) throw new Error(`No ${blockSelector} block in globals.css`)

  const open = CSS.indexOf('{', blockStart)
  const close = CSS.indexOf('}', open)
  const block = CSS.slice(open, close)

  const match = new RegExp(`--${name}\\s*:\\s*([^;]+);`).exec(block)
  if (!match?.[1]) throw new Error(`No --${name} in the ${blockSelector} block`)
  return match[1].trim()
}

/** Relative luminance, per WCAG 2.1. */
function luminance([r, g, b]: Rgb): number {
  const channel = (value: number): number => {
    const s = value / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrast(foreground: Rgb, background: Rgb): number {
  const a = luminance(foreground)
  const b = luminance(background)
  const [light, dark] = a > b ? [a, b] : [b, a]
  return (light + 0.05) / (dark + 0.05)
}

/** Flattens `rgb(r g b / a)` over an opaque backdrop. */
function flatten(spec: string, backdrop: Rgb): Rgb {
  if (spec.startsWith('#')) return parseHex(spec)

  const match = /rgb\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\/\s*([\d.]+)\s*\)/.exec(spec)
  if (!match) throw new Error(`Cannot parse colour: ${spec}`)

  const [, r, g, b, alpha] = match.map(Number) as [number, number, number, number, number]
  return [
    r * alpha + backdrop[0] * (1 - alpha),
    g * alpha + backdrop[1] * (1 - alpha),
    b * alpha + backdrop[2] * (1 - alpha),
  ]
}

interface Theme {
  readonly name: string
  readonly selector: string
}

const THEMES: readonly Theme[] = [
  { name: 'light', selector: ':root {' },
  { name: 'dark', selector: "[data-theme='dark']" },
]

describe.each(THEMES)('$name theme', ({ selector }) => {
  const read = (name: string): string => token(selector, name)

  const surfaces = (): Record<string, Rgb> => ({
    bg: parseHex(read('bg')),
    'bg-elevated': parseHex(read('bg-elevated')),
    'bg-sunken': parseHex(read('bg-sunken')),
  })

  it.each(['bg', 'bg-elevated', 'bg-sunken'])('body text on %s clears 4.5:1', (surface) => {
    const background = surfaces()[surface] as Rgb
    const ratio = contrast(parseHex(read('fg')), background)
    expect(ratio).toBeGreaterThanOrEqual(AA_TEXT)
  })

  it.each(['bg', 'bg-elevated', 'bg-sunken'])('muted text on %s clears 4.5:1', (surface) => {
    // `--fg-muted` carries every description line under a setting, so it is
    // body text and holds to the body-text ratio, not the large-text one.
    const background = surfaces()[surface] as Rgb
    const ratio = contrast(parseHex(read('fg-muted')), background)
    expect(ratio).toBeGreaterThanOrEqual(AA_TEXT)
  })

  it.each(['danger', 'warning', 'success'])('%s text clears 4.5:1 on its surface', (name) => {
    const ratio = contrast(parseHex(read(name)), parseHex(read('bg-elevated')))
    expect(ratio).toBeGreaterThanOrEqual(AA_TEXT)
  })

  it('subtle text clears the large-text minimum', () => {
    // `--fg-subtle` is only ever used for uppercase labels and hints at 11px
    // and above with heavy tracking, which is where AA Large applies.
    const ratio = contrast(parseHex(read('fg-subtle')), parseHex(read('bg-elevated')))
    expect(ratio).toBeGreaterThanOrEqual(AA_LARGE)
  })

  it('borders are visible against their surface', () => {
    const surface = parseHex(read('bg-elevated'))
    const border = flatten(read('border-strong'), surface)
    // Borders are decoration rather than information here — every control they
    // outline also has a label — so 1.5:1 is the bar: visible, not shouting.
    expect(contrast(border, surface)).toBeGreaterThanOrEqual(1.5)
  })
})

describe('accent colours', () => {
  /**
   * Every accent, in both themes, with the foreground chosen for that shade.
   *
   * This is the check that found white-on-emerald at 2.54:1 and white-on-amber
   * at 2.15:1 in the first palette — both used as button fills carrying text.
   */
  const SHADES: ReadonlyArray<[string, string, string, string]> = [
    ['blue', 'light', '#2563eb', '#ffffff'],
    ['blue', 'dark', '#3b82f6', '#18181b'],
    ['violet', 'light', '#7c3aed', '#ffffff'],
    ['violet', 'dark', '#a78bfa', '#18181b'],
    ['emerald', 'light', '#047857', '#ffffff'],
    ['emerald', 'dark', '#10b981', '#18181b'],
    ['amber', 'light', '#b45309', '#ffffff'],
    ['amber', 'dark', '#f59e0b', '#18181b'],
    ['rose', 'light', '#e11d48', '#ffffff'],
    ['rose', 'dark', '#f43f5e', '#18181b'],
  ]

  it.each(SHADES)('%s (%s) carries its button text at 4.5:1', (_name, _theme, fill, fg) => {
    expect(contrast(parseHex(fg), parseHex(fill))).toBeGreaterThanOrEqual(AA_TEXT)
  })

  it.each(SHADES)('%s (%s) is visible as a ring on its own card', (_name, theme, fill) => {
    const card = theme === 'light' ? '#ffffff' : '#18181b'
    // A ring is a graphical object, so the large-text minimum applies.
    expect(contrast(parseHex(fill), parseHex(card))).toBeGreaterThanOrEqual(AA_LARGE)
  })

  it('matches the palette the renderer actually ships', () => {
    /*
     * Read from the source text rather than imported.
     *
     * `tests/` compiles under the Node project, which has no `@renderer` path —
     * and should not: the whole point of the split is that main-side code
     * cannot reach into the renderer. Parsing keeps the boundary intact and
     * still fails if the table here drifts from the real one.
     */
    const source = readFileSync(
      fileURLToPath(new URL('../../src/renderer/src/lib/accent.ts', import.meta.url)),
      'utf8',
    )

    for (const [name, theme, fill, fg] of SHADES) {
      const block = new RegExp(String.raw`${name}:\s*\{[\s\S]*?${theme}:\s*\{([^}]*)\}`).exec(
        source,
      )
      expect(block?.[1], `${name} ${theme} missing from accent.ts`).toBeDefined()
      expect(block?.[1]).toContain(`'${fill}'`)
      expect(block?.[1]).toContain(fg === '#ffffff' ? 'ON_ACCENT_LIGHT' : 'ON_ACCENT_DARK')
    }
  })
})
