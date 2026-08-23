/**
 * Every IPC channel name, declared once.
 *
 * Channels are added in the phase that implements their handler, so the set
 * here is always exactly the set the app can serve. `IpcRegistry` asserts at
 * startup that every invoke channel listed here has a registered handler.
 */

export const INVOKE_CHANNELS = {
  TimerGetState: 'timer:getState',
  TimerStart: 'timer:start',
  TimerPause: 'timer:pause',
  TimerResume: 'timer:resume',
  TimerTogglePause: 'timer:togglePause',
  TimerBreakNow: 'timer:breakNow',
  TimerSkipBreak: 'timer:skipBreak',
  TimerPostpone: 'timer:postpone',

  SettingsGetAll: 'settings:getAll',
  SettingsGet: 'settings:get',
  SettingsSet: 'settings:set',
  SettingsReset: 'settings:reset',

  GlassesGetStatus: 'glasses:getStatus',
  GlassesRunCheckNow: 'glasses:runCheckNow',
  GlassesListDevices: 'glasses:listDevices',
  GlassesSnooze: 'glasses:snooze',
  GlassesStartCalibration: 'glasses:startCalibration',
  GlassesSubmitSample: 'glasses:submitCalibrationSample',
  GlassesFinishCalibration: 'glasses:finishCalibration',
  GlassesCancelCalibration: 'glasses:cancelCalibration',

  /** Reported by the hidden camera window; never called by any other surface. */
  CameraReport: 'camera:report',
  CameraGetAssets: 'camera:getAssets',

  StatsGetSummary: 'stats:getSummary',
  StatsGetDaily: 'stats:getDaily',
  StatsExport: 'stats:export',
  StatsClear: 'stats:clear',

  ShortcutsGetStatus: 'shortcuts:getStatus',

  SetupGetState: 'setup:getState',
  SetupComplete: 'setup:complete',
  SetupSkip: 'setup:skip',
  SetupRerun: 'setup:rerun',

  AppGetInfo: 'app:getInfo',
  AppOpenExternal: 'app:openExternal',
  AppQuit: 'app:quit',

  WindowOpenMain: 'window:openMain',
  WindowSetOverlayBounds: 'window:setOverlayBounds',
  WindowSetIgnoreMouseEvents: 'window:setIgnoreMouseEvents',
  WindowCycleOverlayCorner: 'window:cycleOverlayCorner',
  WindowShowOverlayMenu: 'window:showOverlayMenu',
  WindowCloseSelf: 'window:closeSelf',
  WindowGetDisplayInfo: 'window:getDisplayInfo',
} as const

export const EVENT_CHANNELS = {
  TimerState: 'timer:state',
  BreakEnded: 'break:ended',
  SoundPlay: 'sound:play',
  SettingsChanged: 'settings:changed',
  GlassesResult: 'glasses:result',
  GlassesStatus: 'glasses:status',
  GlassesCalibrationProgress: 'glasses:calibrationProgress',
  CameraCapture: 'camera:capture',
  ToastShow: 'toast:show',
  ShortcutsChanged: 'shortcuts:changed',
} as const

export type InvokeChannel = (typeof INVOKE_CHANNELS)[keyof typeof INVOKE_CHANNELS]
export type EventChannel = (typeof EVENT_CHANNELS)[keyof typeof EVENT_CHANNELS]
export type IpcChannel = InvokeChannel | EventChannel

export const ALL_INVOKE_CHANNELS: readonly InvokeChannel[] = Object.values(INVOKE_CHANNELS)
export const ALL_EVENT_CHANNELS: readonly EventChannel[] = Object.values(EVENT_CHANNELS)
