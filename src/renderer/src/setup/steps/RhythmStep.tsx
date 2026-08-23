/**
 * Step two: how often, and for how long.
 *
 * Choosing a preset writes it through immediately, so the floating timer
 * visible behind the wizard picks up the new rhythm as the user reads about it
 * — which is the live preview SPEC.md §9 asks for, using the real widget
 * rather than a drawing of one.
 */

import { LIMITS } from '@shared/constants'
import { RHYTHM_PRESETS } from '@shared/types/setup'
import type { Settings } from '@shared/schema/settings'
import type { SettingsPath, SettingsValue } from '@shared/schema/paths'
import { cn } from '@renderer/lib/cn'
import { Slider } from '@renderer/components/ui'

export interface StepProps {
  readonly settings: Settings
  readonly write: <P extends SettingsPath>(path: P, value: SettingsValue<P>) => void
}

export function RhythmStep({ settings, write }: StepProps): React.JSX.Element {
  const { workMinutes, breakSeconds } = settings.timer
  const activePreset = RHYTHM_PRESETS.find(
    (preset) => preset.workMinutes === workMinutes && preset.breakSeconds === breakSeconds,
  )

  return (
    <div className="pt-4">
      <h1 className="text-xl font-semibold tracking-tight">Pick a rhythm</h1>
      <p className="mt-1 text-[13px] leading-relaxed text-[var(--fg-muted)]">
        The floating timer updates as you choose, so you can see what it will look like.
      </p>

      <div className="mt-5 flex flex-col gap-2" role="radiogroup" aria-label="Rhythm">
        {RHYTHM_PRESETS.map((preset) => {
          const selected = activePreset?.id === preset.id
          return (
            <button
              key={preset.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => {
                write('timer.workMinutes', preset.workMinutes)
                write('timer.breakSeconds', preset.breakSeconds)
              }}
              className={cn(
                'rounded-[var(--radius-control)] border px-4 py-3 text-left transition-colors duration-150',
                selected
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]',
              )}
            >
              <p className="text-sm font-medium">{preset.label}</p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--fg-muted)]">
                {preset.description}
              </p>
            </button>
          )
        })}
      </div>

      <div className="mt-5 rounded-[var(--radius-control)] border border-[var(--border)] p-4">
        <p className="text-sm font-medium">
          {activePreset ? 'Or set your own' : 'Your own rhythm'}
        </p>

        <div className="mt-3 flex flex-col gap-3">
          <label className="flex items-center justify-between gap-4">
            <span className="text-[13px] text-[var(--fg-muted)]">Work for</span>
            <Slider
              id="setup-work"
              label="Work interval"
              unit="min"
              value={workMinutes}
              min={LIMITS.workMinutes.min}
              max={60}
              onCommit={(value) => write('timer.workMinutes', value)}
            />
          </label>

          <label className="flex items-center justify-between gap-4">
            <span className="text-[13px] text-[var(--fg-muted)]">Then look away for</span>
            <Slider
              id="setup-break"
              label="Break length"
              unit="sec"
              step={5}
              value={breakSeconds}
              min={LIMITS.breakSeconds.min}
              max={120}
              onCommit={(value) => write('timer.breakSeconds', value)}
            />
          </label>
        </div>
      </div>
    </div>
  )
}
