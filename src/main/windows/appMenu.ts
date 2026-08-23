/**
 * The action menu, shared by the overlay's right-click and the tray.
 *
 * SPEC.md §7 asks for the tray menu to mirror the overlay's, so there is one
 * template and both surfaces build from it. Built natively rather than in a
 * renderer: it has to extend past the edge of a 64-pixel window, and it should
 * look like the rest of the OS.
 */

import { Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import type { OverlaySize } from '@shared/schema/settings'
import type { TimerPhase } from '@shared/types/timer'
import type { SettingsService } from '@main/services/SettingsService'
import type { TimerService } from '@main/services/TimerService'

/** Opacity presets, also offered by the dashboard so the two agree. */
export const OVERLAY_OPACITY_STEPS = [0.2, 0.35, 0.5, 0.75, 1] as const

const SIZE_LABELS: Record<OverlaySize, string> = {
  compact: 'Compact',
  expanded: 'Expanded',
}

export interface AppMenuDeps {
  readonly settings: SettingsService
  readonly timer: TimerService
  readonly showMain: () => void
  readonly quit: () => void
}

function isPaused(phase: TimerPhase): boolean {
  return phase === 'PAUSED' || phase === 'AUTO_PAUSED'
}

export function buildAppMenuTemplate(deps: AppMenuDeps): MenuItemConstructorOptions[] {
  const { settings, timer } = deps
  const snapshot = timer.getSnapshot()
  const paused = isPaused(snapshot.phase)
  const currentSize = settings.get('overlay.size')
  const currentOpacity = settings.get('overlay.opacity')

  return [
    {
      label: paused ? 'Resume' : 'Pause',
      enabled: snapshot.phase !== 'IDLE',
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
      label: 'Overlay size',
      submenu: (Object.keys(SIZE_LABELS) as OverlaySize[]).map((size) => ({
        label: SIZE_LABELS[size],
        type: 'radio' as const,
        checked: currentSize === size,
        click: () => settings.set('overlay.size', size),
      })),
    },
    {
      label: 'Overlay opacity',
      submenu: OVERLAY_OPACITY_STEPS.map((value) => ({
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
    {
      // A checkbox rather than "Hide overlay": from the tray this is the only
      // way back once the overlay is hidden.
      label: 'Show overlay',
      type: 'checkbox',
      checked: settings.get('overlay.visible'),
      click: (item) => settings.set('overlay.visible', item.checked),
    },
    { type: 'separator' },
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

/** Pops the menu over the overlay window. */
export function showOverlayMenu(window: BrowserWindow, deps: AppMenuDeps): void {
  Menu.buildFromTemplate(buildAppMenuTemplate(deps)).popup({ window })
}
