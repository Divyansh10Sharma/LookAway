/**
 * A numeric setting: a slider and a number box, side by side.
 *
 * SPEC.md §8 asks for both on every numeric setting, and they serve different
 * users — the slider for "a bit more than that", the box for "exactly 25".
 *
 * Neither commits on every keystroke. Dragging a slider fires dozens of
 * changes a second and each one would be a validated write and a disk flush,
 * so the value is held locally while the pointer is down and committed on
 * release. The number box commits on blur or Enter, which also lets a
 * half-typed "2" on its way to "25" not be rejected as out of range.
 */

import { useState } from 'react'
import { cn } from '@renderer/lib/cn'

export interface SliderProps {
  readonly id: string
  readonly label: string
  readonly value: number
  readonly min: number
  readonly max: number
  readonly step?: number
  /** Appended to the number box, e.g. `min` or `%`. */
  readonly unit?: string
  readonly disabled?: boolean
  readonly onCommit: (value: number) => void
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export function Slider({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  disabled = false,
  onCommit,
}: SliderProps): React.JSX.Element {
  const [dragging, setDragging] = useState(false)
  const [live, setLive] = useState(value)
  const [text, setText] = useState(String(value))
  const [lastCommitted, setLastCommitted] = useState(value)

  // Follow the committed value, except while the user is mid-gesture. Adjusted
  // during render rather than in an effect: React's own recommended shape for
  // "reset state when a prop changes", and it avoids a second paint showing
  // the stale value.
  if (value !== lastCommitted && !dragging) {
    setLastCommitted(value)
    setLive(value)
    setText(String(value))
  }

  const commitText = (): void => {
    const parsed = Number.parseFloat(text)
    if (Number.isNaN(parsed)) {
      setText(String(value))
      return
    }
    const next = clamp(Math.round(parsed / step) * step, min, max)
    setText(String(next))
    setLive(next)
    if (next !== value) onCommit(next)
  }

  const percent = max > min ? ((live - min) / (max - min)) * 100 : 0

  return (
    <div className="flex items-center gap-3">
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={live}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={unit ? `${live} ${unit}` : String(live)}
        onChange={(event) => {
          setDragging(true)
          setLive(Number(event.target.value))
        }}
        onPointerUp={() => {
          setDragging(false)
          if (live !== value) onCommit(live)
        }}
        onKeyUp={() => {
          setDragging(false)
          if (live !== value) onCommit(live)
        }}
        onBlur={() => {
          setDragging(false)
          if (live !== value) onCommit(live)
        }}
        className={cn('lookaway-slider w-40', disabled && 'pointer-events-none opacity-45')}
        style={{ '--fill': `${percent}%` } as React.CSSProperties}
      />

      <div
        className={cn(
          'flex h-8 items-center rounded-[10px] border border-[var(--border)]',
          'bg-[var(--bg-sunken)] pr-2 pl-2.5 focus-within:border-[var(--accent)]',
          disabled && 'opacity-45',
        )}
      >
        <input
          type="text"
          inputMode="numeric"
          value={text}
          disabled={disabled}
          aria-label={`${label}, exact value`}
          onChange={(event) => setText(event.target.value)}
          onBlur={commitText}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commitText()
              event.currentTarget.blur()
            }
            if (event.key === 'Escape') setText(String(value))
          }}
          className="tnum w-9 bg-transparent text-right text-sm outline-none"
        />
        {unit ? (
          <span className="ml-1 text-[12px] text-[var(--fg-subtle)] select-none">{unit}</span>
        ) : null}
      </div>
    </div>
  )
}
