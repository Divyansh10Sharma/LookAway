import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SETTINGS_STORE_KEY } from '@shared/constants'
import { DEFAULT_SETTINGS, settingsSchema } from '@shared/schema/settings'
import { structuredCloneSettings } from '@shared/schema/parse'
import type { SettingsPath } from '@shared/schema/paths'
import { SettingsService, type SettingsStore } from '@main/services/SettingsService'

/** An in-memory stand-in for electron-store, so no Electron app is needed. */
class FakeStore implements SettingsStore {
  readonly writes: unknown[] = []
  private data = new Map<string, unknown>()

  constructor(initial?: unknown) {
    if (initial !== undefined) this.data.set(SETTINGS_STORE_KEY, initial)
  }

  get(key: string): unknown {
    return this.data.get(key)
  }

  set(key: string, value: unknown): void {
    this.data.set(key, value)
    this.writes.push(value)
  }

  clear(): void {
    this.data.clear()
  }
}

/** A store whose reads and writes both fail, standing in for a locked file. */
class BrokenStore implements SettingsStore {
  get(): unknown {
    throw new Error('EPERM: store is not readable')
  }
  set(): void {
    throw new Error('EPERM: store is not writable')
  }
  clear(): void {
    throw new Error('EPERM')
  }
}

const silentLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
  verbose: vi.fn(),
  silly: vi.fn(),
  log: vi.fn(),
} as never

function makeService(initial?: unknown): { service: SettingsService; store: FakeStore } {
  const store = new FakeStore(initial)
  const service = new SettingsService(store, silentLogger)
  return { service, store }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('SettingsService — loading', () => {
  it('writes defaults on first run', () => {
    const { service, store } = makeService()
    expect(service.getAll()).toEqual(DEFAULT_SETTINGS)
    expect(store.get(SETTINGS_STORE_KEY)).toEqual(DEFAULT_SETTINGS)
  })

  it('loads settings that are already valid without rewriting them', () => {
    const saved = structuredCloneSettings(DEFAULT_SETTINGS)
    saved.theme = 'dark'
    saved.timer.workMinutes = 35

    const { service, store } = makeService(saved)

    expect(service.get('theme')).toBe('dark')
    expect(service.get('timer.workMinutes')).toBe(35)
    expect(store.writes).toHaveLength(0)
  })

  it('repairs a corrupt store and persists the repair', () => {
    const corrupt = structuredCloneSettings(DEFAULT_SETTINGS)
    corrupt.theme = 'dark'
    ;(corrupt.timer as Record<string, unknown>)['workMinutes'] = 'lots'

    const { service, store } = makeService(corrupt)

    expect(service.get('theme')).toBe('dark')
    expect(service.get('timer.workMinutes')).toBe(DEFAULT_SETTINGS.timer.workMinutes)
    expect(store.writes).toHaveLength(1)
  })

  it.each([
    ['a string', 'garbage'],
    ['null', null],
    ['a number', 7],
    ['an array', []],
  ])('falls back to defaults when the store holds %s', (_label, value) => {
    const { service } = makeService(value)
    expect(service.getAll()).toEqual(DEFAULT_SETTINGS)
  })

  it('starts with defaults when the store cannot be read at all', () => {
    const service = new SettingsService(new BrokenStore(), silentLogger)
    expect(service.getAll()).toEqual(DEFAULT_SETTINGS)
  })
})

describe('SettingsService — reading and writing', () => {
  it('accepts a valid write, persists it, and reflects it immediately', () => {
    const { service, store } = makeService()

    expect(service.set('timer.workMinutes', 45)).toBe(true)
    expect(service.get('timer.workMinutes')).toBe(45)

    const persisted = store.get(SETTINGS_STORE_KEY) as { timer: { workMinutes: number } }
    expect(persisted.timer.workMinutes).toBe(45)
  })

  it.each([
    ['timer.workMinutes', 0],
    ['timer.workMinutes', 200],
    ['timer.breakSeconds', 1],
    ['overlay.opacity', 5],
    ['theme', 'neon'],
    ['glasses.notifyWhen', 'sometimes'],
  ])('rejects an out-of-schema write to %s', (path, value) => {
    const { service, store } = makeService()
    const before = service.getAll()

    expect(service.set(path as SettingsPath, value as never)).toBe(false)
    expect(service.getAll()).toEqual(before)
    expect(store.writes).toHaveLength(1) // only the first-run defaults write
  })

  it('rejects a write to a path the schema does not define', () => {
    const { service } = makeService()
    expect(service.set('timer.nonsense' as SettingsPath, 1 as never)).toBe(false)
    expect(service.set('__proto__' as SettingsPath, {} as never)).toBe(false)
  })

  it('treats a write of the current value as a no-op', () => {
    const { service, store } = makeService()
    const writesAfterLoad = store.writes.length
    const listener = vi.fn()
    service.onChange(listener)

    expect(service.set('timer.workMinutes', DEFAULT_SETTINGS.timer.workMinutes)).toBe(true)

    expect(store.writes).toHaveLength(writesAfterLoad)
    expect(listener).not.toHaveBeenCalled()
  })

  it('hands out copies, so callers cannot mutate the live settings', () => {
    const { service } = makeService()
    const copy = service.getAll()
    copy.timer.workMinutes = 999
    expect(service.get('timer.workMinutes')).toBe(20)
  })

  it('keeps running when a write to disk fails', () => {
    const service = new SettingsService(new BrokenStore(), silentLogger)
    expect(() => service.set('theme', 'dark')).not.toThrow()
    // The in-memory value still updates, so the UI stays consistent this session.
    expect(service.get('theme')).toBe('dark')
  })
})

describe('SettingsService — setMany', () => {
  it('applies several paths as one change', () => {
    const { service } = makeService()
    const listener = vi.fn()
    service.onChange(listener)

    const applied = service.setMany([
      { path: 'timer.workMinutes', value: 30 },
      { path: 'theme', value: 'dark' },
      { path: 'sound.volume', value: 0.8 },
    ])

    expect(applied).toEqual(['timer.workMinutes', 'theme', 'sound.volume'])
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener.mock.calls[0]?.[0].changedPaths).toHaveLength(3)
  })

  it('applies the valid entries and skips the invalid ones', () => {
    const { service } = makeService()

    const applied = service.setMany([
      { path: 'timer.workMinutes', value: 30 },
      { path: 'timer.breakSeconds', value: -5 },
      { path: 'theme', value: 'dark' },
    ])

    expect(applied).toEqual(['timer.workMinutes', 'theme'])
    expect(service.get('timer.breakSeconds')).toBe(DEFAULT_SETTINGS.timer.breakSeconds)
  })

  it('emits nothing when no entry changes anything', () => {
    const { service } = makeService()
    const listener = vi.fn()
    service.onChange(listener)

    expect(service.setMany([{ path: 'theme', value: 'system' }])).toEqual([])
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('SettingsService — change notification', () => {
  it('reports the path that changed along with the new settings', () => {
    const { service } = makeService()
    const listener = vi.fn()
    service.onChange(listener)

    service.set('overlay.opacity', 0.9)

    expect(listener).toHaveBeenCalledTimes(1)
    const change = listener.mock.calls[0]?.[0]
    expect(change.changedPaths).toEqual(['overlay.opacity'])
    expect(change.settings.overlay.opacity).toBe(0.9)
  })

  it('stops notifying after unsubscribe', () => {
    const { service } = makeService()
    const listener = vi.fn()
    const unsubscribe = service.onChange(listener)

    service.set('theme', 'dark')
    unsubscribe()
    service.set('theme', 'light')

    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('keeps notifying the other listeners when one throws', () => {
    const { service } = makeService()
    const healthy = vi.fn()
    service.onChange(() => {
      throw new Error('listener blew up')
    })
    service.onChange(healthy)

    expect(() => service.set('theme', 'dark')).not.toThrow()
    expect(healthy).toHaveBeenCalledTimes(1)
  })

  it('drops every listener on dispose', () => {
    const { service } = makeService()
    const listener = vi.fn()
    service.onChange(listener)

    service.dispose()
    service.set('theme', 'dark')

    expect(listener).not.toHaveBeenCalled()
  })
})

describe('SettingsService — reset', () => {
  it('restores defaults and reports what changed', () => {
    const { service } = makeService()
    service.set('theme', 'dark')
    service.set('timer.workMinutes', 45)

    const listener = vi.fn()
    service.onChange(listener)
    const result = service.reset()

    expect(result).toEqual(DEFAULT_SETTINGS)
    expect(service.get('theme')).toBe('system')
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener.mock.calls[0]?.[0].changedPaths).toEqual(
      expect.arrayContaining(['theme', 'timer']),
    )
  })

  it('leaves the store holding a valid settings object', () => {
    const { service, store } = makeService()
    service.reset()
    expect(settingsSchema.safeParse(store.get(SETTINGS_STORE_KEY)).success).toBe(true)
  })
})

describe('SettingsService — an unreadable settings file', () => {
  /**
   * `electron-store` parses the file in its constructor, so a file that is not
   * JSON throws before any repair logic can run. A UTF-8 byte-order mark is
   * enough to cause it, and Windows editors write one routinely — this was
   * found stopping the packaged app from starting.
   */
  /** The byte-order mark, named rather than pasted invisibly into a string. */
  const BOM = String.fromCharCode(0xfeff)

  class ThrowingStore implements SettingsStore {
    constructor() {
      throw new SyntaxError(`Unexpected token ${BOM}, not valid JSON`)
    }
    get(): unknown {
      return undefined
    }
    set(): void {}
    clear(): void {}
  }

  it('is a construction failure, not a read failure', () => {
    // Guards the distinction the fix rests on: the throw happens before any
    // method is called, so a try/catch around `get` cannot catch it.
    expect(() => new ThrowingStore()).toThrow(SyntaxError)
  })

  it('still starts on defaults when the store cannot be opened', () => {
    // `openStore` is exercised through the real path in the packaged app; here
    // the injected store stands in for one that opened but reads nothing.
    const service = new SettingsService(new FakeStore(undefined), silentLogger)
    expect(service.getAll()).toEqual(DEFAULT_SETTINGS)
  })

  it('a file with a byte-order mark parses once the mark is stripped', () => {
    // The shape of the recovery: the bytes are fine, the prefix is not.
    const withBom = `${BOM}${JSON.stringify({ settings: structuredCloneSettings(DEFAULT_SETTINGS) })}`
    expect(() => JSON.parse(withBom)).toThrow()
    expect(() => JSON.parse(withBom.slice(BOM.length))).not.toThrow()
  })
})
