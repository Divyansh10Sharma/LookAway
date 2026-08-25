/**
 * Building accelerators from key presses.
 *
 * This is the code between "the user pressed something" and "the OS is asked
 * to reserve it system-wide", so its failure modes are: producing a string
 * Electron rejects, and producing one that takes an ordinary key away from
 * every other application.
 */

import { describe, expect, it } from 'vitest'
import {
  buildAccelerator,
  displayAccelerator,
  isBareModifier,
  looksLikeAccelerator,
  normaliseKey,
} from '@shared/utils/accelerator'

/** A key press, with nothing held unless stated. */
function press(key: string, modifiers: Partial<Record<string, boolean>> = {}) {
  return {
    ctrlOrCmd: modifiers['ctrlOrCmd'] ?? false,
    alt: modifiers['alt'] ?? false,
    shift: modifiers['shift'] ?? false,
    meta: modifiers['meta'] ?? false,
    key,
  }
}

describe('normaliseKey', () => {
  it.each([
    ['a', 'A'],
    ['P', 'P'],
    ['1', '1'],
    [' ', 'Space'],
    ['ArrowUp', 'Up'],
    ['ArrowDown', 'Down'],
    ['Escape', 'Esc'],
    ['Enter', 'Return'],
    ['f5', 'F5'],
    ['+', 'Plus'],
  ])('maps %s to %s', (input, expected) => {
    expect(normaliseKey(input)).toBe(expected)
  })
})

describe('isBareModifier', () => {
  it.each(['Control', 'Ctrl', 'Alt', 'Shift', 'Meta', 'Super', 'Option', 'CmdOrCtrl'])(
    '%s is a modifier',
    (key) => {
      expect(isBareModifier(key)).toBe(true)
    },
  )

  it.each(['A', 'F5', 'Space', 'Escape'])('%s is not', (key) => {
    expect(isBareModifier(key)).toBe(false)
  })
})

describe('buildAccelerator', () => {
  it('builds the defaults this app ships with', () => {
    expect(buildAccelerator(press('p', { ctrlOrCmd: true, shift: true }))).toBe('CmdOrCtrl+Shift+P')
    expect(buildAccelerator(press('b', { ctrlOrCmd: true, shift: true }))).toBe('CmdOrCtrl+Shift+B')
  })

  it('writes modifiers in a stable order, whatever order they were pressed', () => {
    const first = buildAccelerator(press('k', { shift: true, alt: true, ctrlOrCmd: true }))
    const second = buildAccelerator(press('k', { ctrlOrCmd: true, alt: true, shift: true }))
    expect(first).toBe('CmdOrCtrl+Alt+Shift+K')
    expect(second).toBe(first)
  })

  it('treats Cmd and Ctrl as the same thing', () => {
    // A shortcut recorded on a Mac should be the one a Windows user expects.
    expect(buildAccelerator(press('o', { ctrlOrCmd: true }))).toBe('CmdOrCtrl+O')
  })

  it.each([
    ['a bare modifier', press('Shift', { shift: true })],
    ['nothing at all', press('')],
  ])('refuses %s', (_label, parts) => {
    expect(buildAccelerator(parts)).toBeNull()
  })

  it('refuses a plain key with no modifier', () => {
    // Registering this would take the letter A away from every application on
    // the machine, which nobody means to configure.
    expect(buildAccelerator(press('a'))).toBeNull()
    expect(buildAccelerator(press(' '))).toBeNull()
  })

  it('allows a function key on its own', () => {
    expect(buildAccelerator(press('F9'))).toBe('F9')
    expect(buildAccelerator(press('F12', { shift: true }))).toBe('Shift+F12')
  })

  it('maps the Windows or Super key when it is not standing in for Ctrl', () => {
    expect(buildAccelerator(press('l', { meta: true }))).toBe('Super+L')
  })

  it('produces something the validator accepts', () => {
    // The two halves have to agree, or the capture box records a shortcut that
    // the main process then refuses.
    const cases = [
      press('p', { ctrlOrCmd: true, shift: true }),
      press('F9'),
      press('ArrowUp', { alt: true }),
      press(' ', { ctrlOrCmd: true }),
    ]

    for (const parts of cases) {
      const accelerator = buildAccelerator(parts)
      expect(accelerator).not.toBeNull()
      expect(looksLikeAccelerator(accelerator as string)).toBe(true)
    }
  })
})

describe('looksLikeAccelerator', () => {
  it.each(['CmdOrCtrl+Shift+P', 'Alt+F4', 'F5', 'Super+Space'])('accepts %s', (value) => {
    expect(looksLikeAccelerator(value)).toBe(true)
  })

  it.each([
    ['an empty string', ''],
    ['whitespace', '   '],
    ['a trailing plus', 'Ctrl+'],
    ['a bare modifier', 'Shift'],
    ['a chain ending in a modifier', 'CmdOrCtrl+Shift'],
  ])('rejects %s', (_label, value) => {
    expect(looksLikeAccelerator(value)).toBe(false)
  })
})

describe('displayAccelerator', () => {
  it('uses symbols on a Mac', () => {
    expect(displayAccelerator('CmdOrCtrl+Shift+P', true)).toEqual(['⌘', '⇧', 'P'])
  })

  it('uses words elsewhere', () => {
    expect(displayAccelerator('CmdOrCtrl+Shift+P', false)).toEqual(['Ctrl', 'Shift', 'P'])
  })

  it('leaves ordinary keys alone', () => {
    expect(displayAccelerator('F9', false)).toEqual(['F9'])
  })
})
