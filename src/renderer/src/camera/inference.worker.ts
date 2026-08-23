/**
 * Inference, off the main thread.
 *
 * MediaPipe's face mesh is the expensive part of a check — tens of
 * milliseconds a frame on the CPU delegate — and SPEC.md §6 asks for it to run
 * off the main thread. Everything after it is this project's own pure vision
 * code, which runs here too so the frames never have to cross a thread twice.
 *
 * The frames arrive by structured clone, which means the copies in the camera
 * window are independent of these. Both are zeroed: this side when the worker
 * is done, the other side by `zeroFrames`.
 */

import { FaceLandmarker } from '@mediapipe/tasks-vision'
import type { GlassesResult } from '@shared/types/glasses'
import type { VisionAssets } from '@shared/types/camera'
import { createGlassesDetector, type GlassesDetector } from '@vision/GlassesDetector'
import type { FaceLandmarkProvider, Landmark } from '@vision/landmarks'
import { faceRegions } from '@vision/landmarks'
import { extractFeatures } from '@vision/features'
import type { RgbaImage } from '@vision/imageOps'
import type { CalibrationModel } from '@vision/calibration'

export interface InitMessage {
  readonly type: 'init'
  readonly assets: VisionAssets
}

export interface DetectMessage {
  readonly type: 'detect'
  readonly requestId: string
  readonly frames: ImageData[]
  readonly thresholds: readonly number[] | null
  /** Sample mode also returns the raw feature vector, for calibration. */
  readonly wantFeatures: boolean
}

export type WorkerRequest = InitMessage | DetectMessage

export type WorkerResponse =
  | { type: 'ready' }
  | { type: 'error'; message: string }
  | {
      type: 'result'
      requestId: string
      result: GlassesResult
      features: readonly number[] | null
    }

/** Wraps MediaPipe behind the interface `src/vision` is written against. */
class MediaPipeProvider implements FaceLandmarkProvider {
  private landmarker: FaceLandmarker | null = null
  private objectUrls: string[] = []

  constructor(private readonly assets: VisionAssets) {}

  async init(): Promise<void> {
    if (this.landmarker) return

    /**
     * MediaPipe wants two URLs it can load its runtime from, and both are
     * served here out of memory as blobs.
     *
     * The loader is MediaPipe's *ES-module* build, which matters. Its classic
     * build publishes the Emscripten factory by declaring a top-level `var`,
     * which only becomes a global under `importScripts` in a classic worker.
     * This is a module worker — Vite's development server produces one
     * whatever worker format is configured — where `importScripts` throws, and
     * MediaPipe's own fallback quietly `import()`s the glue instead, leaving
     * the factory in module scope and failing with "ModuleFactory not set".
     * The module build assigns `globalThis.ModuleFactory` itself, so it works
     * either way.
     *
     * Serving both as blobs keeps the bytes verbatim — a development server
     * that rewrites `.js` would corrupt the glue — and never touches the
     * network.
     *
     * The fileset is built by hand rather than through `FilesetResolver`, which
     * expects a directory it can append filenames to. `WasmFileset` is declared
     * but not exported by the package, so the shape is restated here.
     */
    const loaderUrl = this.toObjectUrl(this.assets.wasmLoader, 'text/javascript')
    const binaryUrl = this.toObjectUrl(this.assets.wasmBinary, 'application/wasm')

    const fileset = {
      wasmLoaderPath: loaderUrl,
      wasmBinaryPath: binaryUrl,
    } satisfies { wasmLoaderPath: string; wasmBinaryPath: string }

    this.landmarker = await FaceLandmarker.createFromOptions(fileset, {
      baseOptions: {
        // Bytes, not a path: a path would make MediaPipe fetch the model, and
        // this app makes no requests of any kind.
        modelAssetBuffer: new Uint8Array(this.assets.model),
        // CPU rather than GPU: a hidden window has no compositor surface to
        // share, and 640×480 on the CPU is well inside the time budget.
        delegate: 'CPU',
      },
      runningMode: 'IMAGE',
      numFaces: 1,
    })
  }

  private toObjectUrl(bytes: BlobPart, type: string): string {
    const url = URL.createObjectURL(new Blob([bytes], { type }))
    this.objectUrls.push(url)
    return url
  }

  async detect(image: RgbaImage): Promise<readonly Landmark[] | null> {
    if (!this.landmarker) return null

    const result = this.landmarker.detect(image as ImageData)
    const face = result.faceLandmarks[0]
    return face && face.length > 0 ? face : null
  }

  dispose(): void {
    this.landmarker?.close()
    this.landmarker = null
    for (const url of this.objectUrls) URL.revokeObjectURL(url)
    this.objectUrls = []
  }
}

let provider: MediaPipeProvider | null = null
let detector: GlassesDetector | null = null
let currentThresholds: readonly number[] | null | undefined

function post(message: WorkerResponse): void {
  self.postMessage(message)
}

/** Rebuilds the detector when the calibration changes; reuses it otherwise. */
function detectorFor(thresholds: readonly number[] | null): GlassesDetector {
  const changed = JSON.stringify(thresholds) !== JSON.stringify(currentThresholds)
  if (detector && !changed) return detector

  currentThresholds = thresholds
  const calibration: CalibrationModel | null = thresholds
    ? { thresholds, margin: 1, calibratedAt: '' }
    : null

  detector = createGlassesDetector({ landmarks: provider, calibration })
  return detector
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const message = event.data

  if (message.type === 'init') {
    provider = new MediaPipeProvider(message.assets)
    void provider
      .init()
      .then(() => post({ type: 'ready' }))
      .catch((error: unknown) => {
        post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
      })
    return
  }

  if (message.type === 'detect') {
    void (async () => {
      try {
        const active = detectorFor(message.thresholds)
        await active.init()

        const result = await active.detect(message.frames)

        let features: readonly number[] | null = null
        if (message.wantFeatures && provider) {
          const first = message.frames[0]
          if (first) {
            const landmarks = await provider.detect(first)
            const regions = landmarks ? faceRegions(landmarks, first.width, first.height) : null
            if (regions) features = extractFeatures(first, regions)
          }
        }

        post({ type: 'result', requestId: message.requestId, result, features })
      } catch (error) {
        post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
      } finally {
        // This worker's copies of the frames, wiped before the next message.
        for (const frame of message.frames) frame.data.fill(0)
      }
    })()
  }
})
