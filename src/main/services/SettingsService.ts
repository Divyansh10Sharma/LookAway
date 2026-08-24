/**
 * Owns persisted settings.
 *
 * Responsibility: read the store once at construction, repair anything invalid,
 * expose typed dotted-path reads and writes, persist every write, and notify
 * subscribers about exactly what changed.
 *
 * Lifecycle: constructed once during app bootstrap, before any window exists,
 * and lives for the process. `dispose()` drops subscribers; the underlying
 * electron-store needs no teardown because writes are atomic and synchronous.
 *
 * Validation lives in `@shared/schema`, which knows nothing about Electron, so
 * the persistence contract is unit-testable without launching an app.
 */

import ElectronStore from 'electron-store'
import { renameSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { SETTINGS_STORE_KEY, SETTINGS_STORE_NAME } from '@shared/constants'
import { parseSettings, structuredCloneSettings } from '@shared/schema/parse'
import { DEFAULT_SETTINGS, type Settings } from '@shared/schema/settings'
import {
  getSettingsValue,
  schemaForPath,
  withSettingsValue,
  type SettingsPath,
  type SettingsValue,
} from '@shared/schema/paths'
import { createLogger, type Logger } from '@main/app/logging'

export interface SettingsChange {
  readonly settings: Settings
  readonly changedPaths: readonly SettingsPath[]
}

export type SettingsListener = (change: SettingsChange) => void

/** The slice of electron-store this service needs, so tests can substitute one. */
export interface SettingsStore {
  get(key: string): unknown
  set(key: string, value: unknown): void
  clear(): void
}

export class SettingsService {
  private readonly store: SettingsStore
  private readonly log: Logger
  private readonly listeners = new Set<SettingsListener>()
  private current: Settings

  constructor(store?: SettingsStore, logger?: Logger) {
    this.log = logger ?? createLogger('settings')
    this.store = store ?? openStore(this.log)
    this.current = this.load()
  }

  /** The whole settings object. Callers get a copy; the service owns the original. */
  getAll(): Settings {
    return structuredCloneSettings(this.current)
  }

  get<P extends SettingsPath>(path: P): SettingsValue<P> {
    return getSettingsValue(this.current, path)
  }

  /**
   * Validates and persists one path. Returns false when the value fails its
   * schema — a rejected write is a normal outcome for IPC input, not a crash.
   */
  set<P extends SettingsPath>(path: P, value: SettingsValue<P>): boolean {
    const schema = schemaForPath(path)
    if (!schema) {
      this.log.warn(`Rejected write to unknown settings path: ${path}`)
      return false
    }

    const parsed = schema.safeParse(value)
    if (!parsed.success) {
      this.log.warn(`Rejected invalid value for ${path}: ${parsed.error.issues[0]?.message ?? ''}`)
      return false
    }

    const next = withSettingsValue(this.current, path, parsed.data as SettingsValue<P>)
    if (this.isUnchanged(path, next)) return true

    this.current = next
    this.persist()
    this.emit([path])
    return true
  }

  /** Applies several paths as one change, so subscribers see a single update. */
  setMany(entries: ReadonlyArray<{ path: SettingsPath; value: unknown }>): SettingsPath[] {
    const applied: SettingsPath[] = []
    let next = this.current

    for (const { path, value } of entries) {
      const schema = schemaForPath(path)
      if (!schema) {
        this.log.warn(`Rejected write to unknown settings path: ${path}`)
        continue
      }
      const parsed = schema.safeParse(value)
      if (!parsed.success) {
        this.log.warn(`Rejected invalid value for ${path}`)
        continue
      }
      const candidate = withSettingsValue(next, path, parsed.data as never)
      if (JSON.stringify(getSettingsValue(next, path)) === JSON.stringify(parsed.data)) continue
      next = candidate
      applied.push(path)
    }

    if (applied.length === 0) return []

    this.current = next
    this.persist()
    this.emit(applied)
    return applied
  }

  /** Restores defaults, keeping nothing. */
  reset(): Settings {
    const before = this.current
    this.current = structuredCloneSettings(DEFAULT_SETTINGS)
    this.persist()
    this.emit(diffPaths(before, this.current))
    this.log.info('Settings reset to defaults')
    return this.getAll()
  }

  /** Subscribes to changes. Returns an unsubscribe function. */
  onChange(listener: SettingsListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  dispose(): void {
    this.listeners.clear()
  }

  private load(): Settings {
    let raw: unknown
    try {
      raw = this.store.get(SETTINGS_STORE_KEY)
    } catch (error) {
      this.log.error('Could not read the settings store; starting from defaults.', error)
      return structuredCloneSettings(DEFAULT_SETTINGS)
    }

    if (raw === undefined) {
      this.log.info('No settings found; writing defaults.')
      const defaults = structuredCloneSettings(DEFAULT_SETTINGS)
      this.current = defaults
      this.persist()
      return defaults
    }

    const result = parseSettings(raw)

    if (result.fromFuture) {
      this.log.warn('Settings were written by a newer version of LookAway; unknown keys ignored.')
    }
    if (result.repairedPaths.length > 0) {
      this.log.warn(`Repaired invalid settings: ${result.repairedPaths.join(', ')}`)
    }
    if (!result.clean) {
      this.current = result.settings
      this.persist()
    }

    return result.settings
  }

  private persist(): void {
    try {
      this.store.set(SETTINGS_STORE_KEY, this.current)
    } catch (error) {
      // Losing a write is bad but recoverable; crashing the app over it is not.
      this.log.error('Could not persist settings.', error)
    }
  }

  private emit(changedPaths: readonly SettingsPath[]): void {
    if (changedPaths.length === 0) return
    const change: SettingsChange = { settings: this.getAll(), changedPaths }
    for (const listener of this.listeners) {
      try {
        listener(change)
      } catch (error) {
        this.log.error('A settings listener threw.', error)
      }
    }
  }

  private isUnchanged(path: SettingsPath, next: Settings): boolean {
    return (
      JSON.stringify(getSettingsValue(this.current, path)) ===
      JSON.stringify(getSettingsValue(next, path))
    )
  }
}

/**
 * A store that holds nothing and forgets everything.
 *
 * Used when the settings file cannot be opened at all. The app runs on
 * defaults for the session rather than refusing to start, and the next launch
 * gets a clean file.
 */
class MemoryStore implements SettingsStore {
  private data = new Map<string, unknown>()

  get(key: string): unknown {
    return this.data.get(key)
  }
  set(key: string, value: unknown): void {
    this.data.set(key, value)
  }
  clear(): void {
    this.data.clear()
  }
}

/**
 * Opens the settings store, surviving a file that cannot be parsed.
 *
 * `electron-store` reads and parses the file inside its *constructor*, so a
 * malformed one throws before any of this class's own repair logic can run.
 * `parseSettings` handles settings that are structurally wrong; this handles a
 * file that is not JSON at all.
 *
 * That is not a theoretical case: a UTF-8 byte-order mark is enough, and
 * plenty of Windows editors — and PowerShell's own `Set-Content -Encoding
 * utf8` — write one by default. Found while verifying the packaged installer,
 * where it stopped the app from starting.
 *
 * The unreadable file is moved aside rather than deleted, so it can be
 * inspected, and a fresh one is written in its place.
 */
function openStore(log: Logger): SettingsStore {
  try {
    return new ElectronStore({ name: SETTINGS_STORE_NAME })
  } catch (error) {
    log.error('The settings file could not be read; starting from defaults.', error)
  }

  try {
    const directory = app.getPath('userData')
    const original = join(directory, `${SETTINGS_STORE_NAME}.json`)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const preserved = join(directory, `${SETTINGS_STORE_NAME}.corrupt-${stamp}.json`)

    renameSync(original, preserved)
    log.warn(`Moved the unreadable settings file to ${preserved}`)

    return new ElectronStore({ name: SETTINGS_STORE_NAME })
  } catch (error) {
    // The directory itself is unwritable — a locked profile, or a read-only
    // volume. The app still runs; it just cannot remember anything.
    log.error('Settings cannot be persisted this session.', error)
    return new MemoryStore()
  }
}

/** Top-level paths whose value differs between two settings objects. */
function diffPaths(before: Settings, after: Settings): SettingsPath[] {
  const paths: SettingsPath[] = []
  for (const key of Object.keys(after) as Array<keyof Settings>) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      paths.push(key as SettingsPath)
    }
  }
  return paths
}
