/**
 * Step four: the small choices, each with an immediate live preview.
 *
 * Every control writes straight through, so the overlay behind the wizard
 * changes opacity as the slider moves and the whole window repaints as the
 * theme changes. Nothing here is previewed with a mock-up when the real thing
 * is already on screen.
 */

import { LIMITS } from '@shared/constants'
import type { Accent, Theme } from '@shared/schema/settings'
import { accentSwatch } from '@renderer/lib/accent'
import { cn } from '@renderer/lib/cn'
import { Select, SettingRow, Slider, Toggle } from '@renderer/components/ui'
import type { StepProps } from './RhythmStep'

const THEMES: ReadonlyArray<{ value: Theme; label: string }> = [
  { value: 'system', label: 'Match the system' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

const ACCENTS: readonly Accent[] = ['blue', 'violet', 'emerald', 'amber', 'rose']

export function PreferencesStep({ settings, write }: StepProps): React.JSX.Element {
  return (
    <div className="pt-4">
      <h1 className="text-xl font-semibold tracking-tight">A few preferences</h1>
      <p className="mt-1 text-[13px] leading-relaxed text-[var(--fg-muted)]">
        Each of these takes effect as you change it.
      </p>

      <div className="mt-4 rounded-[var(--radius-card)] border border-[var(--border)]">
        <SettingRow
          label="Open at login"
          description="Start LookAway when you sign in, quietly in the tray."
          htmlFor="setup-login"
          control={
            <Toggle
              id="setup-login"
              label="Open at login"
              checked={settings.launchAtLogin}
              onChange={(value) => write('launchAtLogin', value)}
            />
          }
        />

        <SettingRow
          label="Theme"
          htmlFor="setup-theme"
          control={
            <Select
              id="setup-theme"
              label="Theme"
              value={settings.theme}
              options={THEMES}
              onChange={(value) => write('theme', value)}
            />
          }
        />

        <SettingRow
          label="Accent"
          control={
            <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Accent colour">
              {ACCENTS.map((accent) => (
                <button
                  key={accent}
                  type="button"
                  role="radio"
                  aria-checked={settings.accent === accent}
                  aria-label={accent}
                  onClick={() => write('accent', accent)}
                  className={cn(
                    'h-6 w-6 rounded-full transition-transform duration-150 hover:scale-110',
                    settings.accent === accent &&
                      'ring-2 ring-[var(--fg)] ring-offset-2 ring-offset-[var(--bg)]',
                  )}
                  style={{ background: accentSwatch(accent) }}
                />
              ))}
            </div>
          }
        />

        <SettingRow
          label="Sound"
          description="A soft chime at the start and end of each break."
          htmlFor="setup-sound"
          control={
            <Toggle
              id="setup-sound"
              label="Sound"
              checked={settings.sound.enabled}
              onChange={(value) => write('sound.enabled', value)}
            />
          }
        />

        <SettingRow
          label="Overlay opacity"
          description="How visible the floating timer is when you are not pointing at it."
          htmlFor="setup-opacity"
          control={
            <Slider
              id="setup-opacity"
              label="Overlay opacity"
              unit="%"
              step={5}
              value={Math.round(settings.overlay.opacity * 100)}
              min={Math.round(LIMITS.overlayOpacity.min * 100)}
              max={100}
              onCommit={(value) => write('overlay.opacity', value / 100)}
            />
          }
        />
      </div>
    </div>
  )
}
