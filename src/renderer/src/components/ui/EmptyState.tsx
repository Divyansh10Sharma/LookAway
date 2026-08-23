/**
 * The designed version of "there is nothing here".
 *
 * SPEC.md §8: empty and error states are designed, not default. Every one of
 * them says what happened, and what the user can do about it.
 */

import type { ReactNode } from 'react'
import { cn } from '@renderer/lib/cn'

export interface EmptyStateProps {
  readonly icon: ReactNode
  readonly title: string
  readonly description: string
  readonly action?: ReactNode
  readonly tone?: 'neutral' | 'danger'
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  tone = 'neutral',
}: EmptyStateProps): React.JSX.Element {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <div
        className={cn(
          'grid h-11 w-11 place-items-center rounded-full',
          tone === 'danger'
            ? 'bg-[var(--danger)]/10 text-[var(--danger)]'
            : 'bg-[var(--bg-sunken)] text-[var(--fg-subtle)]',
        )}
      >
        {icon}
      </div>
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-[var(--fg-muted)]">
          {description}
        </p>
      </div>
      {action}
    </div>
  )
}
