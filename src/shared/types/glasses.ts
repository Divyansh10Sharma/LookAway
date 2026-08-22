/** The glasses-detection domain. No image data ever appears in these types. */

/**
 * The outcome of a single detection run.
 *
 * `wearing` is deliberately nullable: no face in frame means we know nothing,
 * which is different from knowing the user has no glasses on.
 */
export interface GlassesResult {
  readonly wearing: boolean | null
  /** 0–1. How strongly the features separated from the decision boundary. */
  readonly confidence: number
  readonly faceFound: boolean
  /** How long the whole check took, capture through inference. */
  readonly durationMs: number
  /** How long the camera hardware was actually streaming. */
  readonly cameraOnMs: number
}

/** Why a scheduled check did not run. Surfaced as a dashboard status chip. */
export type GlassesUnavailableReason =
  | 'disabled'
  | 'permission-denied'
  | 'no-camera'
  | 'camera-busy'
  | 'model-unavailable'
  | 'unknown-error'

export type GlassesStatusKind = 'idle' | 'checking' | 'ok' | 'snoozed' | 'unavailable'

export interface GlassesStatus {
  readonly kind: GlassesStatusKind
  readonly enabled: boolean
  /** Epoch ms of the next scheduled check, null when not scheduled. */
  readonly nextCheckAt: number | null
  readonly lastResult: GlassesResult | null
  readonly lastCheckedAt: number | null
  readonly reason: GlassesUnavailableReason | null
  /** Epoch ms at which a snooze expires. */
  readonly snoozedUntil: number | null
  readonly consecutiveIgnoredToasts: number
}

export interface CameraDevice {
  readonly deviceId: string
  readonly label: string
}

/** Progress reported while the onboarding calibration collects samples. */
export interface CalibrationProgress {
  readonly wearingSamples: number
  readonly notWearingSamples: number
  readonly targetPerClass: number
}

export interface CalibrationOutcome {
  readonly ok: boolean
  readonly thresholds: readonly number[]
  /** Separation between the two classes; below ~0.15 the fit is not trustworthy. */
  readonly margin: number
  readonly message: string
}
