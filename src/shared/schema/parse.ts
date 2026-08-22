/**
 * Turning whatever is on disk into a valid `Settings` object, without ever
 * throwing.
 *
 * A corrupt or partial store must not stop the app from starting, and it must
 * not cost the user every other setting they have changed. So parsing repairs
 * field by field: each key is validated on its own and only the keys that fail
 * fall back to their default. Failures are reported so the caller can log them.
 */

import { z } from 'zod'
import { migrate } from './migrations'
import { DEFAULT_SETTINGS, settingsSchema, type Settings } from './settings'

export interface ParseSettingsResult {
  readonly settings: Settings
  /** True when the input was already fully valid and needed no repair. */
  readonly clean: boolean
  /** Dotted paths of every field that was replaced by its default. */
  readonly repairedPaths: readonly string[]
  /** True when the store was written by a newer build than this one. */
  readonly fromFuture: boolean
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Validates `input` against `schema`, replacing only the individual keys that
 * fail with the matching key from `defaults`. Recurses one level into nested
 * object schemas so that, say, a bad `timer.workMinutes` does not discard the
 * rest of the timer settings.
 */
function repair<Shape extends z.ZodRawShape>(
  schema: z.ZodObject<Shape>,
  input: unknown,
  defaults: Record<string, unknown>,
  path: string,
  repairedPaths: string[],
): Record<string, unknown> {
  if (!isPlainObject(input)) {
    if (path !== '') repairedPaths.push(path)
    return defaults
  }

  const result: Record<string, unknown> = {}

  // Zod 4 types `shape` values as the core `$ZodType`, which has no `safeParse`.
  // Every entry is a full `ZodType` at runtime.
  const fields = Object.entries(schema.shape) as Array<[string, z.ZodType]>

  for (const [key, fieldSchema] of fields) {
    const fieldPath = path === '' ? key : `${path}.${key}`
    const fieldDefault = defaults[key]
    const candidate = input[key]

    const parsed = fieldSchema.safeParse(candidate)
    if (parsed.success) {
      result[key] = parsed.data
      continue
    }

    // A nested object can usually be salvaged key by key; a leaf cannot.
    if (fieldSchema instanceof z.ZodObject && isPlainObject(fieldDefault)) {
      result[key] = repair(fieldSchema, candidate, fieldDefault, fieldPath, repairedPaths)
      continue
    }

    repairedPaths.push(fieldPath)
    result[key] = fieldDefault
  }

  return result
}

/**
 * Migrates and validates raw store data. Always returns usable settings.
 */
export function parseSettings(input: unknown): ParseSettingsResult {
  if (!isPlainObject(input)) {
    return {
      settings: structuredCloneSettings(DEFAULT_SETTINGS),
      clean: false,
      repairedPaths: ['<root>'],
      fromFuture: false,
    }
  }

  const migrated = migrate(input)

  const direct = settingsSchema.safeParse(migrated.data)
  if (direct.success) {
    return {
      settings: direct.data,
      clean: migrated.fromVersion === migrated.toVersion,
      repairedPaths: [],
      fromFuture: migrated.fromFuture,
    }
  }

  const repairedPaths: string[] = []
  const repaired = repair(
    settingsSchema,
    migrated.data,
    DEFAULT_SETTINGS as unknown as Record<string, unknown>,
    '',
    repairedPaths,
  )

  const reparsed = settingsSchema.safeParse(repaired)
  return {
    settings: reparsed.success ? reparsed.data : structuredCloneSettings(DEFAULT_SETTINGS),
    clean: false,
    repairedPaths: reparsed.success ? repairedPaths : ['<root>'],
    fromFuture: migrated.fromFuture,
  }
}

/** `DEFAULT_SETTINGS` is frozen; callers get a mutable copy of it. */
export function structuredCloneSettings(settings: Settings): Settings {
  return JSON.parse(JSON.stringify(settings)) as Settings
}
