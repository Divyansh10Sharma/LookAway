/**
 * The pacing animation at the centre of the break screen.
 *
 * A four-second cycle — roughly a calm breath — that the user's own breathing
 * tends to fall into without being told to. Driven entirely by CSS so it costs
 * nothing per frame, and reduced to a still circle when the user has asked for
 * less motion.
 */

import { cn } from '@renderer/lib/cn'

export interface BreathingCircleProps {
  readonly color: string
  readonly size: number
  readonly children?: React.ReactNode
}

export function BreathingCircle({
  color,
  size,
  children,
}: BreathingCircleProps): React.JSX.Element {
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <div
        className={cn('breathe absolute inset-0 rounded-full')}
        style={{ background: `radial-gradient(circle, ${color}2e 0%, ${color}00 68%)` }}
        aria-hidden="true"
      />
      <div
        className={cn('breathe-ring absolute rounded-full border')}
        style={{
          width: size * 0.62,
          height: size * 0.62,
          borderColor: `${color}55`,
        }}
        aria-hidden="true"
      />
      {children}
    </div>
  )
}
