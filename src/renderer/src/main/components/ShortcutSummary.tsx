/**
 * The keyboard shortcuts, and an honest note when one of them is not working.
 *
 * A global shortcut can fail because another application already owns the
 * combination. SPEC.md §7 asks for an inline warning rather than silence, and
 * this is it: the row shows what went wrong and says what to do about it.
 */

import { useEffect, useState } from 'react'
import { AlertTriangle, Keyboard } from 'lucide-react'
import type { ShortcutStatus } from '@shared/types/shortcuts'
import { ipc } from '@renderer/lib/ipc'
import { cn } from '@renderer/lib/cn'
import { Card, CardHeader } from '@renderer/components/ui'

const LABELS: Record<string, string> = {
  toggleTimer: 'Pause or resume',
  breakNow: 'Take a break now',
  skipBreak: 'Skip the next break',
  toggleOverlay: 'Show or hide the overlay',
}

const PROBLEMS: Record<string, string> = {
  'taken-by-another-app': 'Another app already uses this combination. Pick a different one.',
  duplicate: 'Two actions are set to the same combination.',
  invalid: 'This is not a shortcut the system will accept.',
}

/** Renders an accelerator as separate keycaps. */
function KeyCaps({ accelerator }: { accelerator: string }): React.JSX.Element {
  const parts = accelerator.split('+').filter(Boolean)
  const isMac = navigator.userAgent.includes('Mac')

  return (
    <span className="flex items-center gap-1">
      {parts.map((part, index) => (
        <kbd
          key={`${part}-${index}`}
          className={cn(
            'rounded-md border border-[var(--border)] bg-[var(--bg-sunken)]',
            'px-1.5 py-0.5 font-sans text-[11px] font-medium text-[var(--fg-muted)]',
          )}
        >
          {part === 'CmdOrCtrl' ? (isMac ? '⌘' : 'Ctrl') : part}
        </kbd>
      ))}
    </span>
  )
}

export function ShortcutSummary(): React.JSX.Element | null {
  const [statuses, setStatuses] = useState<readonly ShortcutStatus[]>([])

  useEffect(() => {
    let cancelled = false
    void ipc.shortcuts.getStatus().then((next) => {
      if (!cancelled) setStatuses(next)
    })
    const unsubscribe = ipc.shortcuts.onChanged((next) => setStatuses(next))
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  if (statuses.length === 0) return null

  const failing = statuses.filter((status) => !status.registered)

  return (
    <Card>
      <CardHeader
        title="Keyboard shortcuts"
        description={
          failing.length === 0
            ? 'All four are registered and working system-wide.'
            : `${failing.length} of ${statuses.length} could not be registered.`
        }
        action={<Keyboard className="mt-1 h-4 w-4 text-[var(--fg-subtle)]" aria-hidden />}
      />
      <ul className="px-5 pb-4">
        {statuses.map((status) => (
          <li
            key={status.action}
            className="flex items-start justify-between gap-4 border-t border-[var(--border)] py-2.5 first:border-t-0"
          >
            <div className="min-w-0">
              <p className="text-[13px]">{LABELS[status.action] ?? status.action}</p>
              {status.problem ? (
                <p className="mt-1 flex items-start gap-1.5 text-[12px] text-[var(--warning)]">
                  <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
                  {PROBLEMS[status.problem]}
                </p>
              ) : null}
            </div>
            <KeyCaps accelerator={status.accelerator} />
          </li>
        ))}
      </ul>
    </Card>
  )
}
