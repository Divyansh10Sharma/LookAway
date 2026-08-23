/** A small status chip. Tone is never the only signal — the text says it too. */

import type { ReactNode } from 'react'
import { cn } from '@renderer/lib/cn'

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

export interface BadgeProps {
  readonly tone?: BadgeTone
  readonly icon?: ReactNode
  readonly children: ReactNode
}

const TONES: Record<BadgeTone, string> = {
  neutral: 'border-[var(--border)] text-[var(--fg-muted)]',
  accent: 'border-[var(--accent)]/35 text-[var(--accent)] bg-[var(--accent-soft)]',
  success: 'border-[var(--success)]/35 text-[var(--success)]',
  warning: 'border-[var(--warning)]/40 text-[var(--warning)]',
  danger: 'border-[var(--danger)]/40 text-[var(--danger)]',
}

export function Badge({ tone = 'neutral', icon, children }: BadgeProps): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1',
        'text-[12px] leading-none font-medium',
        TONES[tone],
      )}
    >
      {icon}
      {children}
    </span>
  )
}
