/**
 * Applies the theme to the document.
 *
 * `system` is resolved against `prefers-color-scheme` and *followed*: changing
 * the OS appearance repaints the app immediately, with no restart and no
 * polling. The accent is written as a CSS variable so a change reaches every
 * component that references it without a single re-render.
 */

import { useEffect, useState } from 'react'
import type { Accent, Theme } from '@shared/schema/settings'
import { accentShade } from '@renderer/lib/accent'

export type ResolvedTheme = 'light' | 'dark'

const DARK_QUERY = '(prefers-color-scheme: dark)'

function systemTheme(): ResolvedTheme {
  return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light'
}

/** Resolves `theme` to what should actually be painted right now. */
export function useTheme(theme: Theme | undefined, accent: Accent | undefined): ResolvedTheme {
  const [system, setSystem] = useState<ResolvedTheme>(() => systemTheme())

  useEffect(() => {
    const query = window.matchMedia(DARK_QUERY)
    const onChange = (): void => setSystem(query.matches ? 'dark' : 'light')
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  const resolved: ResolvedTheme = theme === undefined || theme === 'system' ? system : theme

  useEffect(() => {
    document.documentElement.dataset['theme'] = resolved
  }, [resolved])

  useEffect(() => {
    if (!accent) return

    // The shade *and* its foreground both depend on the theme: a colour bright
    // enough to read on a dark card cannot carry white text on a white one.
    const shade = accentShade(accent, resolved)
    const root = document.documentElement.style
    root.setProperty('--accent', shade.hex)
    root.setProperty('--accent-fg', shade.foreground)
    root.setProperty('--accent-soft', `${shade.hex}1f`)
  }, [accent, resolved])

  return resolved
}
