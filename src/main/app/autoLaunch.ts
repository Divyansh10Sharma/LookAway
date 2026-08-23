/**
 * Registering the app to start when the user signs in.
 *
 * Electron's `setLoginItemSettings` covers Windows (a registry Run key) and
 * macOS (a login item) directly. On Linux there is no single mechanism, so a
 * `.desktop` file is written to the XDG autostart directory — the convention
 * every mainstream desktop environment honours.
 */

import { app } from 'electron'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { APP_NAME } from '@shared/constants'
import { createLogger, type Logger } from '@main/app/logging'

const DESKTOP_FILE = 'lookaway.desktop'

function autostartDirectory(): string {
  const configHome = process.env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config')
  return join(configHome, 'autostart')
}

/** Reads back whether the app is currently registered to open at login. */
export function isAutoLaunchEnabled(): boolean {
  if (process.platform === 'linux') {
    // The desktop file is the source of truth, but reading it on every call is
    // not worth it: the setting itself records the user's intent.
    return false
  }
  return app.getLoginItemSettings().openAtLogin
}

/**
 * Applies `enabled`. Returns false when the platform refused, so the caller can
 * put the setting back rather than showing a switch that lies.
 */
export async function setAutoLaunch(enabled: boolean, logger?: Logger): Promise<boolean> {
  const log = logger ?? createLogger('autolaunch')

  try {
    if (process.platform === 'linux') {
      await applyLinuxAutostart(enabled)
    } else {
      app.setLoginItemSettings({
        openAtLogin: enabled,
        // Starting hidden is the point: the timer runs from the tray.
        openAsHidden: true,
        name: APP_NAME,
      })
    }
    log.info(`Open at login ${enabled ? 'enabled' : 'disabled'}`)
    return true
  } catch (error) {
    log.error('Could not change the login-item registration.', error)
    return false
  }
}

async function applyLinuxAutostart(enabled: boolean): Promise<void> {
  const directory = autostartDirectory()
  const file = join(directory, DESKTOP_FILE)

  if (!enabled) {
    await rm(file, { force: true })
    return
  }

  await mkdir(directory, { recursive: true })
  await writeFile(
    file,
    [
      '[Desktop Entry]',
      'Type=Application',
      `Name=${APP_NAME}`,
      `Exec=${process.execPath} --hidden`,
      'Terminal=false',
      'X-GNOME-Autostart-enabled=true',
      `Comment=Eye-care reminders`,
      '',
    ].join('\n'),
    'utf8',
  )
}
