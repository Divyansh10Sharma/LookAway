/**
 * Step five: what was chosen, and the shortcuts worth knowing.
 *
 * A summary rather than a celebration. The one thing this screen adds is the
 * keyboard cheat sheet, which is the piece of the app hardest to discover by
 * using it.
 */

import { Check } from 'lucide-react'
import { formatDuration } from '@shared/utils/format'
import type { Settings } from '@shared/schema/settings'
import { cn } from '@renderer/lib/cn'

const SHORTCUT_LABELS: ReadonlyArray<[keyof Settings['shortcuts'], string]> = [
  ['toggleTimer', 'Pause or resume'],
  ['breakNow', 'Take a break now'],
  ['skipBreak', 'Skip the next break'],
  ['toggleOverlay', 'Show or hide the overlay'],
]

function KeyCaps({ accelerator }: { accelerator: string }): React.JSX.Element {
  const isMac = navigator.userAgent.includes('Mac')
  return (
    <span className="flex items-center gap-1">
      {accelerator
        .split('+')
        .filter(Boolean)
        .map((part, index) => (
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

export function DoneStep({ settings }: { settings: Settings }): React.JSX.Element {
  const summary = [
    `Break every ${formatDuration(settings.timer.workMinutes * 60_000)}, for ${settings.timer.breakSeconds} seconds`,
    settings.glasses.enabled
      ? `Glasses checked every ${settings.glasses.intervalMinutes} minutes`
      : 'Glasses mode off',
    settings.launchAtLogin ? 'Opens at login' : 'Opens when you launch it',
    settings.sound.enabled ? 'Sound on' : 'Sound off',
  ]

  return (
    <div className="pt-6">
      <div
        className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]"
        aria-hidden
      >
        <Check className="h-7 w-7" />
      </div>

      <h1 className="mt-4 text-center text-2xl font-semibold tracking-tight">All set</h1>
      <p className="mx-auto mt-2 max-w-md text-center text-[13px] leading-relaxed text-[var(--fg-muted)]">
        The floating timer will appear in a corner of your screen. Drag it wherever suits you.
      </p>

      <ul className="mx-auto mt-6 flex max-w-md flex-col gap-1.5">
        {summary.map((line) => (
          <li key={line} className="flex items-center gap-2 text-[13px] text-[var(--fg-muted)]">
            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden />
            {line}
          </li>
        ))}
      </ul>

      <div className="mx-auto mt-6 max-w-md rounded-[var(--radius-control)] border border-[var(--border)] p-4">
        <p className="text-[11px] tracking-[0.12em] text-[var(--fg-subtle)] uppercase">
          Worth remembering
        </p>
        <ul className="mt-2.5 flex flex-col gap-2">
          {SHORTCUT_LABELS.map(([action, label]) => (
            <li key={action} className="flex items-center justify-between gap-4">
              <span className="text-[13px]">{label}</span>
              <KeyCaps accelerator={settings.shortcuts[action]} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
