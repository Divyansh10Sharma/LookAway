/**
 * The contract between the main process and the hidden camera window.
 *
 * Deliberately narrow: main asks for a capture, the camera window answers with
 * numbers. No image data appears in either direction, and none can — a frame
 * never leaves the renderer that captured it (SPEC.md §6).
 */

import type { GlassesResult } from './glasses'

/** What a capture is for. */
export type CaptureMode = 'detect' | 'sample'

export interface CaptureRequest {
  /** Correlates the reply with the request that asked for it. */
  readonly requestId: string
  readonly mode: CaptureMode
  readonly deviceId: string | null
  /** The packed calibration model, or null to use the built-in weights. */
  readonly thresholds: readonly number[] | null
  /** For `sample` mode: which class the user says this frame belongs to. */
  readonly sampleWearing?: boolean
}

/** A capture that produced a verdict. */
export interface CaptureSuccess {
  readonly requestId: string
  readonly ok: true
  readonly result: GlassesResult
  /** For `sample` mode: the measured feature vector, to be fitted later. */
  readonly features: readonly number[] | null
}

/** A capture that could not happen. */
export interface CaptureFailure {
  readonly requestId: string
  readonly ok: false
  /** A `getUserMedia` error name, or `model` when the detector could not load. */
  readonly errorName: string
}

export type CaptureReport = CaptureSuccess | CaptureFailure

/**
 * Everything the inference worker needs, read from disk by the main process.
 *
 * The bytes are handed over rather than fetched from a URL for two reasons.
 * MediaPipe would `fetch` a path, and this app makes no requests of any kind;
 * and the development server rewrites `.js` it serves, which corrupts an
 * Emscripten glue script that has to be loaded verbatim with `importScripts`.
 * Bytes behave identically in development and in a packaged build.
 */
export interface VisionAssets {
  /** The FaceLandmarker `.task` bundle. */
  readonly model: ArrayBuffer
  /** MediaPipe's Emscripten loader script, as UTF-8 source. */
  readonly wasmLoader: ArrayBuffer
  readonly wasmBinary: ArrayBuffer
}

/**
 * What a small floating notice is asked to show.
 *
 * Two variants share one window because they share all of its behaviour —
 * slide in from the side, count down a thin progress line, pause on hover,
 * never take focus. A `reminder` offers a snooze; a `coach` mark is a one-time
 * hint with nothing to snooze.
 */
export type ToastVariant = 'reminder' | 'coach'

export interface ToastPayload {
  readonly variant: ToastVariant
  readonly title: string
  readonly body: string
  readonly durationMs: number
  readonly snoozeMinutes: number
}
