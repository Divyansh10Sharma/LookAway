/**
 * Learning a per-user decision boundary from onboarding samples.
 *
 * This is a two-class problem with about ten examples a side, so a linear
 * separator is not a compromise — it is the right model. Anything with more
 * capacity would fit the lighting in the room the samples were taken in.
 *
 * The method is a nearest-mean classifier scaled by within-class spread, which
 * is Fisher's linear discriminant with a diagonal covariance. It needs no
 * iteration, cannot fail to converge, and its weights stay interpretable — a
 * large weight on `bridgeLongestRun` means this user's glasses were recognised
 * mostly by the bar across the nose.
 *
 * Only the resulting numbers are ever stored. The frames they were measured
 * from are gone before this function is called (SPEC.md §6).
 */

import { FEATURE_COUNT, type FeatureVector } from './features'
import { meanAndDeviation } from './imageOps'

/** How many samples of each class calibration asks for. */
export const CALIBRATION_TARGET_PER_CLASS = 10
/** Below this many, a fit is not attempted at all. */
export const CALIBRATION_MINIMUM_PER_CLASS = 4

/**
 * A margin under this means the two classes overlap: the fit is reported as
 * untrustworthy and the built-in defaults are used instead.
 */
export const MINIMUM_USABLE_MARGIN = 0.15

/**
 * A calibration, packed for storage.
 *
 * `thresholds` is the weight vector followed by the bias — one array, because
 * that is the shape the settings schema stores (SPEC.md §7). `score()` unpacks it.
 */
export interface CalibrationModel {
  readonly thresholds: readonly number[]
  readonly margin: number
  readonly calibratedAt: string
}

export interface CalibrationFit {
  readonly model: CalibrationModel | null
  /** How cleanly the two classes separated, 0–1. */
  readonly margin: number
  readonly ok: boolean
  /** Plain-language explanation, shown to the user after calibrating. */
  readonly message: string
}

/**
 * The built-in weights, used until the user calibrates.
 *
 * The weighting reflects how much each signal actually distinguishes a pair of
 * glasses. `bridgeLongestRun` dominates by a wide margin — a long straight bar
 * across the nose bridge is the one thing a bare face never produces — with the
 * specular ratio next, because a lens catches light in a way skin does not. The
 * eye densities and the band count contribute a little; they move in the right
 * direction but overlap between the two classes.
 *
 * **These are a starting point, not a fitted model.** They were set against the
 * synthetic fixtures, which reproduce the structure the features measure but
 * are not photographs, and a real face's absolute values will differ. That is
 * why calibration exists, and why an *uncalibrated* detector refuses to answer
 * unless it is well clear of the boundary — see `UNCALIBRATED_CONFIDENCE_FLOOR`.
 * A false nag is far worse than a missed one (SPEC.md §6).
 */
export const DEFAULT_MODEL: CalibrationModel = Object.freeze({
  thresholds: Object.freeze([
    1.2, // bridgeHorizontalEnergy
    5.0, // bridgeLongestRun — the decisive one
    1.2, // leftEyeEdgeDensity
    1.2, // rightEyeEdgeDensity
    0.4, // eyeHorizontalBands
    6.0, // specularRatio
    -4.9, // bias, midway between the two classes on the fixtures
  ]),
  margin: 0,
  calibratedAt: '',
})

/**
 * How sure an *uncalibrated* detector must be before it commits to an answer.
 *
 * With built-in weights rather than a fitted boundary, a score near zero means
 * very little. Refusing to answer there is what "bias toward not notifying"
 * amounts to in practice: no verdict, so no reminder.
 */
export const UNCALIBRATED_CONFIDENCE_FLOOR = 0.55

/** Splits a packed model back into weights and bias. */
export function unpack(model: CalibrationModel): { weights: number[]; bias: number } {
  const values = [...model.thresholds]
  if (values.length !== FEATURE_COUNT + 1) {
    // A model from a build with a different feature set cannot be interpreted.
    return { weights: [], bias: 0 }
  }
  const bias = values.pop() ?? 0
  return { weights: values, bias }
}

/** True when a stored model matches this build's feature vector. */
export function isModelUsable(model: CalibrationModel | null | undefined): boolean {
  if (!model) return false
  return model.thresholds.length === FEATURE_COUNT + 1
}

/**
 * The signed distance from the decision boundary. Positive means glasses.
 *
 * Returns null when the model cannot be interpreted, so the caller reports
 * "unknown" rather than guessing from a boundary it does not understand.
 */
export function score(model: CalibrationModel, features: FeatureVector): number | null {
  const { weights, bias } = unpack(model)
  if (weights.length !== FEATURE_COUNT) return null

  let total = bias
  for (let i = 0; i < FEATURE_COUNT; i += 1) {
    total += (weights[i] ?? 0) * (features[i] ?? 0)
  }
  return total
}

/**
 * Squashes a signed score into a 0–1 confidence.
 *
 * A logistic curve, with a gentle slope on purpose: a sample just past the
 * boundary should report low confidence, because just past the boundary is
 * exactly where this classifier is least sure.
 */
export function confidenceFromScore(rawScore: number): number {
  return 1 / (1 + Math.exp(-2.2 * rawScore))
}

/**
 * Fits a boundary between the two sets of samples.
 *
 * Each feature is scaled by its pooled within-class spread before the
 * difference of means is taken, so a feature that varies wildly between frames
 * of the *same* class contributes less than one that is stable — which is what
 * makes this robust to a flickering highlight or one badly framed sample.
 */
export function fitCalibration(
  wearing: readonly FeatureVector[],
  notWearing: readonly FeatureVector[],
  now: () => Date = () => new Date(),
): CalibrationFit {
  if (
    wearing.length < CALIBRATION_MINIMUM_PER_CLASS ||
    notWearing.length < CALIBRATION_MINIMUM_PER_CLASS
  ) {
    return {
      model: null,
      margin: 0,
      ok: false,
      message: `Not enough samples yet — ${CALIBRATION_MINIMUM_PER_CLASS} of each is the minimum.`,
    }
  }

  const weights: number[] = []
  const wearingMeans: number[] = []
  const notWearingMeans: number[] = []

  for (let i = 0; i < FEATURE_COUNT; i += 1) {
    const withValues = wearing.map((vector) => vector[i] ?? 0)
    const withoutValues = notWearing.map((vector) => vector[i] ?? 0)

    const withStats = meanAndDeviation(withValues)
    const withoutStats = meanAndDeviation(withoutValues)

    wearingMeans.push(withStats.mean)
    notWearingMeans.push(withoutStats.mean)

    // Pooled spread, floored so a feature that happened to be identical across
    // every sample cannot divide by zero and dominate the whole vector.
    const spread = Math.max(0.02, (withStats.deviation + withoutStats.deviation) / 2)
    weights.push((withStats.mean - withoutStats.mean) / spread)
  }

  const norm = Math.hypot(...weights)
  if (norm < 1e-6) {
    return {
      model: null,
      margin: 0,
      ok: false,
      message: 'The two sets of samples measured the same. Try again with more light on your face.',
    }
  }

  const unit = weights.map((weight) => weight / norm)

  const project = (vector: FeatureVector): number =>
    unit.reduce((sum, weight, index) => sum + weight * (vector[index] ?? 0), 0)

  const wearingProjection = meanAndDeviation(wearing.map(project))
  const notWearingProjection = meanAndDeviation(notWearing.map(project))

  // The boundary sits midway between the class means, along the discriminant.
  const midpoint = (wearingProjection.mean + notWearingProjection.mean) / 2
  const separation = Math.abs(wearingProjection.mean - notWearingProjection.mean)
  const noise = wearingProjection.deviation + notWearingProjection.deviation

  // Separation relative to the spread inside the classes: how far apart they
  // are, measured in units of how much they wobble.
  const margin = separation / (separation + noise + 1e-6)

  // Orient the weights so a positive score always means "wearing".
  const sign = wearingProjection.mean >= notWearingProjection.mean ? 1 : -1
  const oriented = unit.map((weight) => weight * sign)
  const bias = -midpoint * sign

  // Rescale so a typical sample lands around ±1, which is where
  // `confidenceFromScore` is most informative.
  const scale = separation > 1e-6 ? 2 / separation : 1
  const model: CalibrationModel = {
    thresholds: [...oriented.map((weight) => weight * scale), bias * scale],
    margin,
    calibratedAt: now().toISOString(),
  }

  if (margin < MINIMUM_USABLE_MARGIN) {
    return {
      model: null,
      margin,
      ok: false,
      message:
        'Those samples looked too alike to tell apart reliably. LookAway will use its built-in defaults instead — try calibrating again somewhere brighter.',
    }
  }

  return {
    model,
    margin,
    ok: true,
    message: `Calibrated. The two sets separated cleanly (margin ${(margin * 100).toFixed(0)}%).`,
  }
}
