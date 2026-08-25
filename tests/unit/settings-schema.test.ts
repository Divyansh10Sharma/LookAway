import { describe, expect, it } from 'vitest'
import { CURRENT_SETTINGS_VERSION, DEFAULT_SETTINGS, settingsSchema } from '@shared/schema/settings'
import { migrate, readVersion } from '@shared/schema/migrations'
import { parseSettings, structuredCloneSettings } from '@shared/schema/parse'
import {
  getSettingsValue,
  isSettingsPath,
  schemaForPath,
  withSettingsValue,
} from '@shared/schema/paths'

describe('settings schema', () => {
  it('accepts its own defaults', () => {
    expect(settingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true)
  })

  it('defaults match the values the spec calls for', () => {
    expect(DEFAULT_SETTINGS.timer.workMinutes).toBe(20)
    expect(DEFAULT_SETTINGS.timer.breakSeconds).toBe(20)
    expect(DEFAULT_SETTINGS.timer.preBreakWarningSeconds).toBe(30)
    expect(DEFAULT_SETTINGS.timer.idleResetSeconds).toBe(180)
    expect(DEFAULT_SETTINGS.timer.maxPostpones).toBe(3)
    expect(DEFAULT_SETTINGS.timer.strictMode).toBe(false)
    expect(DEFAULT_SETTINGS.timer.pauseOnFullscreen).toBe(true)
    expect(DEFAULT_SETTINGS.timer.onWakeBehavior).toBe('reset')
    expect(DEFAULT_SETTINGS.overlay.opacity).toBe(0.5)
    expect(DEFAULT_SETTINGS.overlay.size).toBe('expanded')
    expect(DEFAULT_SETTINGS.overlay.visible).toBe(true)
    expect(DEFAULT_SETTINGS.overlay.clickThrough).toBe(false)
    expect(DEFAULT_SETTINGS.glasses.enabled).toBe(false)
    expect(DEFAULT_SETTINGS.glasses.notifyWhen).toBe('absent')
    expect(DEFAULT_SETTINGS.glasses.intervalMinutes).toBe(5)
    expect(DEFAULT_SETTINGS.glasses.toastDurationMs).toBe(6000)
    expect(DEFAULT_SETTINGS.glasses.minToastGapMinutes).toBe(10)
    expect(DEFAULT_SETTINGS.launchAtLogin).toBe(false)
    expect(DEFAULT_SETTINGS.startTimerOnLaunch).toBe(true)
    expect(DEFAULT_SETTINGS.minimizeToTrayOnClose).toBe(true)
    expect(DEFAULT_SETTINGS.sound.enabled).toBe(true)
    expect(DEFAULT_SETTINGS.sound.volume).toBe(0.5)
    expect(DEFAULT_SETTINGS.setup.completed).toBe(false)
  })

  it.each([
    ['timer.workMinutes', 0],
    ['timer.workMinutes', 181],
    ['timer.breakSeconds', 4],
    ['timer.breakSeconds', 601],
    ['timer.idleResetSeconds', 29],
    ['timer.idleResetSeconds', 1801],
    ['timer.preBreakWarningSeconds', 121],
    ['overlay.opacity', 0.1],
    ['overlay.opacity', 1.5],
    ['glasses.intervalMinutes', 0],
    ['glasses.intervalMinutes', 61],
    ['sound.volume', 1.2],
  ])('rejects %s = %s as out of range', (path, value) => {
    const schema = schemaForPath(path as never)
    expect(schema).not.toBeNull()
    expect(schema?.safeParse(value).success).toBe(false)
  })

  it('rejects unknown enum members', () => {
    expect(schemaForPath('theme')?.safeParse('midnight').success).toBe(false)
    expect(schemaForPath('accent')?.safeParse('chartreuse').success).toBe(false)
    expect(schemaForPath('glasses.notifyWhen')?.safeParse('maybe').success).toBe(false)
    expect(schemaForPath('timer.onWakeBehavior')?.safeParse('nap').success).toBe(false)
    expect(schemaForPath('overlay.size')?.safeParse('huge').success).toBe(false)
  })
})

describe('settings paths', () => {
  it('recognises real paths and rejects invented ones', () => {
    expect(isSettingsPath('timer.workMinutes')).toBe(true)
    expect(isSettingsPath('overlay')).toBe(true)
    expect(isSettingsPath('setup.completed')).toBe(true)
    expect(isSettingsPath('glasses.calibration')).toBe(true)
    expect(isSettingsPath('timer.nope')).toBe(false)
    expect(isSettingsPath('nope.nope')).toBe(false)
    expect(isSettingsPath('')).toBe(false)
    expect(isSettingsPath('__proto__')).toBe(false)
    expect(isSettingsPath('timer.workMinutes.extra')).toBe(false)
    expect(isSettingsPath(42)).toBe(false)
    expect(isSettingsPath(null)).toBe(false)
  })

  it('reads nested and top-level values', () => {
    expect(getSettingsValue(DEFAULT_SETTINGS, 'timer.workMinutes')).toBe(20)
    expect(getSettingsValue(DEFAULT_SETTINGS, 'theme')).toBe('system')
    expect(getSettingsValue(DEFAULT_SETTINGS, 'timer')).toEqual(DEFAULT_SETTINGS.timer)
  })

  it('writes without mutating the input', () => {
    const before = structuredCloneSettings(DEFAULT_SETTINGS)
    const after = withSettingsValue(before, 'timer.workMinutes', 45)
    expect(after.timer.workMinutes).toBe(45)
    expect(before.timer.workMinutes).toBe(20)
    // Untouched sections keep their identity, so change diffing stays cheap.
    expect(after.overlay).toBe(before.overlay)
  })

  it('writes a whole section', () => {
    const after = withSettingsValue(DEFAULT_SETTINGS, 'sound', { enabled: false, volume: 0.2 })
    expect(after.sound).toEqual({ enabled: false, volume: 0.2 })
    expect(DEFAULT_SETTINGS.sound.enabled).toBe(true)
  })
})

describe('migrations', () => {
  it('treats a store with no usable version as v0', () => {
    expect(readVersion({})).toBe(0)
    expect(readVersion({ version: 'two' })).toBe(0)
    expect(readVersion({ version: -1 })).toBe(0)
    expect(readVersion({ version: 1.5 })).toBe(0)
    expect(readVersion({ version: 1 })).toBe(1)
  })

  it('stamps the current version onto a legacy store', () => {
    const outcome = migrate({ theme: 'dark' })
    expect(outcome.fromVersion).toBe(0)
    expect(outcome.toVersion).toBe(CURRENT_SETTINGS_VERSION)
    expect(outcome.data['version']).toBe(CURRENT_SETTINGS_VERSION)
    expect(outcome.data['theme']).toBe('dark')
    expect(outcome.fromFuture).toBe(false)
  })

  it('runs every step of the chain, not just the first', () => {
    // A v0 store has to pass through v1 before it can reach v2.
    expect(CURRENT_SETTINGS_VERSION).toBeGreaterThan(1)
    const outcome = migrate({})
    expect(outcome.data['version']).toBe(CURRENT_SETTINGS_VERSION)
  })

  it('leaves a store from a newer build alone and flags it', () => {
    const outcome = migrate({ version: 99, theme: 'dark' })
    expect(outcome.fromFuture).toBe(true)
    expect(outcome.data['version']).toBe(99)
  })

  it('marks an existing v1 user as having seen the one-time hints', () => {
    // Someone upgrading has been running the app for a while; explaining where
    // it went when minimised would be noise, not help.
    const outcome = migrate({ version: 1, theme: 'dark' })
    // The chain runs to the end, not just one step.
    expect(outcome.data['version']).toBe(CURRENT_SETTINGS_VERSION)
    expect(outcome.data['hints']).toEqual({
      trayBalloonShown: true,
      overlayCoachMarkShown: true,
    })
  })

  it('leaves hints a v1 store somehow already had', () => {
    const outcome = migrate({ version: 1, hints: { trayBalloonShown: false } })
    expect((outcome.data['hints'] as Record<string, unknown>)['trayBalloonShown']).toBe(false)
  })

  it('does not mark hints as seen for a fresh install', () => {
    // A brand-new store never goes through the migration at all.
    expect(DEFAULT_SETTINGS.hints).toEqual({
      trayBalloonShown: false,
      overlayCoachMarkShown: false,
    })
  })

  it('carries a v0 store all the way to the current version', () => {
    const outcome = migrate({ theme: 'dark' })
    expect(outcome.fromVersion).toBe(0)
    expect(outcome.data['version']).toBe(CURRENT_SETTINGS_VERSION)
    expect(outcome.data['hints']).toBeDefined()
  })

  it('defaults screen-capture hiding to off for an upgrading user', () => {
    // Silently changing what someone's screen shares look like would be a
    // surprise, so this starts off for everyone.
    const outcome = migrate({ version: 2, overlay: { visible: true } })
    expect(outcome.data['version']).toBe(CURRENT_SETTINGS_VERSION)
    expect((outcome.data['overlay'] as Record<string, unknown>)['excludeFromCapture']).toBe(false)
    // And it keeps what was already there.
    expect((outcome.data['overlay'] as Record<string, unknown>)['visible']).toBe(true)
  })

  it('is a no-op for a store already at the current version', () => {
    const input = { version: CURRENT_SETTINGS_VERSION, theme: 'light' }
    const outcome = migrate(input)
    expect(outcome.fromVersion).toBe(CURRENT_SETTINGS_VERSION)
    expect(outcome.data['theme']).toBe('light')
  })
})

describe('parseSettings', () => {
  it('round-trips valid settings unchanged', () => {
    const result = parseSettings(structuredCloneSettings(DEFAULT_SETTINGS))
    expect(result.clean).toBe(true)
    expect(result.repairedPaths).toEqual([])
    expect(result.settings).toEqual(DEFAULT_SETTINGS)
  })

  it.each([
    ['null', null],
    ['a string', 'not settings'],
    ['a number', 42],
    ['an array', [1, 2, 3]],
    ['undefined', undefined],
  ])('falls back to defaults for %s', (_label, input) => {
    const result = parseSettings(input)
    expect(result.settings).toEqual(DEFAULT_SETTINGS)
    expect(result.clean).toBe(false)
  })

  it('keeps every valid field when one field is corrupt', () => {
    const corrupt = structuredCloneSettings(DEFAULT_SETTINGS)
    corrupt.theme = 'dark'
    corrupt.timer.workMinutes = 45
    // Deliberately writing a value the schema forbids.
    ;(corrupt.timer as Record<string, unknown>)['breakSeconds'] = 'twenty'

    const result = parseSettings(corrupt)

    expect(result.settings.theme).toBe('dark')
    expect(result.settings.timer.workMinutes).toBe(45)
    expect(result.settings.timer.breakSeconds).toBe(DEFAULT_SETTINGS.timer.breakSeconds)
    expect(result.repairedPaths).toEqual(['timer.breakSeconds'])
  })

  it('replaces a whole section that is not an object', () => {
    const corrupt = { ...structuredCloneSettings(DEFAULT_SETTINGS), overlay: 'gone' }
    const result = parseSettings(corrupt)
    expect(result.settings.overlay).toEqual(DEFAULT_SETTINGS.overlay)
    expect(result.repairedPaths).toContain('overlay')
  })

  it('fills in fields that a partial store is missing', () => {
    const result = parseSettings({ version: 1, theme: 'light' })
    expect(result.settings.theme).toBe('light')
    expect(result.settings.timer).toEqual(DEFAULT_SETTINGS.timer)
    expect(result.settings.glasses).toEqual(DEFAULT_SETTINGS.glasses)
  })

  it('migrates and validates an unversioned legacy store in one pass', () => {
    const result = parseSettings({ theme: 'dark', timer: { workMinutes: 30 } })
    expect(result.settings.version).toBe(CURRENT_SETTINGS_VERSION)
    expect(result.settings.theme).toBe('dark')
    expect(result.settings.timer.workMinutes).toBe(30)
    expect(result.settings.timer.breakSeconds).toBe(DEFAULT_SETTINGS.timer.breakSeconds)
  })

  it('keeps a valid overlay position map and drops a corrupt one', () => {
    const good = parseSettings({
      version: 1,
      overlay: { positions: { 'layout-a': { x: 10, y: 20, displayId: 1 } } },
    })
    expect(good.settings.overlay.positions['layout-a']).toEqual({ x: 10, y: 20, displayId: 1 })

    const bad = parseSettings({
      version: 1,
      overlay: { positions: { 'layout-a': { x: 'left', y: 20, displayId: 1 } } },
    })
    expect(bad.settings.overlay.positions).toEqual({})
    expect(bad.repairedPaths).toContain('overlay.positions')
  })

  it('survives deeply malformed input without throwing', () => {
    const inputs: unknown[] = [
      { timer: null, overlay: [], glasses: 0, sound: false },
      { version: Number.NaN },
      { setup: { completed: 'yes' } },
      { overlay: { positions: { main: { x: 'a', y: 'b', displayId: null } } } },
      { glasses: { calibration: { thresholds: 'nope', margin: 1, calibratedAt: 'now' } } },
      { shortcuts: { toggleTimer: 42 } },
    ]
    for (const input of inputs) {
      expect(() => parseSettings(input)).not.toThrow()
      const { settings } = parseSettings(input)
      expect(settingsSchema.safeParse(settings).success).toBe(true)
    }
  })
})
