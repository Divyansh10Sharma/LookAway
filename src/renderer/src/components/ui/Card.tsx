/**
 * The surface everything sits on: a hairline border and a soft background,
 * rather than a heavy shadow (SPEC.md §8).
 */

import type { ReactNode } from 'react'
import { cn } from '@renderer/lib/cn'

export interface CardProps {
  readonly children: ReactNode
  readonly className?: string
}

export function Card({ children, className }: CardProps): React.JSX.Element {
  return (
    <section
      className={cn(
        'rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--bg-elevated)]',
        className,
      )}
    >
      {children}
    </section>
  )
}

export interface CardHeaderProps {
  readonly title: string
  readonly description?: string
  readonly action?: ReactNode
}

export function CardHeader({ title, description, action }: CardHeaderProps): React.JSX.Element {
  return (
    <header className="flex items-start justify-between gap-4 px-5 pt-4 pb-3">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
        {description ? (
          <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--fg-muted)]">{description}</p>
        ) : null}
      </div>
      {action}
    </header>
  )
}

/**
 * One setting: a label, a line explaining what it does, and its control.
 *
 * Every settings row in the app is this shape, which is what makes a long
 * settings page scannable rather than a wall of switches.
 */
export interface SettingRowProps {
  readonly label: string
  readonly description?: string
  readonly control: ReactNode
  readonly htmlFor?: string
  /** Rendered under the row — an inline warning, or a dependent control. */
  readonly children?: ReactNode
}

export function SettingRow({
  label,
  description,
  control,
  htmlFor,
  children,
}: SettingRowProps): React.JSX.Element {
  return (
    <div className="border-t border-[var(--border)] px-5 py-3.5 first:border-t-0">
      <div className="flex items-center justify-between gap-6">
        <div className="min-w-0">
          <label
            htmlFor={htmlFor}
            className={cn('block text-sm font-medium', htmlFor && 'cursor-pointer')}
          >
            {label}
          </label>
          {description ? (
            <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--fg-muted)]">
              {description}
            </p>
          ) : null}
        </div>
        <div className="shrink-0">{control}</div>
      </div>
      {children ? <div className="mt-3">{children}</div> : null}
    </div>
  )
}
