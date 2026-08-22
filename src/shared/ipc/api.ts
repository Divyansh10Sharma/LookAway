/**
 * The shape the preload script exposes on `window.lookaway`.
 *
 * Written out method by method on purpose: there is no generic
 * `invoke(channel, ...args)` passthrough, so the renderer can only reach the
 * channels listed here (SPEC.md §10). The preload implementation is checked
 * against this interface with `satisfies`.
 */

import type { Settings } from '../schema/settings'
import type { AnySettingsValue, SettingsPath } from '../schema/paths'
import type { AppInfo } from '../types/app'
import type { DisplayLayout } from '../types/window'
import type { SettingsChangedPayload } from './contract'

/** Call to stop listening. Every `on*` method returns one. */
export type Unsubscribe = () => void

export interface SettingsApi {
  getAll(): Promise<Settings>
  get(path: SettingsPath): Promise<AnySettingsValue>
  set(path: SettingsPath, value: AnySettingsValue): Promise<Settings>
  reset(): Promise<Settings>
  onChanged(listener: (payload: SettingsChangedPayload) => void): Unsubscribe
}

export interface AppApi {
  getInfo(): Promise<AppInfo>
  openExternal(url: string): Promise<void>
  quit(): Promise<void>
}

export interface WindowApi {
  openMain(): Promise<void>
  closeSelf(): Promise<void>
  getDisplayInfo(): Promise<DisplayLayout>
}

export interface LookawayApi {
  readonly settings: SettingsApi
  readonly app: AppApi
  readonly window: WindowApi
}

/** The global the preload bridge installs. */
export const BRIDGE_KEY = 'lookaway'
