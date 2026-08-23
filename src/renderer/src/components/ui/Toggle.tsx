/**
 * A switch.
 *
 * Built on a real `<button role="switch">` rather than a styled checkbox, so
 * it announces its state to a screen reader and takes keyboard focus like any
 * other control. State is never carried by colour alone — the knob moves.
 */

import { cn } from '@renderer/lib/cn'

export interface ToggleProps {
  readonly checked: boolean
  readonly onChange: (checked: boolean) => void
  readonly id?: string
  readonly label: string
  readonly disabled?: boolean
}

export function Toggle({
  checked,
  onChange,
  id,
  label,
  disabled = false,
}: ToggleProps): React.JSX.Element {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-10 shrink-0 items-center rounded-full',
        'transition-colors duration-150 disabled:pointer-events-none disabled:opacity-45',
        checked ? 'bg-[var(--accent)]' : 'bg-[var(--track)]',
      )}
    >
      <span
        className={cn(
          'absolute h-4.5 w-4.5 rounded-full bg-white shadow-sm',
          'transition-transform duration-150 ease-out',
          checked ? 'translate-x-[19px]' : 'translate-x-[3px]',
        )}
      />
    </button>
  )
}
