/**
 * The overlay's right-click menu.
 *
 * Built natively rather than in the renderer so it can extend past the edge of
 * a 64-pixel window, and so it looks like the rest of the OS. The tray menu in
 * Phase 6 mirrors these same actions.
 */

import { Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import { LIMITS } from '@shared/constants'
import type { OverlaySize } from '@shared/schema/settings'
import type { TimerPhase } from '@shared/types/timer'
import type { SettingsService } from '@main/services/SettingsService'
import type { TimerService } from '@main/services/TimerService'

export interface OverlayMenuDeps {
  readonly settings: SettingsService
  readonly timer: TimerService
  readonly showMain: () => void
  readonly quit: () => void
}

const OPACITY_STEPS = [0.2, 0.35, 0.5, 0.75, 1] as const
const SIZE_LABELS: Record<OverlaySize, string> = {
  compact: 'Compact',
  expanded: 'Expanded',
}

function isPaused(phase: TimerPhase): boolean {
  return phase === 'PAUSED' || phase === 'AUTO_PAUSED'
}

/** The menu template, shared by the overlay's context menu and the tray. */
export function buildOverlayMenuTemplate(deps: OverlayMenuDeps): MenuItemConstructorOptions[] {
  const { settings, timer } = deps
  const snapshot = timer.getSnapshot()
  const paused = isPaused(snapshot.phase)
  const currentSize = settings.get('overlay.size')
  const currentOpacity = settings.get('overlay.opacity')

  return [
    {
      label: paused ? 'Resume' : 'Pause',
      click: () => timer.togglePause(),
    },
    {
      label: 'Take a break now',
      enabled: snapshot.phase !== 'BREAK',
      click: () => timer.breakNow(),
    },
    {
      label: timer.isSkipArmed() ? 'Next break will be skipped' : 'Skip next break',
      enabled: !timer.isSkipArmed() && snapshot.phase !== 'IDLE',
      click: () => timer.skipBreak(),
    },
    { type: 'separator' },
    {
      label: 'Glasses mode',
      type: 'checkbox',
      checked: settings.get('glasses.enabled'),
      click: (item) => settings.set('glasses.enabled', item.checked),
    },
    { type: 'separator' },
    {
      label: 'Size',
      submenu: (Object.keys(SIZE_LABELS) as OverlaySize[]).map((size) => ({
        label: SIZE_LABELS[size],
        type: 'radio' as const,
        checked: currentSize === size,
        click: () => settings.set('overlay.size', size),
      })),
    },
    {
      label: 'Opacity',
      submenu: OPACITY_STEPS.map((value) => ({
        label: `${Math.round(value * 100)}%`,
        type: 'radio' as const,
        checked: Math.abs(currentOpacity - value) < 0.01,
        click: () => settings.set('overlay.opacity', value),
      })),
    },
    {
      label: 'Click-through',
      type: 'checkbox',
      checked: settings.get('overlay.clickThrough'),
      click: (item) => settings.set('overlay.clickThrough', item.checked),
    },
    { type: 'separator' },
    {
      label: 'Hide overlay',
      click: () => settings.set('overlay.visible', false),
    },
    {
      label: 'Open dashboard',
      click: () => deps.showMain(),
    },
    { type: 'separator' },
    {
      label: 'Quit LookAway',
      click: () => deps.quit(),
    },
  ]
}

/** Pops the context menu over the overlay window. */
export function showOverlayMenu(window: BrowserWindow, deps: OverlayMenuDeps): void {
  const menu = Menu.buildFromTemplate(buildOverlayMenuTemplate(deps))
  menu.popup({ window })
}

/** Opacity presets, exported so the dashboard can offer the same steps. */
export const OVERLAY_OPACITY_STEPS = OPACITY_STEPS

/** Guards against a preset drifting outside what the schema accepts. */
export function isValidOpacityStep(value: number): boolean {
  return value >= LIMITS.overlayOpacity.min && value <= LIMITS.overlayOpacity.max
}
