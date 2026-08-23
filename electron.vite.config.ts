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
}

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
      alias: { ...sharedAliases, '@main': r('src/main') },
    },
    build: {
      rollupOptions: {
        input: { index: r('src/main/index.ts') },
        // The setup module is loaded through a failure-tolerant dynamic import.
        // Rollup must not treat its absence as a fatal build error (see §9 of SPEC.md).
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
