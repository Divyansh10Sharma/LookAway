/**
 * Reading the bundled vision runtime off disk.
 *
 * All three pieces — the face-landmark model, MediaPipe's Emscripten loader,
 * and the WASM binary — are read here and handed to the camera window as bytes.
 *
 * Two reasons it is done this way rather than by pointing MediaPipe at URLs.
 * MediaPipe would `fetch` a URL, and this app makes no requests of any kind
 * (SPEC.md §2). And the development server rewrites the `.js` it serves, which
 * corrupts a glue script that has to be loaded verbatim with `importScripts` —
 * bytes behave the same in development and in a packaged build, which a URL
 * emphatically does not.
 *
 * Everything is read once and kept: together it is about 15MB, and re-reading
 * it per check would cost far more than holding it.
 */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import type { VisionAssets } from '@shared/types/camera'
import { createLogger, type Logger } from '@main/app/logging'

const MODEL_FILE = 'face_landmarker.task'
/** The ES-module build; see the note in `scripts/fetch-model.mjs`. */
const WASM_LOADER_FILE = 'vision_wasm_module_internal.js'
const WASM_BINARY_FILE = 'vision_wasm_module_internal.wasm'

/** In development the resources folder sits at the project root. */
function modelDirectory(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'models')
    : join(process.cwd(), 'resources', 'models')
}

function toArrayBuffer(bytes: Buffer): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

export class ModelLoader {
  private readonly log: Logger
  private cached: VisionAssets | null = null
  private missing = false

  constructor(logger?: Logger) {
    this.log = logger ?? createLogger('model')
  }

  /**
   * The vision runtime, or null when any part of it is absent.
   *
   * A missing runtime is a normal outcome for a source checkout that has not
   * run `npm run fetch-model` yet. Glasses mode reports itself unavailable and
   * everything else carries on.
   */
  async read(): Promise<VisionAssets | null> {
    if (this.cached) return this.copy(this.cached)
    if (this.missing) return null

    const directory = modelDirectory()

    try {
      const [model, wasmLoader, wasmBinary] = await Promise.all([
        readFile(join(directory, MODEL_FILE)),
        readFile(join(directory, WASM_LOADER_FILE)),
        readFile(join(directory, WASM_BINARY_FILE)),
      ])

      this.cached = {
        model: toArrayBuffer(model),
        wasmLoader: toArrayBuffer(wasmLoader),
        wasmBinary: toArrayBuffer(wasmBinary),
      }

      const total = model.length + wasmLoader.length + wasmBinary.length
      this.log.info(`Loaded the vision runtime (${(total / 1e6).toFixed(1)} MB)`)
      return this.copy(this.cached)
    } catch (error) {
      this.missing = true
      this.log.warn(
        `The vision runtime is not in ${directory}. Glasses mode will report itself unavailable. Run "npm run fetch-model" to install it.`,
        error,
      )
      return null
    }
  }

  /**
   * A fresh copy per request.
   *
   * The camera window transfers these buffers into its worker, which detaches
   * them; handing out the cached ones would empty the cache on first use.
   */
  private copy(assets: VisionAssets): VisionAssets {
    return {
      model: assets.model.slice(0),
      wasmLoader: assets.wasmLoader.slice(0),
      wasmBinary: assets.wasmBinary.slice(0),
    }
  }
}
