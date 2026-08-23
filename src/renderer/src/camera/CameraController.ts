/**
 * The hidden camera window's whole job.
 *
 * It waits for the main process to ask for a capture, opens the camera for as
 * little time as it can, hands the pixels to a worker, wipes them, and reports
 * numbers back. It renders nothing and has no UI.
 */

import { ipc } from '@renderer/lib/ipc'
import type { CaptureRequest } from '@shared/types/camera'
import { captureFrames, listCameras, zeroFrames } from './capture'
import InferenceWorker from './inference.worker?worker'
import type { WorkerRequest, WorkerResponse } from './inference.worker'

/** Waiting on the worker for longer than this means something is wrong. */
const INFERENCE_TIMEOUT_MS = 8000

export class CameraController {
  private worker: Worker | null = null
  private ready: Promise<void> | null = null
  private readonly pending = new Map<
    string,
    (response: Extract<WorkerResponse, { type: 'result' }>) => void
  >()

  private unsubscribe: (() => void) | null = null

  start(): void {
    this.unsubscribe = ipc.camera.onCapture((request) => {
      void this.handle(request)
    })
    // Reporting devices needs a permission grant to produce real labels, so it
    // is done lazily rather than at startup.
  }

  dispose(): void {
    this.unsubscribe?.()
    this.unsubscribe = null
    this.worker?.terminate()
    this.worker = null
    this.ready = null
    this.pending.clear()
  }

  // --------------------------------------------------------------- internals

  /** Boots the worker and loads the model. Runs once, lazily. */
  private ensureWorker(): Promise<void> {
    if (this.ready) return this.ready

    this.ready = (async () => {
      const assets = await ipc.camera.getAssets()
      if (!assets) throw new Error('the vision runtime is not installed')

      /**
       * A *classic* worker, not a module one.
       *
       * MediaPipe loads its Emscripten glue with `importScripts`, which only
       * exists in a classic worker. As a module worker the glue is evaluated as
       * an ES module instead, its `ModuleFactory` never reaches the global
       * scope, and initialisation fails with "ModuleFactory not set".
       *
       * The `?worker` import is what makes that reliable: it has Vite bundle
       * the worker to a single IIFE in development as well as in the build.
       * `new Worker(new URL(...))` is served as an ES module in dev whatever
       * type is asked for, which fails on the first `import` statement.
       */
      const worker = new InferenceWorker()
      this.worker = worker

      await new Promise<void>((resolve, reject) => {
        const onMessage = (event: MessageEvent<WorkerResponse>): void => {
          const message = event.data
          if (message.type === 'ready') {
            worker.removeEventListener('message', onMessage)
            resolve()
            return
          }
          if (message.type === 'error') {
            worker.removeEventListener('message', onMessage)
            reject(new Error(message.message))
          }
        }
        worker.addEventListener('message', onMessage)
        worker.addEventListener('error', (event) => reject(new Error(event.message)))

        // Transferred rather than copied: the three buffers come to about
        // 15MB, and this side has no further use for them.
        const init: WorkerRequest = { type: 'init', assets }
        worker.postMessage(init, [assets.model, assets.wasmLoader, assets.wasmBinary])
      })

      worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
        const message = event.data
        if (message.type !== 'result') return
        this.pending.get(message.requestId)?.(message)
        this.pending.delete(message.requestId)
      })
    })()

    return this.ready
  }

  private async handle(request: CaptureRequest): Promise<void> {
    try {
      await this.ensureWorker()
    } catch (error) {
      // A missing or unloadable model is not a camera failure, and is reported
      // separately so the dashboard can say which it was. The detail goes to
      // the console, which the main process mirrors into its log — a hidden
      // window with no UI has nowhere else to report a problem.
      this.ready = null
      console.error('Could not start the inference worker:', error)
      await ipc.camera.report({ requestId: request.requestId, ok: false, errorName: 'model' })
      return
    }

    let capture: Awaited<ReturnType<typeof captureFrames>>
    try {
      capture = await captureFrames(request.deviceId)
    } catch (error) {
      await ipc.camera.report({
        requestId: request.requestId,
        ok: false,
        errorName: error instanceof DOMException ? error.name : 'unknown',
      })
      return
    }

    try {
      const inference = await this.infer(request, capture.frames)

      // The split is worth having in the log: it is the difference between
      // "the app is slow" and "the camera driver takes two seconds to wake up".
      // Warn-level because this window has no UI and the main process only
      // mirrors warnings and errors from a packaged build.
      console.warn(
        `[capture] open=${Math.round(capture.openMs)}ms grab=${Math.round(capture.grabMs)}ms`,
      )

      await ipc.camera.report({
        requestId: request.requestId,
        ok: true,
        result: { ...inference.result, cameraOnMs: Math.round(capture.cameraOnMs) },
        features: inference.features,
      })
    } catch (error) {
      console.error('Inference failed:', error)
      await ipc.camera.report({
        requestId: request.requestId,
        ok: false,
        errorName: 'inference',
      })
    } finally {
      // The pixels are gone the moment they are no longer needed — before the
      // report is even sent, on the failure path.
      zeroFrames(capture.frames)
    }
  }

  private infer(
    request: CaptureRequest,
    frames: ImageData[],
  ): Promise<Extract<WorkerResponse, { type: 'result' }>> {
    const worker = this.worker
    if (!worker) return Promise.reject(new Error('worker is not running'))

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(request.requestId)
        reject(new Error('inference timed out'))
      }, INFERENCE_TIMEOUT_MS)

      this.pending.set(request.requestId, (response) => {
        clearTimeout(timer)
        resolve(response)
      })

      const message: WorkerRequest = {
        type: 'detect',
        requestId: request.requestId,
        frames,
        thresholds: request.thresholds,
        wantFeatures: request.mode === 'sample',
      }
      worker.postMessage(message)
    })
  }
}

export { listCameras }
