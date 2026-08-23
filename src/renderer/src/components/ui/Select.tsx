/**
 * A dropdown.
 *
 * A native `<select>` under custom styling: it gets keyboard navigation, type-
 * ahead, screen-reader support and the platform's own popup behaviour for
 * free, none of which a div-based menu would match without a great deal of
 * code (SPEC.md §8 asks for full keyboard navigation).
 */

import { ChevronDown } from 'lucide-react'
import { cn } from '@renderer/lib/cn'

export interface SelectOption<T extends string> {
  readonly value: T
  readonly label: string
}

export interface SelectProps<T extends string> {
  readonly id?: string
  readonly label: string
  readonly value: T
  readonly options: ReadonlyArray<SelectOption<T>>
  readonly disabled?: boolean
  readonly onChange: (value: T) => void
}

export function Select<T extends string>({
  id,
  label,
  value,
  options,
  disabled = false,
  onChange,
}: SelectProps<T>): React.JSX.Element {
  return (
    <div className="relative inline-flex items-center">
      <select
        id={id}
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as T)}
        className={cn(
          'h-9 appearance-none rounded-[var(--radius-control)] border border-[var(--border)]',
          'bg-[var(--bg-elevated)] py-0 pr-8 pl-3 text-sm',
          'transition-colors duration-150 hover:border-[var(--border-strong)]',
          'disabled:pointer-events-none disabled:opacity-45',
        )}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-2.5 h-4 w-4 text-[var(--fg-subtle)]"
        aria-hidden
      />
    </div>
  )
}
