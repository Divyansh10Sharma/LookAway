/**
 * Settings migrations.
 *
 * Every migration is keyed by the version it migrates *from* and produces the
 * shape expected by version + 1. Migrations receive and return `unknown`: the
 * data on disk was written by an older build and cannot be trusted to match any
 * current type. Validation happens once, afterwards, in `parseSettings`.
 */

import { CURRENT_SETTINGS_VERSION } from './settings'

export type SettingsMigration = (input: Record<string, unknown>) => Record<string, unknown>

/**
 * Version 0 is any store written before versioning existed — it has no
 * `version` key at all. Bringing it to v1 just means stamping the version;
 * every other v0 field name survived into v1 unchanged.
 */
const migrateV0ToV1: SettingsMigration = (input) => ({ ...input, version: 1 })

/**
 * Version 2 added the `hints` section, which records which one-time hints the
 * user has already been shown. An older store has seen none of them — but it
 * has also been running for a while, so the tray balloon explaining where the
 * app went would be noise. Existing users are marked as having seen it.
 */
const migrateV1ToV2: SettingsMigration = (input) => {
  const existing = input['hints']
  const hints = typeof existing === 'object' && existing !== null ? existing : {}
  return {
    ...input,
    version: 2,
    hints: { trayBalloonShown: true, overlayCoachMarkShown: true, ...hints },
  }
}

/**
 * Version 3 added `overlay.excludeFromCapture`, which hides the widget from
 * screen recordings. It defaults to off for everyone: someone upgrading has
 * been seeing the widget in their recordings all along, and silently changing
 * what their screen shares look like would be a surprise.
 */
const migrateV2ToV3: SettingsMigration = (input) => {
  const overlay = input['overlay']
  const existing = typeof overlay === 'object' && overlay !== null ? overlay : {}
  return {
    ...input,
    version: 3,
    overlay: { excludeFromCapture: false, ...existing },
  }
}

export const MIGRATIONS: Readonly<Record<number, SettingsMigration>> = Object.freeze({
  0: migrateV0ToV1,
  1: migrateV1ToV2,
  2: migrateV2ToV3,
})

/** Reads the `version` field off raw store data, treating anything odd as v0. */
export function readVersion(input: Record<string, unknown>): number {
  const raw = input['version']
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) return 0
  return raw
}

export interface MigrationOutcome {
  readonly data: Record<string, unknown>
  readonly fromVersion: number
  readonly toVersion: number
  /** Set when the store came from a build newer than this one. */
  readonly fromFuture: boolean
}

/**
 * Runs the migration chain from the store's version up to
 * {@link CURRENT_SETTINGS_VERSION}.
 *
 * A store from a *newer* build is left untouched and flagged: downgrading is
 * not something we can do safely, so the caller validates what is there and
 * falls back per-field to defaults for anything it does not understand.
 */
export function migrate(input: Record<string, unknown>): MigrationOutcome {
  const fromVersion = readVersion(input)

  if (fromVersion > CURRENT_SETTINGS_VERSION) {
    return { data: input, fromVersion, toVersion: fromVersion, fromFuture: true }
  }

  let data = input
  for (let version = fromVersion; version < CURRENT_SETTINGS_VERSION; version += 1) {
    const migration = MIGRATIONS[version]
    if (!migration) {
      // A gap in the chain is a programming error, but crashing on startup over
      // it would be worse than continuing with what we have.
      break
    }
    data = migration(data)
  }

  return {
    data: { ...data, version: CURRENT_SETTINGS_VERSION },
    fromVersion,
    toVersion: CURRENT_SETTINGS_VERSION,
    fromFuture: false,
  }
}
