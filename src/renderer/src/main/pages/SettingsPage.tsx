/**
 * Every setting in the schema, grouped into cards.
 *
 * Each row is a label, one line saying what it does, and its control — the
 * shape SPEC.md §8 asks for, and what keeps a page this long scannable. Every
 * numeric setting has both a slider and a number box.
 *
 * Nothing here holds its own copy of a value. A control writes to the main
 * process, which validates and persists it and broadcasts the result; the
 * `settings` prop is that broadcast. A rejected write therefore simply does
 * not move the control.
 */

import { AlertTriangle, RotateCcw, Wand2 } from 'lucide-react'
import { LIMITS } from '@shared/constants'
import type { Accent, Settings, Theme } from '@shared/schema/settings'
import type { OnWakeBehavior, OverlaySize } from '@shared/schema/settings'
import { ipc } from '@renderer/lib/ipc'
import { accentSwatch } from '@renderer/lib/accent'
import { cn } from '@renderer/lib/cn'
import type { SettingWriter } from '@renderer/hooks/useSettingWriter'
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Select,
  SettingRow,
  Slider,
  Toggle,
  Tooltip,
} from '@renderer/components/ui'
import { useState } from 'react'
import { Modal } from '@renderer/components/ui'
import { GlassesPanel } from '../components/GlassesPanel'
import { ShortcutSettings } from '../components/ShortcutSettings'

export interface SettingsPageProps {
  readonly settings: Settings
  readonly writer: SettingWriter
}

const THEMES: ReadonlyArray<{ value: Theme; label: string }> = [
  { value: 'system', label: 'Match the system' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

const ACCENTS: readonly Accent[] = ['blue', 'violet', 'emerald', 'amber', 'rose']

const WAKE_BEHAVIOURS: ReadonlyArray<{ value: OnWakeBehavior; label: string }> = [
  { value: 'reset', label: 'Start the interval over' },
  { value: 'resume', label: 'Carry on where it stopped' },
  { value: 'breakNow', label: 'Go straight to a break' },
]

const OVERLAY_SIZES: ReadonlyArray<{ value: OverlaySize; label: string }> = [
  { value: 'compact', label: 'Compact' },
  { value: 'expanded', label: 'Expanded' },
]

/** The full-screen guard only has a signal to read on macOS. */
const FULLSCREEN_SUPPORTED = navigator.userAgent.includes('Mac')

export function SettingsPage({ settings, writer }: SettingsPageProps): React.JSX.Element {
  const [confirmingReset, setConfirmingReset] = useState(false)
  const [confirmingRerun, setConfirmingRerun] = useState(false)
  const { write } = writer

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
          <p className="mt-0.5 text-[13px] text-[var(--fg-muted)]">
            Changes take effect immediately. Nothing needs a restart.
          </p>
        </div>
        <Button icon={<RotateCcw className="h-4 w-4" />} onClick={() => setConfirmingReset(true)}>
          Reset all
        </Button>
      </header>

      {writer.error ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--danger)]/30 bg-[var(--danger)]/8 px-4 py-2.5 text-[13px] text-[var(--danger)]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          {writer.error}
        </div>
      ) : null}

      {/* ------------------------------------------------------------ rhythm */}
      <Card>
        <CardHeader
          title="Rhythm"
          description="How long you work, and how long you look away for."
        />

        <SettingRow
          label="Work interval"
          description="How long between breaks."
          htmlFor="work-minutes"
          control={
            <Slider
              id="work-minutes"
              label="Work interval"
              unit="min"
              value={settings.timer.workMinutes}
              min={LIMITS.workMinutes.min}
              max={LIMITS.workMinutes.max}
              onCommit={(value) => write('timer.workMinutes', value)}
            />
          }
        />

        <SettingRow
          label="Break length"
          description="Twenty seconds is what the 20-20-20 rule calls for."
          htmlFor="break-seconds"
          control={
            <Slider
              id="break-seconds"
              label="Break length"
              unit="sec"
              value={settings.timer.breakSeconds}
              min={LIMITS.breakSeconds.min}
              max={LIMITS.breakSeconds.max}
              onCommit={(value) => write('timer.breakSeconds', value)}
            />
          }
        />

        <SettingRow
          label="Heads-up warning"
          description="A gentle nudge before the break arrives. Zero turns it off."
          htmlFor="pre-break"
          control={
            <Slider
              id="pre-break"
              label="Heads-up warning"
              unit="sec"
              step={5}
              value={settings.timer.preBreakWarningSeconds}
              min={LIMITS.preBreakWarningSeconds.min}
              max={LIMITS.preBreakWarningSeconds.max}
              onCommit={(value) => write('timer.preBreakWarningSeconds', value)}
            />
          }
        />

        <SettingRow
          label="Postpones allowed"
          description="How many times in a row a break can be pushed back."
          htmlFor="max-postpones"
          control={
            <Slider
              id="max-postpones"
              label="Postpones allowed"
              value={settings.timer.maxPostpones}
              min={LIMITS.maxPostpones.min}
              max={LIMITS.maxPostpones.max}
              onCommit={(value) => write('timer.maxPostpones', value)}
            />
          }
        />

        <SettingRow
          label="Strict mode"
          description="Hides the skip button during a break. Three presses of Esc always gets you out."
          htmlFor="strict-mode"
          control={
            <Toggle
              id="strict-mode"
              label="Strict mode"
              checked={settings.timer.strictMode}
              onChange={(value) => write('timer.strictMode', value)}
            />
          }
        />
      </Card>

      {/* ------------------------------------------------------ when you are away */}
      <Card>
        <CardHeader
          title="When you step away"
          description="The app should never nag someone who just got back from lunch."
        />

        <SettingRow
          label="Count time away as a break"
          description="After this long with no input, the work interval starts over."
          htmlFor="idle-reset"
          control={
            <Slider
              id="idle-reset"
              label="Count time away as a break after"
              unit="sec"
              step={30}
              value={settings.timer.idleResetSeconds}
              min={LIMITS.idleResetSeconds.min}
              max={LIMITS.idleResetSeconds.max}
              onCommit={(value) => write('timer.idleResetSeconds', value)}
            />
          }
        />

        <SettingRow
          label="After the machine wakes"
          description="What to do when you come back from sleep and the break was due."
          htmlFor="wake-behaviour"
          control={
            <Select
              id="wake-behaviour"
              label="After the machine wakes"
              value={settings.timer.onWakeBehavior}
              options={WAKE_BEHAVIOURS}
              onChange={(value) => write('timer.onWakeBehavior', value)}
            />
          }
        />

        <SettingRow
          label="Pause for full-screen apps"
          description="Holds the timer while something is playing full screen."
          htmlFor="pause-fullscreen"
          control={
            <Tooltip
              content={
                FULLSCREEN_SUPPORTED
                  ? 'Detected from the menu bar hiding itself.'
                  : 'Detecting another app’s full-screen state needs an API this platform does not offer.'
              }
            >
              <Toggle
                id="pause-fullscreen"
                label="Pause for full-screen apps"
                checked={settings.timer.pauseOnFullscreen}
                disabled={!FULLSCREEN_SUPPORTED}
                onChange={(value) => write('timer.pauseOnFullscreen', value)}
              />
            </Tooltip>
          }
        >
          {FULLSCREEN_SUPPORTED ? null : (
            <Badge tone="neutral">Not available on this platform — macOS only</Badge>
          )}
        </SettingRow>
      </Card>

      {/* ----------------------------------------------------------- overlay */}
      <Card>
        <CardHeader title="Overlay" description="The floating widget that shows the countdown." />

        <SettingRow
          label="Show the overlay"
          htmlFor="overlay-visible"
          control={
            <Toggle
              id="overlay-visible"
              label="Show the overlay"
              checked={settings.overlay.visible}
              onChange={(value) => write('overlay.visible', value)}
            />
          }
        />

        <SettingRow
          label="Resting opacity"
          description="It goes to full opacity whenever you point at it."
          htmlFor="overlay-opacity"
          control={
            <Slider
              id="overlay-opacity"
              label="Resting opacity"
              unit="%"
              step={5}
              value={Math.round(settings.overlay.opacity * 100)}
              min={Math.round(LIMITS.overlayOpacity.min * 100)}
              max={Math.round(LIMITS.overlayOpacity.max * 100)}
              disabled={!settings.overlay.visible}
              onCommit={(value) => write('overlay.opacity', value / 100)}
            />
          }
        />

        <SettingRow
          label="Size"
          description="Compact is a ring; expanded adds the countdown and controls."
          htmlFor="overlay-size"
          control={
            <Select
              id="overlay-size"
              label="Overlay size"
              value={settings.overlay.size}
              options={OVERLAY_SIZES}
              disabled={!settings.overlay.visible}
              onChange={(value) => write('overlay.size', value)}
            />
          }
        />

        <SettingRow
          label="Click-through"
          description="Clicks pass through to what is behind. Hold Alt, or rest the pointer on it, to use it again."
          htmlFor="overlay-click-through"
          control={
            <Toggle
              id="overlay-click-through"
              label="Click-through"
              checked={settings.overlay.clickThrough}
              disabled={!settings.overlay.visible}
              onChange={(value) => write('overlay.clickThrough', value)}
            />
          }
        />

        <SettingRow
          label="Hide from screen sharing"
          description="Keeps the widget out of recordings and shared screens. Windows and macOS only."
          htmlFor="overlay-capture"
          control={
            <Toggle
              id="overlay-capture"
              label="Hide from screen sharing"
              checked={settings.overlay.excludeFromCapture}
              disabled={!settings.overlay.visible}
              onChange={(value) => write('overlay.excludeFromCapture', value)}
            />
          }
        />

        <SettingRow
          label="Show on every desktop"
          description="Keeps the widget visible as you switch workspaces."
          htmlFor="overlay-workspaces"
          control={
            <Toggle
              id="overlay-workspaces"
              label="Show on every desktop"
              checked={settings.overlay.showOnAllWorkspaces}
              disabled={!settings.overlay.visible}
              onChange={(value) => write('overlay.showOnAllWorkspaces', value)}
            />
          }
        />
      </Card>

      {/* ---------------------------------------------------------- glasses */}
      <Card>
        <CardHeader
          title="Glasses mode"
          description="Checks periodically whether you have your glasses on. Off by default."
          action={
            <Badge tone={settings.glasses.enabled ? 'accent' : 'neutral'}>
              {settings.glasses.enabled ? 'On' : 'Off'}
            </Badge>
          }
        />

        <SettingRow
          label="Enable glasses mode"
          description="The camera turns on for well under a second per check. No image is ever stored or sent anywhere."
          htmlFor="glasses-enabled"
          control={
            <Toggle
              id="glasses-enabled"
              label="Enable glasses mode"
              checked={settings.glasses.enabled}
              onChange={(value) => write('glasses.enabled', value)}
            />
          }
        />

        <SettingRow
          label="Check every"
          htmlFor="glasses-interval"
          control={
            <Slider
              id="glasses-interval"
              label="Check every"
              unit="min"
              value={settings.glasses.intervalMinutes}
              min={LIMITS.glassesIntervalMinutes.min}
              max={LIMITS.glassesIntervalMinutes.max}
              disabled={!settings.glasses.enabled}
              onCommit={(value) => write('glasses.intervalMinutes', value)}
            />
          }
        />

        <SettingRow
          label="Remind me when"
          description="Which way round the reminder works."
          htmlFor="glasses-notify"
          control={
            <Select
              id="glasses-notify"
              label="Remind me when"
              value={settings.glasses.notifyWhen}
              options={[
                { value: 'absent', label: 'I am not wearing them' },
                { value: 'present', label: 'I am wearing them' },
              ]}
              disabled={!settings.glasses.enabled}
              onChange={(value) => write('glasses.notifyWhen', value)}
            />
          }
        />

        <SettingRow
          label="Quietest gap between reminders"
          description="So a genuinely bare-eyed hour produces a reminder, not a stream of them."
          htmlFor="glasses-gap"
          control={
            <Slider
              id="glasses-gap"
              label="Quietest gap between reminders"
              unit="min"
              value={settings.glasses.minToastGapMinutes}
              min={LIMITS.minToastGapMinutes.min}
              max={LIMITS.minToastGapMinutes.max}
              disabled={!settings.glasses.enabled}
              onCommit={(value) => write('glasses.minToastGapMinutes', value)}
            />
          }
        />
      </Card>

      <GlassesPanel settings={settings} write={write} />

      <ShortcutSettings settings={settings} write={write} />

      {/* ------------------------------------------------------- appearance */}
      <Card>
        <CardHeader title="Appearance" description="Theme, accent, and sound." />

        <SettingRow
          label="Theme"
          htmlFor="theme"
          control={
            <Select
              id="theme"
              label="Theme"
              value={settings.theme}
              options={THEMES}
              onChange={(value) => write('theme', value)}
            />
          }
        />

        <SettingRow
          label="Accent"
          description="Used sparingly — the countdown ring, and the primary button."
          control={
            <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Accent colour">
              {ACCENTS.map((accent) => (
                <button
                  key={accent}
                  type="button"
                  role="radio"
                  aria-checked={settings.accent === accent}
                  aria-label={accent}
                  title={accent}
                  onClick={() => write('accent', accent)}
                  className={cn(
                    'h-6 w-6 rounded-full transition-transform duration-150 hover:scale-110',
                    settings.accent === accent &&
                      'ring-2 ring-[var(--fg)] ring-offset-2 ring-offset-[var(--bg-elevated)]',
                  )}
                  style={{ background: accentSwatch(accent) }}
                />
              ))}
            </div>
          }
        />

        <SettingRow
          label="Sound"
          description="A soft chime when a break starts, and one when it finishes."
          htmlFor="sound-enabled"
          control={
            <Toggle
              id="sound-enabled"
              label="Sound"
              checked={settings.sound.enabled}
              onChange={(value) => write('sound.enabled', value)}
            />
          }
        />

        <SettingRow
          label="Volume"
          htmlFor="sound-volume"
          control={
            <Slider
              id="sound-volume"
              label="Volume"
              unit="%"
              step={5}
              value={Math.round(settings.sound.volume * 100)}
              min={0}
              max={100}
              disabled={!settings.sound.enabled}
              onCommit={(value) => write('sound.volume', value / 100)}
            />
          }
        />
      </Card>

      {/* ----------------------------------------------------------- general */}
      <Card>
        <CardHeader title="General" description="How the app behaves around your session." />

        <SettingRow
          label="Start the timer on launch"
          htmlFor="start-on-launch"
          control={
            <Toggle
              id="start-on-launch"
              label="Start the timer on launch"
              checked={settings.startTimerOnLaunch}
              onChange={(value) => write('startTimerOnLaunch', value)}
            />
          }
        />

        <SettingRow
          label="Open at login"
          description="Starts LookAway when you sign in."
          htmlFor="launch-at-login"
          control={
            <Toggle
              id="launch-at-login"
              label="Open at login"
              checked={settings.launchAtLogin}
              onChange={(value) => write('launchAtLogin', value)}
            />
          }
        />

        <SettingRow
          label="Closing the window keeps it running"
          description="The timer carries on from the tray instead of quitting."
          htmlFor="minimize-to-tray"
          control={
            <Toggle
              id="minimize-to-tray"
              label="Closing the window keeps it running"
              checked={settings.minimizeToTrayOnClose}
              onChange={(value) => write('minimizeToTrayOnClose', value)}
            />
          }
        />

        <SettingRow
          label="Keep statistics"
          description="Thirty days of local history. Nothing leaves this machine."
          htmlFor="stats-enabled"
          control={
            <Toggle
              id="stats-enabled"
              label="Keep statistics"
              checked={settings.stats.enabled}
              onChange={(value) => write('stats.enabled', value)}
            />
          }
        />

        <SettingRow
          label="Run setup again"
          description="Walk through the first-run questions once more. LookAway will restart."
          control={
            <Button icon={<Wand2 className="h-4 w-4" />} onClick={() => setConfirmingRerun(true)}>
              Run setup
            </Button>
          }
        />
      </Card>

      <Modal
        open={confirmingRerun}
        title="Restart and run setup?"
        description="LookAway will close and reopen with the first-run questions. Your settings are kept — the wizard starts from where they are now."
        confirmLabel="Restart and run setup"
        onCancel={() => setConfirmingRerun(false)}
        onConfirm={() => {
          setConfirmingRerun(false)
          void ipc.setup.rerun()
        }}
      />

      <Modal
        open={confirmingReset}
        title="Reset every setting?"
        description="Everything goes back to its default, including your overlay position and glasses calibration. Your statistics are kept."
        confirmLabel="Reset settings"
        confirmVariant="danger"
        onCancel={() => setConfirmingReset(false)}
        onConfirm={() => {
          setConfirmingReset(false)
          void ipc.settings.reset()
        }}
      />
    </div>
  )
}
