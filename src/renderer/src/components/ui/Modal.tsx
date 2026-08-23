/**
 * A modal dialog.
 *
 * Built on `<dialog>`, which brings the focus trap, the Escape handling and
 * the inert backdrop with it — all things a hand-rolled overlay gets subtly
 * wrong. Used only for confirming something destructive.
 */

import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from '@renderer/lib/cn'
import { Button } from './Button'

export interface ModalProps {
  readonly open: boolean
  readonly title: string
  readonly description?: string
  readonly confirmLabel: string
  readonly confirmVariant?: 'primary' | 'danger'
  readonly onConfirm: () => void
  readonly onCancel: () => void
  readonly children?: ReactNode
}

export function Modal({
  open,
  title,
  description,
  confirmLabel,
  confirmVariant = 'primary',
  onConfirm,
  onCancel,
  children,
}: ModalProps): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
      className={cn(
        'm-auto w-[26rem] max-w-[calc(100vw-2rem)] rounded-[var(--radius-card)] p-0',
        'border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--fg)]',
        'backdrop:bg-black/45 backdrop:backdrop-blur-sm',
      )}
    >
      <div className="p-5">
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        {description ? (
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--fg-muted)]">{description}</p>
        ) : null}
        {children ? <div className="mt-4">{children}</div> : null}
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant={confirmVariant} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  )
}
