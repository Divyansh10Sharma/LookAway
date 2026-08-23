/**
 * A progress ring.
 *
 * The dashboard's hero uses this at 200px; the same component draws the small
 * rings in the stat cards. The arc is animated by a CSS transition rather than
 * a frame loop, for the reason set out in `overlay/ProgressRing.tsx`.
 */

import type { ReactNode } from 'react'
import { cn } from '@renderer/lib/cn'

export interface RingProps {
  /** 0–1 of the interval still to run. The arc shows what is left. */
  readonly fraction: number
  readonly size: number
  readonly thickness?: number
  readonly color?: string
  readonly transitionMs?: number
  readonly className?: string
  readonly children?: ReactNode
}

export function Ring({
  fraction,
  size,
  thickness = 8,
  color = 'var(--accent)',
  transitionMs = 1000,
  className,
  children,
}: RingProps): React.JSX.Element {
  const radius = (size - thickness) / 2
  const circumference = 2 * Math.PI * radius
  const clamped = Math.min(Math.max(fraction, 0), 1)

  return (
    <div
      className={cn('relative shrink-0', className)}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block -rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--track)"
          strokeWidth={thickness}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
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
