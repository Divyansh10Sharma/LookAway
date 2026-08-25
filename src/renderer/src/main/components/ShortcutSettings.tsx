/**
 * Rebinding the global shortcuts.
 *
 * Each row records a new combination by listening for it, and says
 * immediately whether the result actually took — a global shortcut is a shared
 * resource, and the only way to find out whether it is available is to ask the
 * OS for it (SPEC.md §7).
 */

import { useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { DEFAULT_SETTINGS } from '@shared/schema/settings'
import type { Settings } from '@shared/schema/settings'
import type { ShortcutAction, ShortcutStatus } from '@shared/types/shortcuts'
import { ipc } from '@renderer/lib/ipc'
import { Button, Card, CardHeader, SettingRow, ShortcutInput } from '@renderer/components/ui'

const ROWS: ReadonlyArray<{
  action: ShortcutAction
  label: string
  description: string
}> = [
  {
    action: 'toggleTimer',
    label: 'Pause or resume',
    description: 'Holds the countdown where it is, or starts it again.',
  },
  {
    action: 'breakNow',
    label: 'Take a break now',
    description: 'Starts a break immediately, whatever the timer says.',
  },
  {
    action: 'skipBreak',
    label: 'Skip the next break',
    description: 'Skips the break in progress, or the one coming up.',
  },
  {
    action: 'toggleOverlay',
    label: 'Show or hide the overlay',
    description: 'Gets the floating timer out of the way without stopping it.',
  },
]

const PROBLEMS: Record<string, string> = {
  'taken-by-another-app': 'Another app already uses this. Try a different combination.',
  duplicate: 'Two actions cannot share a combination.',
  invalid: 'The system will not accept this combination.',
}

export interface ShortcutSettingsProps {
  readonly settings: Settings
  readonly write: (path: `shortcuts.${ShortcutAction}`, value: string) => void
}

export function ShortcutSettings({ settings, write }: ShortcutSettingsProps): React.JSX.Element {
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

  const problemFor = (action: ShortcutAction): string | null => {
    const status = statuses.find((entry) => entry.action === action)
    if (!status || status.registered) return null
    return PROBLEMS[status.problem ?? ''] ?? 'This shortcut is not currently working.'
  }

  const isDefault = ROWS.every(
    ({ action }) => settings.shortcuts[action] === DEFAULT_SETTINGS.shortcuts[action],
  )

  return (
    <Card>
      <CardHeader
        title="Keyboard shortcuts"
        description="These work anywhere, whether or not LookAway is in front."
        action={
          isDefault ? null : (
            <Button
              size="sm"
              icon={<RotateCcw className="h-4 w-4" />}
              onClick={() => {
                for (const { action } of ROWS) {
                  write(`shortcuts.${action}`, DEFAULT_SETTINGS.shortcuts[action])
                }
              }}
            >
              Reset
            </Button>
          )
        }
      />

      {ROWS.map(({ action, label, description }) => (
        <SettingRow
          key={action}
          label={label}
          description={description}
          htmlFor={`shortcut-${action}`}
          control={
            <ShortcutInput
              id={`shortcut-${action}`}
              label={label}
              value={settings.shortcuts[action]}
              problem={problemFor(action)}
              onChange={(accelerator) => write(`shortcuts.${action}`, accelerator)}
            />
          }
        />
      ))}
    </Card>
  )
}
