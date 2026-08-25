/**
 * Records a keyboard shortcut by listening for one.
 *
 * Click it, press the combination, and it is saved. Escape cancels, Backspace
 * clears. Typing an accelerator into a text box is possible but nobody knows
 * the syntax — `CmdOrCtrl+Shift+P` is not a thing anyone should have to spell
 * (SPEC.md §7).
 *
 * While recording it swallows every key press, including ones the browser or
 * the OS would otherwise act on, so recording `Ctrl+W` does not close the
 * window on the way past.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Keyboard, X } from 'lucide-react'
import { buildAccelerator, displayAccelerator, isBareModifier } from '@shared/utils/accelerator'
import { cn } from '@renderer/lib/cn'

export interface ShortcutInputProps {
  readonly id?: string
  readonly label: string
  readonly value: string
  /** Called with a new accelerator once one has been recorded. */
  readonly onChange: (accelerator: string) => void
  /** Shown under the control when this shortcut is not currently working. */
  readonly problem?: string | null
}

export function ShortcutInput({
  id,
  label,
  value,
  onChange,
  problem,
}: ShortcutInputProps): React.JSX.Element {
  const [recording, setRecording] = useState(false)
  const [held, setHeld] = useState<string[]>([])
  const buttonRef = useRef<HTMLButtonElement>(null)
  const isMac = navigator.userAgent.includes('Mac')

  const stop = useCallback(() => {
    setRecording(false)
    setHeld([])
  }, [])

  useEffect(() => {
    if (!recording) return

    const onKeyDown = (event: KeyboardEvent): void => {
      // Nothing typed while recording should reach the app, or the OS.
      event.preventDefault()
      event.stopPropagation()

      if (event.key === 'Escape') {
        stop()
        return
      }

      // Show the modifiers as they go down, so the control feels live.
      if (isBareModifier(event.key)) {
        setHeld(
          displayAccelerator(
            [
              event.ctrlKey || event.metaKey ? 'CmdOrCtrl' : '',
              event.altKey ? 'Alt' : '',
              event.shiftKey ? 'Shift' : '',
            ]
              .filter(Boolean)
              .join('+'),
            isMac,
          ),
        )
        return
      }

      const accelerator = buildAccelerator({
        ctrlOrCmd: event.ctrlKey || event.metaKey,
        alt: event.altKey,
        shift: event.shiftKey,
        meta: event.metaKey,
        key: event.key,
      })

      // A plain letter with no modifier would take that key over the whole
      // system; `buildAccelerator` returns null and recording simply continues.
      if (!accelerator) return

      onChange(accelerator)
      stop()
      buttonRef.current?.blur()
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [recording, onChange, stop, isMac])

  const keys = recording ? held : displayAccelerator(value, isMac)

  return (
    <div className="flex flex-col items-end gap-1.5">
      <button
        ref={buttonRef}
        id={id}
        type="button"
        aria-label={
          recording ? `Recording a new shortcut for ${label}. Press Escape to cancel.` : label
        }
        onClick={() => (recording ? stop() : setRecording(true))}
        onBlur={stop}
        className={cn(
          'inline-flex h-9 min-w-[9.5rem] items-center justify-center gap-1.5 rounded-[var(--radius-control)]',
          'border px-3 text-sm transition-colors duration-150',
          recording
            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
            : 'border-[var(--border)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]',
        )}
      >
        {recording && keys.length === 0 ? (
          <span className="flex items-center gap-1.5 text-[13px] text-[var(--fg-muted)]">
            <Keyboard className="h-3.5 w-3.5" aria-hidden />
            Press keys…
          </span>
        ) : (
          keys.map((key, index) => (
            <kbd
              key={`${key}-${index}`}
              className={cn(
                'rounded-md border border-[var(--border)] bg-[var(--bg-sunken)]',
                'px-1.5 py-0.5 font-sans text-[11px] font-medium text-[var(--fg-muted)]',
              )}
            >
              {key}
            </kbd>
          ))
        )}
      </button>

      {problem ? (
        <p className="flex items-center gap-1.5 text-[12px] text-[var(--warning)]" role="status">
          <X className="h-3 w-3 shrink-0" aria-hidden />
          {problem}
        </p>
      ) : recording ? (
        <p className="text-[12px] text-[var(--fg-subtle)]">Esc to cancel</p>
      ) : (
        <p className="flex items-center gap-1.5 text-[12px] text-[var(--success)]">
          <Check className="h-3 w-3 shrink-0" aria-hidden />
          Working
        </p>
      )}
    </div>
  )
}
