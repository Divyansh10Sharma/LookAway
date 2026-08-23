/**
 * The default detector: find the face, measure three regions, score the result
 * against a linear boundary.
 *
 * Two rules shape everything here, and both come from the same place — a false
 * nag is far worse than a missed one (SPEC.md §6):
 *
 * 1. **No face means no answer.** `wearing` is null, not false. Absence of a
 *    face is not absence of glasses, and a user who walked away must never come
 *    back to a reminder that was triggered by their empty chair.
 * 2. **Disagreement means no answer.** If the frames of a single capture do not
 *    agree with each other, the whole check reports unknown rather than going
 *    with the majority. Temporal smoothing across checks lives one level up, in
 *    `GlassesService`; this is the within-capture half of it.
 * 3. **Uncertainty from an uncalibrated model means no answer.** Without a
 *    fitted boundary a score near zero carries almost no information, so a
 *    verdict that close to the line is withheld rather than reported.
 */

import type { GlassesResult } from '@shared/types/glasses'
import type { GlassesDetector } from '../GlassesDetector'
import type { RgbaImage } from '../imageOps'
import { faceRegions, type FaceLandmarkProvider } from '../landmarks'
import { extractFeatures, type FeatureVector } from '../features'
import {
  DEFAULT_MODEL,
  UNCALIBRATED_CONFIDENCE_FLOOR,
  confidenceFromScore,
  isModelUsable,
  score,
  type CalibrationModel,
} from '../calibration'

/** How many of a capture's frames must agree before the answer is reported. */
const AGREEMENT_FRACTION = 0.6

export interface LandmarkHeuristicOptions {
  readonly landmarks: FaceLandmarkProvider
  readonly calibration: CalibrationModel | null
  readonly now?: () => number
}

/** One frame's contribution to the verdict. */
interface FrameReading {
  readonly features: FeatureVector
  readonly rawScore: number
}

export class LandmarkHeuristicDetector implements GlassesDetector {
  private readonly now: () => number
  private readonly model: CalibrationModel
  private initialised = false

  constructor(private readonly options: LandmarkHeuristicOptions) {
    this.now = options.now ?? (() => Date.now())
    // A calibration from a build with a different feature set is not
    // interpretable, so fall back rather than scoring against nonsense.
    this.model = isModelUsable(options.calibration)
      ? (options.calibration as CalibrationModel)
      : DEFAULT_MODEL
  }

  async init(): Promise<void> {
    if (this.initialised) return
    await this.options.landmarks.init()
    this.initialised = true
  }

  /** True when the fitted per-user boundary is in use rather than the defaults. */
  isCalibrated(): boolean {
    return this.model !== DEFAULT_MODEL
  }

  async detect(frames: readonly RgbaImage[]): Promise<GlassesResult> {
    const started = this.now()

    if (frames.length === 0) {
      return this.unknown(started, false)
    }

    const readings: FrameReading[] = []

    for (const frame of frames) {
      const landmarks = await this.options.landmarks.detect(frame)
      if (!landmarks) continue

      const regions = faceRegions(landmarks, frame.width, frame.height)
      if (!regions) continue

      const features = extractFeatures(frame, regions)
      const rawScore = score(this.model, features)
      if (rawScore === null) continue

      readings.push({ features, rawScore })
    }

    // Rule 1: nothing to go on.
    if (readings.length === 0) {
      return this.unknown(started, false)
    }

    const positives = readings.filter((reading) => reading.rawScore > 0).length
    const agreement = Math.max(positives, readings.length - positives) / readings.length

    const meanScore = readings.reduce((sum, reading) => sum + reading.rawScore, 0) / readings.length

    // Rule 2: the frames of one capture disagreed with each other.
    if (agreement < AGREEMENT_FRACTION) {
      return {
        wearing: null,
        confidence: 0,
        faceFound: true,
        durationMs: this.now() - started,
        cameraOnMs: 0,
      }
    }

    const wearing = meanScore > 0
    const confidence = Math.abs(confidenceFromScore(meanScore) - 0.5) * 2

    // Rule 3: the built-in weights are a starting point, not a fitted model.
    if (!this.isCalibrated() && confidence < UNCALIBRATED_CONFIDENCE_FLOOR) {
      return {
        wearing: null,
        confidence,
        faceFound: true,
        durationMs: this.now() - started,
        cameraOnMs: 0,
      }
    }

    return {
      wearing,
      confidence,
      faceFound: true,
      durationMs: this.now() - started,
      cameraOnMs: 0,
    }
  }

  dispose(): void {
    this.options.landmarks.dispose()
    this.initialised = false
  }

  private unknown(started: number, faceFound: boolean): GlassesResult {
    return {
      wearing: null,
      confidence: 0,
      faceFound,
      durationMs: this.now() - started,
      cameraOnMs: 0,
    }
  }
}
