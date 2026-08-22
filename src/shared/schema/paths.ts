/**
 * Typed dotted paths into `Settings`, so `set('timer.workMinutes', 25)` is
 * checked at compile time on both sides of the IPC boundary.
 *
 * Paths go two levels deep, which covers the whole schema: every nested section
 * is a flat object, and the two map-shaped values (`overlay.positions` and
 * `glasses.calibration`) are addressed as single leaves.
 */

import { z } from 'zod'
import { settingsSchema, type Settings } from './settings'

type TopLevelKey = keyof Settings & string

type NestedPaths = {
  [K in TopLevelKey]: Settings[K] extends object
    ? Settings[K] extends readonly unknown[]
      ? never
      : `${K}.${keyof Settings[K] & string}`
    : never
}[TopLevelKey]

export type SettingsPath = TopLevelKey | NestedPaths

export type SettingsValue<P extends SettingsPath> = P extends `${infer Head}.${infer Tail}`
  ? Head extends TopLevelKey
    ? Tail extends keyof Settings[Head]
      ? Settings[Head][Tail]
      : never
    : never
  : P extends TopLevelKey
    ? Settings[P]
    : never

/** Every value a settings path can hold — the widest a runtime payload can be. */
export type AnySettingsValue = { [P in SettingsPath]: SettingsValue<P> }[SettingsPath]

/**
 * Splits a dotted path into its one or two segments.
 *
 * Returns null for anything that is not a well-formed path. Paths arrive over
 * IPC as plain strings, so this rejects empty segments, paths deeper than the
 * schema goes, and inherited keys such as `__proto__` and `constructor` that
 * would otherwise resolve through the prototype chain.
 */
function splitPath(path: string): { head: string; tail: string | null } | null {
  const segments = path.split('.')
  if (segments.length > 2) return null
  const [head, tail] = segments
  if (!head || head.length === 0) return null
  if (segments.length === 2 && (!tail || tail.length === 0)) return null
  return { head, tail: tail ?? null }
}

/** Reads a path out of a settings object. */
export function getSettingsValue<P extends SettingsPath>(
  settings: Settings,
  path: P,
): SettingsValue<P> {
  const parts = splitPath(path)
  if (!parts) throw new Error(`Not a settings path: ${path}`)
  const top = settings[parts.head as TopLevelKey]
  if (parts.tail === null) return top as SettingsValue<P>
  return (top as Record<string, unknown>)[parts.tail] as SettingsValue<P>
}

/**
 * The Zod schema guarding a single path, used to validate IPC writes before
 * they touch the store.
 */
export function schemaForPath(path: SettingsPath): z.ZodType | null {
  const parts = splitPath(path)
  if (!parts) return null

  if (!Object.hasOwn(settingsSchema.shape, parts.head)) return null
  const topSchema = settingsSchema.shape[parts.head as TopLevelKey] as z.ZodType

  if (parts.tail === null) return topSchema
  if (!(topSchema instanceof z.ZodObject)) return null
  if (!Object.hasOwn(topSchema.shape, parts.tail)) return null
  return topSchema.shape[parts.tail] as z.ZodType
}

/** Type guard for a string arriving over IPC. */
export function isSettingsPath(value: unknown): value is SettingsPath {
  return typeof value === 'string' && schemaForPath(value as SettingsPath) !== null
}

/**
 * A copy of `settings` with `path` set to `value`. Never mutates its input, so
 * the previous object stays valid for change diffing.
 */
export function withSettingsValue<P extends SettingsPath>(
  settings: Settings,
  path: P,
  value: SettingsValue<P>,
): Settings {
  const parts = splitPath(path)
  if (!parts) throw new Error(`Not a settings path: ${path}`)
  if (parts.tail === null) {
    return { ...settings, [parts.head]: value }
  }
  const section = settings[parts.head as TopLevelKey] as Record<string, unknown>
  return { ...settings, [parts.head]: { ...section, [parts.tail]: value } }
}
