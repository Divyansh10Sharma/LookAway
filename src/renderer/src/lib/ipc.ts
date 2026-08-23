/**
 * The renderer's only door to the main process.
 *
 * Nothing else in `src/renderer` may touch `window.lookaway` (SPEC.md §10).
 * Keeping the bridge behind one module means the typed-path helpers, the
 * missing-bridge fallback, and any future retry logic live in one place.
 */

import { BRIDGE_KEY, type LookawayApi } from '@shared/ipc/api'
import type { SettingsPath, SettingsValue } from '@shared/schema/paths'
import type { Settings } from '@shared/schema/settings'
import type { PostponeMinutes } from '@shared/types/timer'

declare global {
  interface Window {
    readonly [BRIDGE_KEY]?: LookawayApi
  }
}

/**
 * The bridge is missing only if a renderer loads without the preload script,
 * which means a packaging mistake. Failing loudly here beats a thousand
 * `undefined is not a function` errors downstream.
 */
function bridge(): LookawayApi {
  const api = window[BRIDGE_KEY]
  if (!api) {
    throw new Error(
      'The LookAway preload bridge is not available. The window was created without its preload script.',
    )
  }
  return api
}

/** Subscribes to settings changes, flattening the payload for callers. */
function onSettingsChanged(
  listener: (settings: Settings, changedPaths: readonly SettingsPath[]) => void,
): () => void {
  return bridge().settings.onChanged(({ settings, changedPaths }) => {
    listener(settings, changedPaths)
  })
}

export const ipc = {
  timer: {
    getState: () => bridge().timer.getState(),
    start: () => bridge().timer.start(),
    pause: () => bridge().timer.pause(),
    resume: () => bridge().timer.resume(),
    togglePause: () => bridge().timer.togglePause(),
    breakNow: () => bridge().timer.breakNow(),
    skipBreak: () => bridge().timer.skipBreak(),
    postpone: (minutes: PostponeMinutes) => bridge().timer.postpone(minutes),
    onState: (listener: Parameters<LookawayApi['timer']['onState']>[0]) =>
      bridge().timer.onState(listener),
    onBreakEnded: (listener: Parameters<LookawayApi['timer']['onBreakEnded']>[0]) =>
      bridge().timer.onBreakEnded(listener),
  },

  sound: {
    onPlay: (listener: Parameters<LookawayApi['sound']['onPlay']>[0]) =>
      bridge().sound.onPlay(listener),
  },

  settings: {
    getAll: (): Promise<Settings> => bridge().settings.getAll(),

    /**
     * Reads one setting.
     *
     * The wire type of a settings value is the union of every value in the
     * schema; narrowing it back to the value for this specific path is the one
     * cast in the renderer's IPC layer, and it is sound because the main
     * process reads the same path out of the same schema.
     */
    get: async <P extends SettingsPath>(path: P): Promise<SettingsValue<P>> => {
      const value = await bridge().settings.get(path)
      return value as SettingsValue<P>
    },

    set: <P extends SettingsPath>(path: P, value: SettingsValue<P>): Promise<Settings> =>
      bridge().settings.set(path, value),

    reset: (): Promise<Settings> => bridge().settings.reset(),

    onChanged: onSettingsChanged,
  },

  glasses: {
    getStatus: () => bridge().glasses.getStatus(),
    runCheckNow: () => bridge().glasses.runCheckNow(),
    listDevices: () => bridge().glasses.listDevices(),
    snooze: (minutes: number) => bridge().glasses.snooze(minutes),
    startCalibration: () => bridge().glasses.startCalibration(),
    submitSample: (wearing: boolean) => bridge().glasses.submitSample(wearing),
    finishCalibration: () => bridge().glasses.finishCalibration(),
    cancelCalibration: (): Promise<void> => bridge().glasses.cancelCalibration(),
    onResult: (listener: Parameters<LookawayApi['glasses']['onResult']>[0]) =>
      bridge().glasses.onResult(listener),
    onStatus: (listener: Parameters<LookawayApi['glasses']['onStatus']>[0]) =>
      bridge().glasses.onStatus(listener),
    onCalibrationProgress: (
      listener: Parameters<LookawayApi['glasses']['onCalibrationProgress']>[0],
    ) => bridge().glasses.onCalibrationProgress(listener),
  },

  camera: {
    onCapture: (listener: Parameters<LookawayApi['camera']['onCapture']>[0]) =>
      bridge().camera.onCapture(listener),
    report: (report: Parameters<LookawayApi['camera']['report']>[0]): Promise<void> =>
      bridge().camera.report(report),
    getAssets: () => bridge().camera.getAssets(),
  },

  toast: {
    onShow: (listener: Parameters<LookawayApi['toast']['onShow']>[0]) =>
      bridge().toast.onShow(listener),
  },

  stats: {
    getSummary: () => bridge().stats.getSummary(),
    getDaily: (days: number) => bridge().stats.getDaily(days),
    export: () => bridge().stats.export(),
    clear: (): Promise<void> => bridge().stats.clear(),
  },

  shortcuts: {
    getStatus: () => bridge().shortcuts.getStatus(),
    onChanged: (listener: Parameters<LookawayApi['shortcuts']['onChanged']>[0]) =>
      bridge().shortcuts.onChanged(listener),
  },

  setup: {
    getState: () => bridge().setup.getState(),
    complete: (): Promise<void> => bridge().setup.complete(),
    skip: (): Promise<void> => bridge().setup.skip(),
    rerun: (): Promise<void> => bridge().setup.rerun(),
  },

  app: {
    getInfo: () => bridge().app.getInfo(),
    openExternal: (url: string): Promise<void> => bridge().app.openExternal(url),
    quit: (): Promise<void> => bridge().app.quit(),
  },

  window: {
    openMain: (): Promise<void> => bridge().window.openMain(),
    setOverlayBounds: (x: number, y: number, commit: boolean) =>
      bridge().window.setOverlayBounds(x, y, commit),
    setIgnoreMouseEvents: (ignore: boolean): Promise<void> =>
      bridge().window.setIgnoreMouseEvents(ignore),
    cycleOverlayCorner: () => bridge().window.cycleOverlayCorner(),
    showOverlayMenu: (): Promise<void> => bridge().window.showOverlayMenu(),
    closeSelf: (): Promise<void> => bridge().window.closeSelf(),
    getDisplayInfo: () => bridge().window.getDisplayInfo(),
  },
} as const

/** True when the preload bridge is present. Used by error boundaries. */
export function isBridgeAvailable(): boolean {
  return window[BRIDGE_KEY] !== undefined
}
