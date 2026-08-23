/**
 * The countdown ring.
 *
 * The arc is animated entirely by CSS. React sets a new `stroke-dashoffset`
 * about once a second, when the main process broadcasts, and a linear
 * transition of the same length carries the arc between the two values. No
 * animation frame loop, no interval, no JavaScript running between updates —
 * which is what keeps the widget at effectively zero idle CPU (SPEC.md §11).
 *
 * The ring is keyed by phase by its caller, so a phase change re-mounts it and
 * the arc jumps to its new position instead of sliding there.
 */

import { cn } from '@renderer/lib/cn'

export interface ProgressRingProps {
  /** 0–1 of the interval still to run. The arc shows what is left. */
  readonly fraction: number
  readonly color: string
  readonly diameter: number
  readonly thickness: number
  /** How long the arc takes to reach the new value. Zero disables the slide. */
  readonly transitionMs: number
  readonly pulsing?: boolean
  readonly children?: React.ReactNode
}

export function ProgressRing({
  fraction,
  color,
  diameter,
  thickness,
  transitionMs,
  pulsing = false,
  children,
}: ProgressRingProps): React.JSX.Element {
  const radius = (diameter - thickness) / 2
  const circumference = 2 * Math.PI * radius
  const clamped = Math.min(Math.max(fraction, 0), 1)

  return (
    <div
      className="relative shrink-0"
      style={{ width: diameter, height: diameter }}
      aria-hidden="true"
    >
      <svg
        width={diameter}
        height={diameter}
        viewBox={`0 0 ${diameter} ${diameter}`}
        className={cn('block -rotate-90', pulsing && 'ring-pulse')}
      >
        <circle
          cx={diameter / 2}
          cy={diameter / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth={thickness}
        />
        <circle
          cx={diameter / 2}
          cy={diameter / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped)}
          style={{
            transition: transitionMs > 0 ? `stroke-dashoffset ${transitionMs}ms linear` : 'none',
          }}
        />
      </svg>
      {children ? <div className="absolute inset-0 grid place-items-center">{children}</div> : null}
    </div>
  )
}
