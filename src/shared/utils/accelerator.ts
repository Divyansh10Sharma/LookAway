/**
 * Turning a key press into an Electron accelerator, and judging whether a
 * string is one.
 *
 * Pure, and shared: the renderer builds accelerators here when the user
 * records a new shortcut, and the main process validates them here before
 * handing anything to the OS. One definition, so the key-capture box cannot
 * produce a string that `globalShortcut` then rejects.
 */

/** Modifier names, in the order Electron writes them. */
const MODIFIER_ORDER = ['CmdOrCtrl', 'Alt', 'Shift', 'Super'] as const

/** Keys that are only ever modifiers, and never a shortcut on their own. */
const BARE_MODIFIERS =
  /^(cmd|command|control|ctrl|cmdorctrl|commandorcontrol|alt|option|altgraph|shift|super|meta|os)$/i

/**
 * The Electron name for a `KeyboardEvent.key`.
 *
 * Most keys pass through with their case normalised. The exceptions are the
 * ones whose DOM name differs from Electron's, and they have to be listed
 * because getting one wrong produces a shortcut that silently never fires.
 */
const KEY_NAMES: Record<string, string> = {
  ' ': 'Space',
  arrowup: 'Up',
  arrowdown: 'Down',
  arrowleft: 'Left',
  arrowright: 'Right',
  escape: 'Esc',
  enter: 'Return',
  delete: 'Delete',
  backspace: 'Backspace',
  tab: 'Tab',
  '+': 'Plus',
}

/** Normalises one key to the name Electron expects. */
export function normaliseKey(key: string): string {
  const mapped = KEY_NAMES[key.toLowerCase()]
  if (mapped) return mapped

  // Single characters are upper-cased: Electron accepts "A", not "a".
  if (key.length === 1) return key.toUpperCase()

  // Function keys and the rest already match, bar their capitalisation.
  return key.charAt(0).toUpperCase() + key.slice(1)
}

/** True when a key press is nothing but a modifier being held. */
export function isBareModifier(key: string): boolean {
  return BARE_MODIFIERS.test(key)
}

export interface AcceleratorParts {
  readonly ctrlOrCmd: boolean
  readonly alt: boolean
  readonly shift: boolean
  readonly meta: boolean
  readonly key: string
}

/**
 * Builds an accelerator from a key press.
 *
 * Returns null when the press cannot be one: a bare modifier, or a plain key
 * with nothing held. A global shortcut with no modifier would swallow that key
 * everywhere on the system, which is never what someone means to configure.
 *
 * `Ctrl` and `Cmd` both become `CmdOrCtrl`, so a shortcut recorded on one
 * platform is the shortcut a user of the other would expect.
 */
export function buildAccelerator(parts: AcceleratorParts): string | null {
  if (parts.key === '' || isBareModifier(parts.key)) return null

  const modifiers: string[] = []
  // On macOS `metaKey` is Command; elsewhere it is the Windows or Super key.
  if (parts.ctrlOrCmd) modifiers.push('CmdOrCtrl')
  if (parts.alt) modifiers.push('Alt')
  if (parts.shift) modifiers.push('Shift')
  if (parts.meta && !parts.ctrlOrCmd) modifiers.push('Super')

  const key = normaliseKey(parts.key)

  // Function keys are usable alone; ordinary characters are not.
  const standalone = /^F\d{1,2}$/.test(key)
  if (modifiers.length === 0 && !standalone) return null

  const ordered = MODIFIER_ORDER.filter((name) => modifiers.includes(name))
  return [...ordered, key].join('+')
}

/**
 * A rough sanity check before a string is handed to the OS.
 *
 * Electron *throws* on a malformed accelerator rather than returning false, and
 * an exception during bootstrap over a bad value in a settings file would be a
 * poor trade. Anything that passes this and still fails is reported as invalid.
 */
export function looksLikeAccelerator(value: string): boolean {
  if (value.trim() === '') return false

  const parts = value.split('+').map((part) => part.trim())
  if (parts.some((part) => part === '')) return false

  const last = parts[parts.length - 1] ?? ''
  return !isBareModifier(last)
}

/** How an accelerator should read on this platform. */
export function displayAccelerator(accelerator: string, isMac: boolean): string[] {
  return accelerator
    .split('+')
    .filter(Boolean)
    .map((part) => {
      if (part === 'CmdOrCtrl') return isMac ? '⌘' : 'Ctrl'
      if (part === 'Alt') return isMac ? '⌥' : 'Alt'
      if (part === 'Shift') return isMac ? '⇧' : 'Shift'
      if (part === 'Super') return isMac ? '⌃' : 'Win'
      return part
    })
}
