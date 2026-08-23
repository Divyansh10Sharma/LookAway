/**
 * A hover and focus tooltip.
 *
 * Appears on focus as well as hover, so it is reachable by keyboard, and is
 * wired with `aria-describedby` so the text is announced rather than merely
 * drawn. Used for explaining *why* a control is disabled, which is the case
 * that most needs it.
 */

import { useId, useState, type ReactElement, type ReactNode } from 'react'
import { cn } from '@renderer/lib/cn'

export interface TooltipProps {
  readonly content: ReactNode
  readonly children: ReactElement
  readonly side?: 'top' | 'bottom'
}

export function Tooltip({ content, children, side = 'top' }: TooltipProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const id = useId()

  return (
    <span
      className="relative inline-flex"
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onFocusCapture={() => setOpen(true)}
      onBlurCapture={() => setOpen(false)}
    >
      <span aria-describedby={open ? id : undefined} className="inline-flex">
        {children}
      </span>
      {open ? (
        <span
          id={id}
          role="tooltip"
          className={cn(
            'pointer-events-none absolute left-1/2 z-50 w-max max-w-[15rem] -translate-x-1/2',
            'rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1.5',
            'text-[12px] leading-snug text-[var(--fg-muted)] shadow-lg',
            side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
          )}
        >
          {content}
        </span>
      ) : null}
    </span>
  )
}
