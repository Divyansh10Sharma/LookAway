/** App-level shapes crossing the IPC boundary. */

export type Platform = 'win32' | 'darwin' | 'linux'

export interface AppInfo {
  readonly name: string
  readonly version: string
  readonly platform: Platform
  readonly electronVersion: string
  readonly chromeVersion: string
  readonly isDev: boolean
}
