/**
 * The first-run setup flow. **This is the detachable file** (SPEC.md §9).
 *
 * Deleting `src/main/setup/setupModule.ts` must leave a project that
 * type-checks, builds, and boots straight into the dashboard with sensible
 * defaults, with no other file needing to change. `tests/detachability.test.ts`
 * proves it by doing exactly that.
 *
 * Three things make that work, and all three live outside this file so that
 * removing it cannot break them:
 *
 * 1. **The call site is a failure-tolerant dynamic import.** `lifecycle.ts`
 *    imports this path inside a `try`, treats "module not found" as "there is
 *    no setup flow", and marks setup complete so nothing waits on it.
 * 2. **The types are in `src/shared/types/setup.ts`.** `lifecycle.ts` has to
 *    describe the shape of something that may not exist.
 * 3. **The `setup:*` IPC handlers are in `src/main/ipc/handlers/setup.ts`.**
 *    Marking setup done is a settings write; settings outlive the wizard.
 *
 * What is left here is only orchestration: decide whether to run, open the
 * window, wait, and report how it went. The wizard's UI is
 * `src/renderer/src/setup/`, which is part of the same removable unit —
 * removing both is safe, and removing only this file is safe too, because the
 * orphaned UI is then never loaded.
 */

import type { SetupDeps, SetupModule, SetupOutcome } from '@shared/types/setup'

/**
 * The version of the flow itself.
 *
 * Stored alongside `setup.completed` so a future release that adds a step can
 * tell "has seen setup" from "has seen *this* setup" and offer the new part,
 * rather than either repeating the whole thing or silently skipping it.
 */
const SETUP_FLOW_VERSION = 1

class FirstRunSetup implements SetupModule {
  constructor(private readonly deps: SetupDeps) {}

  /**
   * Setup runs once.
   *
   * Skipping counts as having seen it — someone who dismissed the wizard does
   * not want it again at every launch. Settings → "Run setup again" is the way
   * back, and it clears the flag rather than calling this.
   */
  shouldRun(): boolean {
    return !this.deps.settings.get('setup.completed')
  }

  async run(): Promise<SetupOutcome> {
    this.deps.log.info('Running first-run setup')

    try {
      await this.deps.showSetupWindow()
    } catch (error) {
      // A window that cannot open must not stop the app from starting. The
      // user gets the defaults, which are the same ones the wizard would have
      // offered them.
      this.deps.log.warn('The setup window could not be opened; continuing with defaults.', error)
      this.markComplete()
      return 'unavailable'
    }

    // The window closes on both "finish" and "skip", and the handler for each
    // has already written `setup.completed`. Reading it back is how this tells
    // the two apart from a window the user simply closed.
    const completed = this.deps.settings.get('setup.completed')

    if (!completed) {
      // Closed with the title-bar button: treated as skipping, for the same
      // reason skipping is not a deferral.
      this.deps.log.info('Setup was dismissed; continuing with defaults.')
      this.markComplete()
      return 'skipped'
    }

    this.deps.settings.set('setup.version', SETUP_FLOW_VERSION)
    this.deps.log.info('Setup finished')
    return 'completed'
  }

  private markComplete(): void {
    this.deps.settings.set('setup.completed', true)
    this.deps.settings.set('setup.completedAt', new Date().toISOString())
    this.deps.settings.set('setup.version', SETUP_FLOW_VERSION)
  }
}

export default function createSetupModule(deps: SetupDeps): SetupModule {
  return new FirstRunSetup(deps)
}
