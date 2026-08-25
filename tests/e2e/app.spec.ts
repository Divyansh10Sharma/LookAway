/**
 * End-to-end smoke tests against the real application.
 *
 * These launch the built app exactly as a user would get it — the same
 * `out/main/index.js`, the same preload, the same renderers — and drive it
 * through the flow SPEC.md §11 asks for: complete setup, confirm the overlay
 * window has the properties it is supposed to have, trigger a break, skip it.
 *
 * Each test gets its own `--user-data-dir`, so every run is a genuine first
 * run and nothing leaks between tests or into the developer's own profile.
 *
 * Most assertions go through `electronApp.evaluate`, which runs in the main
 * process. That is deliberate: the interesting claims here are about
 * `BrowserWindow` state — always-on-top, transparent, skipped in the taskbar —
 * which is invisible from inside a renderer.
 */

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test'

const PROJECT_ROOT = fileURLToPath(new URL('../..', import.meta.url))

let app: ElectronApplication
let userDataDir: string

/**
 * Launches the app with a throwaway profile.
 *
 * `ELECTRON_RUN_AS_NODE` is cleared explicitly. Some development environments
 * — VS Code's integrated terminal among them — set it, and inheriting it makes
 * Electron run as plain Node: the app exits immediately with no window and no
 * log, which looks exactly like a crash.
 */
async function launch(): Promise<void> {
  userDataDir = await mkdtemp(join(tmpdir(), 'lookaway-e2e-'))

  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (key === 'ELECTRON_RUN_AS_NODE') continue
    if (value !== undefined) env[key] = value
  }

  app = await electron.launch({
    args: [join(PROJECT_ROOT, 'out', 'main', 'index.js'), `--user-data-dir=${userDataDir}`],
    cwd: PROJECT_ROOT,
    env,
    timeout: 60_000,
  })
}

/** The titles of every window the app currently has open. */
async function windowTitles(): Promise<string[]> {
  return app.evaluate(async ({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .filter((window) => !window.isDestroyed())
      .map((window) => window.getTitle()),
  )
}

/** Waits until a window whose title matches appears, or fails. */
async function waitForWindow(pattern: RegExp, timeoutMs = 30_000): Promise<void> {
  await expect
    .poll(async () => (await windowTitles()).some((title) => pattern.test(title)), {
      timeout: timeoutMs,
      message: `no window matching ${pattern}`,
    })
    .toBe(true)
}

test.beforeEach(async () => {
  await launch()
})

test.afterEach(async () => {
  /*
   * Exit explicitly rather than relying on `close()`.
   *
   * Playwright's `close()` shuts every window and waits for the process to
   * end — but this app is designed not to quit when its windows close: the
   * timer and the tray carry on, which is the whole point of minimise-to-tray.
   * So `close()` alone waits forever. `app.exit()` is the honest teardown for
   * an application that outlives its windows.
   */
  await app
    ?.evaluate(async ({ app: electronApp }) => {
      electronApp.exit(0)
    })
    .catch(() => undefined)

  await app?.close().catch(() => undefined)
  if (userDataDir) await rm(userDataDir, { recursive: true, force: true, maxRetries: 3 })
})

test('shows the setup wizard on a first run, and completes it', async () => {
  await waitForWindow(/Set up LookAway/i)

  const wizard = await app.firstWindow()
  await wizard.waitForLoadState('domcontentloaded')

  // Step through: Welcome, Rhythm, Glasses, Preferences, Done.
  for (let step = 0; step < 4; step += 1) {
    await wizard.getByRole('button', { name: 'Next' }).click()
  }

  await expect(wizard.getByRole('heading', { name: 'All set' })).toBeVisible()
  await wizard.getByRole('button', { name: /Start protecting my eyes/i }).click()

  // Setup is recorded, and the wizard is gone.
  await expect
    .poll(async () =>
      app.evaluate(async ({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some((w) => /Set up LookAway/i.test(w.getTitle())),
      ),
    )
    .toBe(false)
})

test('the overlay floats above everything, with the properties it should have', async () => {
  await waitForWindow(/Set up LookAway/i)
  const wizard = await app.firstWindow()
  await wizard.getByRole('button', { name: /Skip setup/i }).click()

  await waitForWindow(/LookAway timer/i)

  const overlay = await app.evaluate(async ({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((w) => /LookAway timer/i.test(w.getTitle()))
    if (!window) return null
    const bounds = window.getBounds()
    return {
      alwaysOnTop: window.isAlwaysOnTop(),
      resizable: window.isResizable(),
      // The widget is moved by the renderer's own drag handler through IPC,
      // never by the window manager.
      movable: window.isMovable(),
      visible: window.isVisible(),
      width: bounds.width,
      height: bounds.height,
    }
  })

  expect(overlay).not.toBeNull()
  expect(overlay?.alwaysOnTop).toBe(true)
  expect(overlay?.resizable).toBe(false)
  expect(overlay?.movable).toBe(false)
  expect(overlay?.visible).toBe(true)
  // Sized exactly to its content: a transparent window is hit-testable across
  // its whole rectangle, so padding would swallow clicks meant for what is
  // behind it.
  expect(overlay?.height).toBe(64)
  expect([64, 232]).toContain(overlay?.width)
})

test('a break covers every display, and can be skipped', async () => {
  await waitForWindow(/Set up LookAway/i)
  const wizard = await app.firstWindow()
  await wizard.getByRole('button', { name: /Skip setup/i }).click()
  await waitForWindow(/LookAway timer/i)

  const displayCount = await app.evaluate(async ({ screen }) => screen.getAllDisplays().length)

  // The dashboard's "Break now" button, which is the user-facing route — the
  // tray menu and the global shortcut both end up in the same place.
  await app.evaluate(async ({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()
      .find((window) => window.getTitle() === 'LookAway')
      ?.show()
  })

  const dashboard = await waitForDashboard()
  await dashboard.getByRole('button', { name: 'Break now' }).click()

  await expect
    .poll(
      async () =>
        app.evaluate(
          async ({ BrowserWindow }) =>
            BrowserWindow.getAllWindows().filter((w) => /Time to look away/i.test(w.getTitle()))
              .length,
        ),
      { timeout: 15_000, message: 'break screens did not open' },
    )
    .toBe(displayCount)

  // Skipping needs deliberate effort — two clicks, or a 600ms hold — so that a
  // reflexive click cannot dismiss a break.
  const breakScreen = await findWindow(/Time to look away/i)
  const skip = breakScreen.getByRole('button', { name: /^Skip$/ })
  await skip.click()
  await expect(breakScreen.getByRole('button', { name: /Click again to skip/i })).toBeVisible()
  await breakScreen.getByRole('button', { name: /Click again to skip/i }).click()

  await expect
    .poll(
      async () =>
        app.evaluate(async ({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().some((w) => /Time to look away/i.test(w.getTitle())),
        ),
      { timeout: 15_000, message: 'break screens did not close' },
    )
    .toBe(false)
})

/** The dashboard page object, once it exists. */
async function waitForDashboard(): Promise<Page> {
  await waitForWindow(/^LookAway$/)
  return findWindow(/^LookAway$/)
}

/** Finds an open window by title and returns its page. */
async function findWindow(pattern: RegExp): Promise<Page> {
  for (const page of app.windows()) {
    if (pattern.test(await page.title())) return page
  }
  throw new Error(`no page matching ${pattern}`)
}

test('a global shortcut can be rebound by pressing the new combination', async () => {
  await waitForWindow(/Set up LookAway/i)
  const wizard = await app.firstWindow()
  await wizard.getByRole('button', { name: /Skip setup/i }).click()
  await waitForWindow(/LookAway timer/i)

  await app.evaluate(async ({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()
      .find((window) => window.getTitle() === 'LookAway')
      ?.show()
  })

  const dashboard = await waitForDashboard()
  await dashboard.getByRole('button', { name: 'Settings' }).click()

  const capture = dashboard.getByRole('button', { name: 'Take a break now' })
  await capture.scrollIntoViewIfNeeded()
  await expect(capture).toBeVisible()

  // Click to start recording, then press the combination.
  await capture.click()
  await expect(dashboard.getByText('Press keys…')).toBeVisible()
  await dashboard.keyboard.press('Control+Alt+K')

  // The recorded accelerator reaches the main process, which registers it and
  // reports back — the row shows "Working" only if the OS actually granted it.
  await expect
    .poll(
      async () =>
        app.evaluate(async ({ BrowserWindow }) => {
          const main = BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'LookAway')
          if (!main) return null
          return main.webContents.executeJavaScript(
            `window.lookaway.settings.getAll().then((s) => s.shortcuts.breakNow)`,
          ) as Promise<string>
        }),
      { timeout: 10_000, message: 'the new accelerator was never persisted' },
    )
    .toBe('CmdOrCtrl+Alt+K')
})
