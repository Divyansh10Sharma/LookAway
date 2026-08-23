/**
 * Main-process entry point.
 *
 * Nothing but the launch sequence: set up logging, take the single-instance
 * lock, install the crash handlers, and hand over to `Lifecycle`, which calls
 * into `Application` once Electron is ready. The dependency graph itself lives
 * in `app/bootstrap.ts`.
 */

import { app } from 'electron'
import { initLogging } from '@main/app/logging'
import { Lifecycle } from '@main/app/lifecycle'
import { Application } from '@main/app/bootstrap'

const isDev = !app.isPackaged
initLogging(isDev)

// Annotated explicitly: `application` and `lifecycle` refer to one another, so
// TypeScript cannot infer either from its own initialiser.
const application: Application = new Application({
  isDev,
  quit: () => lifecycle.quit(),
  isQuitting: () => lifecycle.isQuitting(),
})

const lifecycle: Lifecycle = new Lifecycle({
  start: () => application.start(),
  showMain: () => application.showMain(),
  stop: () => application.stop(),
})

if (!lifecycle.acquireSingleInstanceLock()) {
  app.quit()
} else {
  lifecycle.installCrashHandlers()
  void lifecycle.run()
}
