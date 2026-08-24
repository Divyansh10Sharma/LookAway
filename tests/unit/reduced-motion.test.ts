/**
 * `prefers-reduced-motion` coverage.
 *
 * SPEC.md §8 asks for reduced motion to be respected across the app. That is a
 * claim about every animated surface, and the failure mode is silent — a new
 * animation added to one stylesheet that nobody remembers to exempt.
 *
 * So rather than trusting a manual pass, this checks the stylesheets
 * themselves: every one that defines an animation or a transition must also
 * carry a reduced-motion block, and the global override must actually be able
 * to win against an inline duration.
 */

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const STYLES_DIR = fileURLToPath(new URL('../../src/renderer/src/styles', import.meta.url))

const stylesheets = readdirSync(STYLES_DIR)
  .filter((name) => name.endsWith('.css'))
  .map((name) => ({ name, css: readFileSync(join(STYLES_DIR, name), 'utf8') }))

/** True when a stylesheet actually animates anything. */
function animates(css: string): boolean {
  return /(^|[^-])animation\s*:/.test(css) || /(^|[^-])transition\s*:/.test(css)
}

describe('stylesheets', () => {
  it('there are stylesheets to check', () => {
    expect(stylesheets.length).toBeGreaterThan(0)
  })

  it.each(stylesheets.filter(({ css }) => animates(css)).map(({ name, css }) => [name, css]))(
    '%s exempts itself under prefers-reduced-motion',
    (_name, css) => {
      expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/)
    },
  )
})

describe('the global override', () => {
  const globals = stylesheets.find(({ name }) => name === 'globals.css')?.css ?? ''

  it('exists', () => {
    expect(globals).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/)
  })

  it('neutralises both animation and transition durations', () => {
    const block = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/.exec(globals)
    expect(block?.[1]).toBeDefined()

    const rules = block?.[1] ?? ''
    expect(rules).toMatch(/animation-duration:\s*1ms/)
    expect(rules).toMatch(/transition-duration:\s*1ms/)
    expect(rules).toMatch(/animation-iteration-count:\s*1/)
  })

  it('uses !important, so it beats the inline durations React sets', () => {
    // `ProgressRing` and `Ring` both set `transition` as an inline style, which
    // no ordinary selector can override. Without `!important` the countdown
    // rings would keep animating for users who asked for less motion.
    const block = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/.exec(globals)
    const rules = block?.[1] ?? ''

    for (const declaration of ['animation-duration', 'transition-duration']) {
      const match = new RegExp(`${declaration}:[^;]*;`).exec(rules)
      expect(match?.[0], `${declaration} must be !important`).toMatch(/!important/)
    }
  })

  it('applies to every element, including pseudo-elements', () => {
    // The break screen's breathing circle and the toast's progress line are
    // both drawn with pseudo-elements or their own classes.
    const block = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/.exec(globals)
    expect(block?.[1]).toMatch(/\*,[\s\S]*?\*::before,[\s\S]*?\*::after/)
  })
})
