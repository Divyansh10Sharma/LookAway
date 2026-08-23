import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const rootDir = dirname(fileURLToPath(import.meta.url))
const r = (...segments: string[]): string => resolve(rootDir, ...segments)

/**
 * Every renderer surface gets its own HTML entry and its own React root.
 * Entries are added as each surface lands (see the build phases in SPEC.md §12).
 */
const rendererEntries = {
  index: r('src/renderer/index.html'),
  overlay: r('src/renderer/overlay.html'),
  break: r('src/renderer/break.html'),
  toast: r('src/renderer/toast.html'),
  camera: r('src/renderer/camera.html'),
  /**
   * The setup wizard is the one entry that may legitimately not exist.
   *
   * `src/renderer/src/setup/` is part of the removable unit described in
   * SPEC.md §9, and a Rollup input pointing at a deleted file is a hard build
   * error. Everywhere else in this config the entries are listed outright;
   * here the filesystem is consulted, because "this may have been deleted on
   * purpose" is exactly the case being supported.
   */
  ...(existsSync(r('src/renderer/setup.html')) ? { setup: r('src/renderer/setup.html') } : {}),
}

/**
 * The detachable setup module (SPEC.md §9).
 *
 * When it is present it is bundled like anything else. When it has been
 * deleted, the path is marked **external** so Rollup leaves the dynamic import
 * alone instead of failing the build — an unresolved dynamic import is a hard
 * error, not a warning, whatever `onwarn` says. The import then fails at
 * runtime, which is precisely the case `maybeRunSetup` is built to survive.
 */
const SETUP_MODULE_PATH = r('src/main/setup/setupModule.ts')
const setupModuleExists = existsSync(SETUP_MODULE_PATH)

const sharedAliases = {
  '@shared': r('src/shared'),
  '@vision': r('src/vision'),
}

/** Bundled assets — sounds, models, fonts — live outside the renderer root. */
const resourcesAlias = { '@resources': r('resources') }

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: { ...sharedAliases, '@main': r('src/main'), '@setup': r('src/main/setup') },
    },
    build: {
      rollupOptions: {
        input: { index: r('src/main/index.ts') },
        // See SETUP_MODULE_PATH above: absent means external, not fatal.
        external: setupModuleExists ? [] : ['@setup/setupModule'],
        onwarn(warning, warn) {
          if (warning.code === 'UNRESOLVED_IMPORT') return
          warn(warning)
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: sharedAliases },
    build: {
      rollupOptions: {
        input: { index: r('src/preload/index.ts') },
        // Sandboxed preload scripts must be CommonJS: Electron does not support
        // ESM preloads when `sandbox: true`. The main process stays ESM.
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: r('src/renderer'),
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { ...sharedAliases, ...resourcesAlias, '@renderer': r('src/renderer/src') },
    },
    // The dev server must be allowed to read the bundled assets, which sit
    // outside the renderer root.
    server: { fs: { allow: [r('.')] } },
    // The inference worker is a module worker, matching what the development
    // server produces, so development and the build behave identically.
    worker: { format: 'es' },
    build: {
      rollupOptions: { input: rendererEntries },
    },
  },
})
