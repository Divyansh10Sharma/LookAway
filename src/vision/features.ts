/**
 * The feature vector: six numbers measured from one frame, which the decision
 * boundary is drawn through.
 *
 * All six are scale-free — ratios and densities rather than counts — so they
 * mean the same thing at any distance from the camera and at any resolution.
 * That is what lets a calibration taken once keep working.
 */

import {
  cropGray,
  edgeDensity,
  gaussianBlur3,
  horizontalBandCount,
  horizontalEdgeEnergy,
  longestHorizontalRun,
  sobel,
  specularHighlightRatio,
  toGrayscale,
  type GrayImage,
  type RgbaImage,
} from './imageOps'
import type { FaceRegions } from './landmarks'

/** The feature names, in the order they appear in the vector. */
export const FEATURE_NAMES = [
  'bridgeHorizontalEnergy',
  'bridgeLongestRun',
  'leftEyeEdgeDensity',
  'rightEyeEdgeDensity',
  'eyeHorizontalBands',
  'specularRatio',
] as const

export type FeatureName = (typeof FEATURE_NAMES)[number]
export const FEATURE_COUNT = FEATURE_NAMES.length

/** A feature vector, in `FEATURE_NAMES` order. */
export type FeatureVector = readonly number[]

/** Measures one prepared region. */
function measureRegion(gray: GrayImage): {
  horizontalEnergy: number
  longestRun: number
  bands: number
  density: number
  specular: number
} {
  if (gray.width < 3 || gray.height < 3) {
    return { horizontalEnergy: 0, longestRun: 0, bands: 0, density: 0, specular: 0 }
  }

  const blurred = gaussianBlur3(gray)
  const edges = sobel(blurred)

  return {
    horizontalEnergy: horizontalEdgeEnergy(edges),
    longestRun: longestHorizontalRun(edges),
    bands: horizontalBandCount(edges),
    density: edgeDensity(edges),
    specular: specularHighlightRatio(gray),
  }
}

/**
 * Extracts the feature vector for one frame.
 *
 * The nose bridge contributes two features and the eyes four, which is the
 * right weighting: the bridge is the most distinctive part of a pair of
 * glasses — a long horizontal bar in a place that has no such structure
 * otherwise — while the eye regions carry the rims and the lens reflections.
 *
 * The eye regions are measured by *band count* rather than by run length. An
 * eyebrow is a shallow curve a few pixels thick, so a longest-run measure
 * saturates on it and separates nothing; counting distinct horizontal bands
 * distinguishes one brow from a brow plus a top bar plus a lower rim.
 */
export function extractFeatures(image: RgbaImage, regions: FaceRegions): FeatureVector {
  const gray = toGrayscale(image)

  const bridge = measureRegion(cropGray(gray, regions.noseBridge))
  const left = measureRegion(cropGray(gray, regions.leftEye))
  const right = measureRegion(cropGray(gray, regions.rightEye))

  return [
    bridge.horizontalEnergy,
    bridge.longestRun,
    left.density,
    right.density,
    Math.max(left.bands, right.bands),
    Math.max(left.specular, right.specular),
  ]
}

/** The element-wise mean of several frames' vectors. */
export function averageFeatures(vectors: readonly FeatureVector[]): FeatureVector {
  if (vectors.length === 0) return new Array<number>(FEATURE_COUNT).fill(0)

  const total = new Array<number>(FEATURE_COUNT).fill(0)
  for (const vector of vectors) {
    for (let i = 0; i < FEATURE_COUNT; i += 1) {
      total[i] = (total[i] ?? 0) + (vector[i] ?? 0)
    }
  }

  return total.map((value) => value / vectors.length)
}

/** Pairs a vector with its labels, for readable logs and the calibration UI. */
export function describeFeatures(vector: FeatureVector): Record<FeatureName, number> {
  const described = {} as Record<FeatureName, number>
  FEATURE_NAMES.forEach((name, index) => {
    described[name] = vector[index] ?? 0
  })
  return described
}
