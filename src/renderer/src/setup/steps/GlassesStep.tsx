/**
 * Step three: the camera.
 *
 * This is the step that has to earn trust, so it says exactly what happens in
 * plain words and in detail before offering the switch — what is captured, for
 * how long, and that nothing leaves the machine (SPEC.md §9). It is off unless
 * the user turns it on, and skipping the step leaves it off.
 */

import { Clock, EyeOff, HardDriveDownload, WifiOff } from 'lucide-react'
import { Badge, Toggle } from '@renderer/components/ui'
import { GlassesPanel } from '@renderer/main/components/GlassesPanel'
import type { StepProps } from './RhythmStep'

const FACTS = [
  {
    icon: Clock,
    text: 'The camera opens for about a second, a few frames are read, and it closes again. On this machine most of that second is the camera driver waking up.',
  },
  {
    icon: EyeOff,
    text: 'Those frames are looked at in memory and then overwritten. Nothing is written to disk, logged, or put in any error report.',
  },
  {
    icon: WifiOff,
    text: 'Nothing is uploaded, because the app has no networking code at all. A test in the repository fails the build if any appears.',
  },
  {
    icon: HardDriveDownload,
    text: 'Calibration keeps a handful of numbers describing your glasses — never the pictures they were measured from.',
  },
]

export function GlassesStep({ settings, write }: StepProps): React.JSX.Element {
  return (
    <div className="pt-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Glasses mode</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--fg-muted)]">
            Optional. Skip this if you do not wear glasses at the computer.
          </p>
        </div>
        <Badge tone={settings.glasses.enabled ? 'accent' : 'neutral'}>
          {settings.glasses.enabled ? 'On' : 'Off'}
        </Badge>
      </div>

      <ul className="mt-5 flex flex-col gap-3">
        {FACTS.map(({ icon: Icon, text }) => (
          <li key={text} className="flex gap-3">
            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fg-subtle)]" aria-hidden />
            <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">{text}</p>
          </li>
        ))}
      </ul>

      <label className="mt-6 flex items-center justify-between gap-4 rounded-[var(--radius-control)] border border-[var(--border)] px-4 py-3.5">
        <span>
          <span className="block text-sm font-medium">Turn glasses mode on</span>
          <span className="mt-0.5 block text-[13px] text-[var(--fg-muted)]">
            You can change this at any time in Settings.
          </span>
        </span>
        <Toggle
          label="Turn glasses mode on"
          checked={settings.glasses.enabled}
          onChange={(value) => write('glasses.enabled', value)}
        />
      </label>

      {settings.glasses.enabled ? (
        <div className="mt-4">
          <p className="mb-3 text-[13px] leading-relaxed text-[var(--fg-muted)]">
            Teaching it your own glasses takes a minute and makes it much more reliable. You can
            also do this later.
          </p>
          <GlassesPanel settings={settings} write={write} />
        </div>
      ) : null}
    </div>
  )
}
