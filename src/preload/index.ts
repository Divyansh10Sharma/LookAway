/**
 * The context bridge.
 *
 * Every method is written out by hand and maps to exactly one channel. There is
 * deliberately no `invoke(channel, ...args)` escape hatch: the renderer can only
 * reach what is listed here, and `satisfies LookawayApi` keeps the surface in
 * step with the shared contract (SPEC.md §10).
 *
 * This file is built as CommonJS — Electron does not support ES-module preload
 * scripts under `sandbox: true`.
 */

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { EVENT_CHANNELS, INVOKE_CHANNELS } from '@shared/ipc/channels'
import { BRIDGE_KEY, type LookawayApi, type Unsubscribe } from '@shared/ipc/api'
import type {
  BreakEndedPayload,
  SettingsChangedPayload,
  TimerPostponeResponse,
} from '@shared/ipc/contract'
import type { PlaySoundPayload } from '@shared/types/sound'
import type { ShortcutStatus } from '@shared/types/shortcuts'
import type { SetupState } from '@shared/types/setup'
import type { DailyStats, StatsExport, StatsSummary } from '@shared/types/stats'
import type {
  CalibrationOutcome,
  CalibrationProgress,
  CameraDevice,
  GlassesResult,
  GlassesStatus,
} from '@shared/types/glasses'
import type {
  CaptureReport,
  CaptureRequest,
  ToastPayload,
  VisionAssets,
} from '@shared/types/camera'
import type { Settings } from '@shared/schema/settings'
import type { AnySettingsValue, SettingsPath } from '@shared/schema/paths'
import type { AppInfo } from '@shared/types/app'
import type { PostponeMinutes, TimerSnapshot } from '@shared/types/timer'
import type { DisplayLayout } from '@shared/types/window'
import type { ResolvedPosition } from '@shared/utils/geometry'

/**
 * Subscribes to a main-process event, stripping the Electron event object so
 * renderer callbacks never receive an IPC handle they could send on.
 */
function subscribe<Payload>(channel: string, listener: (payload: Payload) => void): Unsubscribe {
  const wrapped = (_event: IpcRendererEvent, payload: Payload): void => listener(payload)
  ipcRenderer.on(channel, wrapped)
  return () => ipcRenderer.off(channel, wrapped)
}

const api = {
  timer: {
    getState: (): Promise<TimerSnapshot> => ipcRenderer.invoke(INVOKE_CHANNELS.TimerGetState),
    start: (): Promise<TimerSnapshot> => ipcRenderer.invoke(INVOKE_CHANNELS.TimerStart),
    pause: (): Promise<TimerSnapshot> => ipcRenderer.invoke(INVOKE_CHANNELS.TimerPause),
    resume: (): Promise<TimerSnapshot> => ipcRenderer.invoke(INVOKE_CHANNELS.TimerResume),
    togglePause: (): Promise<TimerSnapshot> => ipcRenderer.invoke(INVOKE_CHANNELS.TimerTogglePause),
    breakNow: (): Promise<TimerSnapshot> => ipcRenderer.invoke(INVOKE_CHANNELS.TimerBreakNow),
    skipBreak: (): Promise<TimerSnapshot> => ipcRenderer.invoke(INVOKE_CHANNELS.TimerSkipBreak),
    postpone: (minutes: PostponeMinutes): Promise<TimerPostponeResponse> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.TimerPostpone, { minutes }),
    onState: (listener: (state: TimerSnapshot) => void): Unsubscribe =>
      subscribe(EVENT_CHANNELS.TimerState, listener),
    onBreakEnded: (listener: (payload: BreakEndedPayload) => void): Unsubscribe =>
      subscribe(EVENT_CHANNELS.BreakEnded, listener),
  },
  sound: {
    onPlay: (listener: (payload: PlaySoundPayload) => void): Unsubscribe =>
      subscribe(EVENT_CHANNELS.SoundPlay, listener),
  },
  settings: {
    getAll: (): Promise<Settings> => ipcRenderer.invoke(INVOKE_CHANNELS.SettingsGetAll),
    get: (path: SettingsPath): Promise<AnySettingsValue> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.SettingsGet, { path }),
    set: (path: SettingsPath, value: AnySettingsValue): Promise<Settings> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.SettingsSet, { path, value }),
    reset: (): Promise<Settings> => ipcRenderer.invoke(INVOKE_CHANNELS.SettingsReset),
    onChanged: (listener: (payload: SettingsChangedPayload) => void): Unsubscribe =>
      subscribe(EVENT_CHANNELS.SettingsChanged, listener),
  },
  glasses: {
    getStatus: (): Promise<GlassesStatus> => ipcRenderer.invoke(INVOKE_CHANNELS.GlassesGetStatus),
    runCheckNow: (): Promise<GlassesResult | null> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.GlassesRunCheckNow),
    listDevices: (): Promise<readonly CameraDevice[]> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.GlassesListDevices),
    snooze: (minutes: number): Promise<GlassesStatus> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.GlassesSnooze, { minutes }),
    startCalibration: (): Promise<CalibrationProgress> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.GlassesStartCalibration),
    submitSample: (wearing: boolean): Promise<CalibrationProgress> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.GlassesSubmitSample, { wearing }),
    finishCalibration: (): Promise<CalibrationOutcome> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.GlassesFinishCalibration),
    cancelCalibration: (): Promise<void> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.GlassesCancelCalibration),
    onResult: (listener: (result: GlassesResult) => void): Unsubscribe =>
      subscribe(EVENT_CHANNELS.GlassesResult, listener),
    onStatus: (listener: (status: GlassesStatus) => void): Unsubscribe =>
      subscribe(EVENT_CHANNELS.GlassesStatus, listener),
    onCalibrationProgress: (listener: (progress: CalibrationProgress) => void): Unsubscribe =>
      subscribe(EVENT_CHANNELS.GlassesCalibrationProgress, listener),
  },
  camera: {
    onCapture: (listener: (request: CaptureRequest) => void): Unsubscribe =>
      subscribe(EVENT_CHANNELS.CameraCapture, listener),
    report: (report: CaptureReport): Promise<void> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.CameraReport, report),
    getAssets: (): Promise<VisionAssets | null> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.CameraGetAssets),
  },
  toast: {
    onShow: (listener: (payload: ToastPayload) => void): Unsubscribe =>
      subscribe(EVENT_CHANNELS.ToastShow, listener),
  },
  stats: {
    getSummary: (): Promise<StatsSummary> => ipcRenderer.invoke(INVOKE_CHANNELS.StatsGetSummary),
    getDaily: (days: number): Promise<readonly DailyStats[]> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.StatsGetDaily, { days }),
    export: (): Promise<StatsExport> => ipcRenderer.invoke(INVOKE_CHANNELS.StatsExport),
    clear: (): Promise<void> => ipcRenderer.invoke(INVOKE_CHANNELS.StatsClear),
  },
  shortcuts: {
    getStatus: (): Promise<readonly ShortcutStatus[]> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.ShortcutsGetStatus),
    onChanged: (listener: (statuses: readonly ShortcutStatus[]) => void): Unsubscribe =>
      subscribe<{ statuses: readonly ShortcutStatus[] }>(
        EVENT_CHANNELS.ShortcutsChanged,
        (payload) => listener(payload.statuses),
      ),
  },
  setup: {
    getState: (): Promise<SetupState> => ipcRenderer.invoke(INVOKE_CHANNELS.SetupGetState),
    complete: (): Promise<void> => ipcRenderer.invoke(INVOKE_CHANNELS.SetupComplete),
    skip: (): Promise<void> => ipcRenderer.invoke(INVOKE_CHANNELS.SetupSkip),
    rerun: (): Promise<void> => ipcRenderer.invoke(INVOKE_CHANNELS.SetupRerun),
  },
  app: {
    getInfo: (): Promise<AppInfo> => ipcRenderer.invoke(INVOKE_CHANNELS.AppGetInfo),
    openExternal: (url: string): Promise<void> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.AppOpenExternal, { url }),
    quit: (): Promise<void> => ipcRenderer.invoke(INVOKE_CHANNELS.AppQuit),
  },
  window: {
    openMain: (): Promise<void> => ipcRenderer.invoke(INVOKE_CHANNELS.WindowOpenMain),
    setOverlayBounds: (x: number, y: number, commit: boolean): Promise<ResolvedPosition | null> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.WindowSetOverlayBounds, { x, y, commit }),
    setIgnoreMouseEvents: (ignore: boolean): Promise<void> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.WindowSetIgnoreMouseEvents, { ignore }),
    cycleOverlayCorner: (): Promise<ResolvedPosition | null> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.WindowCycleOverlayCorner),
    showOverlayMenu: (): Promise<void> => ipcRenderer.invoke(INVOKE_CHANNELS.WindowShowOverlayMenu),
    closeSelf: (): Promise<void> => ipcRenderer.invoke(INVOKE_CHANNELS.WindowCloseSelf),
    getDisplayInfo: (): Promise<DisplayLayout> =>
      ipcRenderer.invoke(INVOKE_CHANNELS.WindowGetDisplayInfo),
  },
} satisfies LookawayApi

contextBridge.exposeInMainWorld(BRIDGE_KEY, api)
