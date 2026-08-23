/**
 * A segmented control.
 *
 * Follows the ARIA tabs pattern: arrow keys move between tabs, and only the
 * selected one is in the tab order, so a keyboard user tabs past the whole
 * group rather than through each option.
 */

import { useRef } from 'react'
import { cn } from '@renderer/lib/cn'

export interface TabOption<T extends string> {
  readonly value: T
  readonly label: string
}

export interface TabsProps<T extends string> {
  readonly label: string
  readonly value: T
  readonly options: ReadonlyArray<TabOption<T>>
  readonly onChange: (value: T) => void
}

export function Tabs<T extends string>({
  label,
  value,
  options,
  onChange,
}: TabsProps<T>): React.JSX.Element {
  const container = useRef<HTMLDivElement>(null)

  const move = (delta: number): void => {
    const index = options.findIndex((option) => option.value === value)
    const next = options[(index + delta + options.length) % options.length]
    if (!next) return
    onChange(next.value)
    const buttons = container.current?.querySelectorAll('button')
    buttons?.[options.indexOf(next)]?.focus()
  }

  return (
    <div
      ref={container}
      role="tablist"
      aria-label={label}
      className="inline-flex gap-0.5 rounded-[var(--radius-control)] bg-[var(--bg-sunken)] p-0.5"
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          move(1)
        }
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          move(-1)
        }
      }}
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              'rounded-[10px] px-3 py-1.5 text-[13px] font-medium transition-colors duration-150',
              selected
                ? 'bg-[var(--bg-elevated)] text-[var(--fg)] shadow-sm'
                : 'text-[var(--fg-muted)] hover:text-[var(--fg)]',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
