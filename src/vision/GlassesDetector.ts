/**
 * The detector interface, and the factory that chooses one.
 *
 * Defined as an interface so the heuristic can be replaced — by a learned
 * model, or by nothing at all — without anything else changing (SPEC.md §6).
 */

import type { GlassesResult } from '@shared/types/glasses'
import type { RgbaImage } from './imageOps'
import type { FaceLandmarkProvider } from './landmarks'
import type { CalibrationModel } from './calibration'
import { LandmarkHeuristicDetector } from './detectors/LandmarkHeuristicDetector'
import { NullDetector } from './detectors/NullDetector'

export interface GlassesDetector {
  init(): Promise<void>
  detect(frames: readonly RgbaImage[]): Promise<GlassesResult>
  dispose(): void
}

export interface DetectorOptions {
  /** Null disables detection entirely; the null detector answers "unknown". */
  readonly landmarks: FaceLandmarkProvider | null
  /** The user's fitted boundary, or null to use the built-in defaults. */
  readonly calibration?: CalibrationModel | null
  readonly now?: () => number
}

export function createGlassesDetector(options: DetectorOptions): GlassesDetector {
  if (!options.landmarks) return new NullDetector()
  return new LandmarkHeuristicDetector({
    landmarks: options.landmarks,
    calibration: options.calibration ?? null,
    now: options.now,
  })
}
