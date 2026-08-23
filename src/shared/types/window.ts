/** Window and display shapes crossing the IPC boundary. */

/** Which renderer surface a window hosts. Also the WindowManager registry key. */
export type WindowId = 'main' | 'overlay' | 'toast' | 'coach' | 'camera' | 'setup'

export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

export interface DisplayInfo {
  readonly id: number
  readonly bounds: Bounds
  /** Bounds minus the taskbar/dock/menu bar. */
  readonly workArea: Bounds
  readonly scaleFactor: number
  readonly isPrimary: boolean
}

export interface DisplayLayout {
  readonly displays: readonly DisplayInfo[]
  /** Stable hash of the layout, used to key saved overlay positions. */
  readonly layoutHash: string
}
