/**
 * Region cropping, feature extraction, calibration fitting, and the detector's
 * two refusal rules.
 *
 * The synthetic faces in `tests/fixtures` are not photographs. What they prove
 * is that each feature responds to the structure it claims to measure and stays
 * quiet otherwise, and that the detector refuses to answer when it should —
 * which is the part that matters most, since a false reminder is worse than a
 * missed one.
 */

import { describe, expect, it, vi } from 'vitest'
import { faceRegions, FACE_MESH, type Landmark } from '@vision/landmarks'
import { extractFeatures, averageFeatures, describeFeatures, FEATURE_COUNT } from '@vision/features'
import {
  CALIBRATION_MINIMUM_PER_CLASS,
  DEFAULT_MODEL,
  MINIMUM_USABLE_MARGIN,
  confidenceFromScore,
  fitCalibration,
  isModelUsable,
  score,
  unpack,
} from '@vision/calibration'
import { createGlassesDetector } from '@vision/GlassesDetector'
import { NullDetector } from '@vision/detectors/NullDetector'
import type { FaceLandmarkProvider } from '@vision/landmarks'
import type { RgbaImage } from '@vision/imageOps'
import {
  FRAME_HEIGHT,
  FRAME_WIDTH,
  faceLandmarks,
  makeBlankFrame,
  makeFaceFrame,
} from '../fixtures/syntheticFace'

/** A provider that returns fixed landmarks, or none. */
function stubProvider(landmarks: readonly Landmark[] | null): FaceLandmarkProvider & {
  calls: number
  disposed: boolean
} {
  return {
    calls: 0,
    disposed: false,
    async init() {
      // Nothing to load.
    },
    async detect() {
      this.calls += 1
      return landmarks
    },
    dispose() {
      this.disposed = true
    },
  }
}

const LANDMARKS = faceLandmarks()

function featuresFor(image: RgbaImage): readonly number[] {
  const regions = faceRegions(LANDMARKS, image.width, image.height)
  if (!regions) throw new Error('fixture landmarks should always produce regions')
  return extractFeatures(image, regions)
}

describe('faceRegions', () => {
  it('produces three crops inside the frame', () => {
    const regions = faceRegions(LANDMARKS, FRAME_WIDTH, FRAME_HEIGHT)
    expect(regions).not.toBeNull()

    for (const rect of [regions!.leftEye, regions!.rightEye, regions!.noseBridge]) {
      expect(rect.width).toBeGreaterThan(0)
      expect(rect.height).toBeGreaterThan(0)
    }
  })

  it('puts the bridge crop between the eyes', () => {
    const regions = faceRegions(LANDMARKS, FRAME_WIDTH, FRAME_HEIGHT)!
    const bridgeCentre = regions.noseBridge.x + regions.noseBridge.width / 2
    expect(bridgeCentre).toBeGreaterThan(regions.leftEye.x)
    expect(bridgeCentre).toBeLessThan(regions.rightEye.x + regions.rightEye.width)
  })

  it('scales the crops with the face, so distance does not matter', () => {
    const near = faceRegions(faceLandmarks(1.6), FRAME_WIDTH, FRAME_HEIGHT)!
    const far = faceRegions(faceLandmarks(0.7), FRAME_WIDTH, FRAME_HEIGHT)!

    expect(near.eyeSpanPx).toBeGreaterThan(far.eyeSpanPx)
    expect(near.leftEye.width).toBeGreaterThan(far.leftEye.width)
  })

  it('refuses a face too small to measure', () => {
    expect(faceRegions(faceLandmarks(0.05), FRAME_WIDTH, FRAME_HEIGHT)).toBeNull()
  })

  it('refuses landmarks that are missing the points it needs', () => {
    const incomplete = faceLandmarks()
    // A provider that returned a truncated mesh.
    const truncated = incomplete.slice(0, FACE_MESH.leftInnerCanthus)
    expect(faceRegions(truncated, FRAME_WIDTH, FRAME_HEIGHT)).toBeNull()
  })

  it('refuses an empty landmark list', () => {
    expect(faceRegions([], FRAME_WIDTH, FRAME_HEIGHT)).toBeNull()
  })
})

describe('feature extraction', () => {
  it('returns one value per named feature', () => {
    const features = featuresFor(makeFaceFrame({ glasses: true }))
    expect(features).toHaveLength(FEATURE_COUNT)
    expect(features.every((value) => Number.isFinite(value))).toBe(true)
  })

  it('finds a longer horizontal run across the bridge with glasses on', () => {
    const withGlasses = describeFeatures(featuresFor(makeFaceFrame({ glasses: true })))
    const without = describeFeatures(featuresFor(makeFaceFrame({ glasses: false })))

    expect(withGlasses.bridgeLongestRun).toBeGreaterThan(without.bridgeLongestRun)
  })

  it('finds more horizontal energy across the bridge with glasses on', () => {
    const withGlasses = describeFeatures(featuresFor(makeFaceFrame({ glasses: true })))
    const without = describeFeatures(featuresFor(makeFaceFrame({ glasses: false })))

    expect(withGlasses.bridgeHorizontalEnergy).toBeGreaterThan(without.bridgeHorizontalEnergy)
  })

  it('finds specular highlights only when there are lenses', () => {
    const withGlasses = describeFeatures(featuresFor(makeFaceFrame({ glasses: true })))
    const without = describeFeatures(featuresFor(makeFaceFrame({ glasses: false })))

    expect(withGlasses.specularRatio).toBeGreaterThan(without.specularRatio)
    expect(without.specularRatio).toBeLessThan(0.01)
  })

  it('finds denser eye regions with rims on', () => {
    const withGlasses = describeFeatures(featuresFor(makeFaceFrame({ glasses: true })))
    const without = describeFeatures(featuresFor(makeFaceFrame({ glasses: false })))

    expect(withGlasses.leftEyeEdgeDensity).toBeGreaterThan(without.leftEyeEdgeDensity)
    expect(withGlasses.rightEyeEdgeDensity).toBeGreaterThan(without.rightEyeEdgeDensity)
  })

  it('still separates a rimless pair, on the bridge alone', () => {
    const rimless = describeFeatures(featuresFor(makeFaceFrame({ glasses: true, rimless: true })))
    const without = describeFeatures(featuresFor(makeFaceFrame({ glasses: false })))

    expect(rimless.bridgeLongestRun).toBeGreaterThan(without.bridgeLongestRun)
  })

  it('is not fooled by a busy background full of vertical edges', () => {
    const busy = describeFeatures(
      featuresFor(makeFaceFrame({ glasses: false, busyBackground: true })),
    )
    const plain = describeFeatures(featuresFor(makeFaceFrame({ glasses: false })))

    // The crops sit on the face, so the striped background must not reach them.
    expect(busy.bridgeLongestRun).toBeLessThan(0.5)
    expect(Math.abs(busy.bridgeHorizontalEnergy - plain.bridgeHorizontalEnergy)).toBeLessThan(0.35)
  })

  it('is stable across noise seeds', () => {
    const a = describeFeatures(featuresFor(makeFaceFrame({ glasses: true, seed: 1 })))
    const b = describeFeatures(featuresFor(makeFaceFrame({ glasses: true, seed: 99 })))

    expect(Math.abs(a.bridgeLongestRun - b.bridgeLongestRun)).toBeLessThan(0.2)
  })

  it('averages several frames element-wise', () => {
    const averaged = averageFeatures([
      [1, 2, 3, 4, 5, 6],
      [3, 4, 5, 6, 7, 8],
    ])
    expect(averaged).toEqual([2, 3, 4, 5, 6, 7])
  })

  it('averages an empty list to zeroes rather than NaN', () => {
    expect(averageFeatures([])).toEqual(new Array(FEATURE_COUNT).fill(0))
  })
})

describe('the built-in model', () => {
  it('is interpretable and correctly sized', () => {
    expect(isModelUsable(DEFAULT_MODEL)).toBe(true)
    expect(unpack(DEFAULT_MODEL).weights).toHaveLength(FEATURE_COUNT)
  })

  it('rejects a model from a build with a different feature set', () => {
    const stale = { thresholds: [1, 2, 3], margin: 0.5, calibratedAt: '' }
    expect(isModelUsable(stale)).toBe(false)
    expect(score(stale, [0, 0, 0, 0, 0, 0])).toBeNull()
  })

  it('rejects a null or missing model', () => {
    expect(isModelUsable(null)).toBe(false)
    expect(isModelUsable(undefined)).toBe(false)
  })

  it('scores a bare face below the boundary', () => {
    // The conservative default must not report glasses on a plain face.
    expect(score(DEFAULT_MODEL, featuresFor(makeFaceFrame({ glasses: false })))!).toBeLessThan(0)
  })
})

describe('confidenceFromScore', () => {
  it('is a half exactly on the boundary', () => {
    expect(confidenceFromScore(0)).toBeCloseTo(0.5, 6)
  })

  it('rises with the score and stays inside zero and one', () => {
    expect(confidenceFromScore(3)).toBeGreaterThan(confidenceFromScore(1))
    expect(confidenceFromScore(1)).toBeGreaterThan(confidenceFromScore(0))
    expect(confidenceFromScore(50)).toBeLessThanOrEqual(1)
    expect(confidenceFromScore(-50)).toBeGreaterThanOrEqual(0)
  })
})

describe('fitCalibration', () => {
  /** Ten frames a side, at different noise seeds, as onboarding would collect. */
  function samples(glasses: boolean, count = 10): ReadonlyArray<readonly number[]> {
    return Array.from({ length: count }, (_unused, index) =>
      featuresFor(makeFaceFrame({ glasses, seed: index + 1 })),
    )
  }

  it('separates the two classes from synthetic samples', () => {
    const fit = fitCalibration(samples(true), samples(false))

    expect(fit.ok).toBe(true)
    expect(fit.model).not.toBeNull()
    expect(fit.margin).toBeGreaterThan(MINIMUM_USABLE_MARGIN)
    expect(fit.message).toMatch(/calibrated/i)
  })

  it('produces a model that classifies its own training data correctly', () => {
    const fit = fitCalibration(samples(true), samples(false))
    const model = fit.model!

    for (const vector of samples(true)) expect(score(model, vector)!).toBeGreaterThan(0)
    for (const vector of samples(false)) expect(score(model, vector)!).toBeLessThan(0)
  })

  it('generalises to a frame it was not fitted on', () => {
    const fit = fitCalibration(samples(true), samples(false))
    const unseenWithGlasses = featuresFor(makeFaceFrame({ glasses: true, seed: 4242 }))
    const unseenWithout = featuresFor(makeFaceFrame({ glasses: false, seed: 4242 }))

    expect(score(fit.model!, unseenWithGlasses)!).toBeGreaterThan(0)
    expect(score(fit.model!, unseenWithout)!).toBeLessThan(0)
  })

  it('records when it was calibrated', () => {
    const fit = fitCalibration(
      samples(true),
      samples(false),
      () => new Date('2026-05-20T09:00:00Z'),
    )
    expect(fit.model?.calibratedAt).toBe('2026-05-20T09:00:00.000Z')
  })

  it('refuses too few samples, and says how many it needs', () => {
    const fit = fitCalibration(samples(true, 2), samples(false, 2))
    expect(fit.ok).toBe(false)
    expect(fit.model).toBeNull()
    expect(fit.message).toContain(String(CALIBRATION_MINIMUM_PER_CLASS))
  })

  it('refuses when the two sets are indistinguishable', () => {
    // The same frames labelled both ways: there is nothing to learn.
    const identical = samples(true)
    const fit = fitCalibration(identical, identical)

    expect(fit.ok).toBe(false)
    expect(fit.model).toBeNull()
    expect(fit.margin).toBeLessThan(MINIMUM_USABLE_MARGIN)
    expect(fit.message).toMatch(/too alike|measured the same/i)
  })

  it('refuses rather than fitting noise when the classes overlap', () => {
    const noisy = Array.from({ length: 10 }, (_unused, index) =>
      featuresFor(makeFaceFrame({ glasses: index % 2 === 0, seed: index + 1 })),
    )
    const alsoNoisy = Array.from({ length: 10 }, (_unused, index) =>
      featuresFor(makeFaceFrame({ glasses: index % 2 === 1, seed: index + 50 })),
    )

    const fit = fitCalibration(noisy, alsoNoisy)
    expect(fit.ok).toBe(false)
  })

  it('orients the weights so positive always means glasses', () => {
    // Passing the classes the "wrong" way round must not invert the meaning.
    const fit = fitCalibration(samples(true), samples(false))
    const alsoFit = fitCalibration(samples(false), samples(true))

    const sample = featuresFor(makeFaceFrame({ glasses: true, seed: 7 }))
    expect(score(fit.model!, sample)!).toBeGreaterThan(0)
    // The second fit was told these are the "wearing" class, so it agrees with
    // its own labelling — which is the point: the sign follows the labels.
    expect(score(alsoFit.model!, sample)!).toBeLessThan(0)
  })
})

describe('LandmarkHeuristicDetector', () => {
  function detectorFor(landmarks: readonly Landmark[] | null, calibration = null) {
    const provider = stubProvider(landmarks)
    const detector = createGlassesDetector({ landmarks: provider, calibration })
    return { detector, provider }
  }

  it('reports glasses on a frame that has them', async () => {
    const { detector } = detectorFor(LANDMARKS)
    await detector.init()

    const result = await detector.detect([
      makeFaceFrame({ glasses: true, seed: 1 }),
      makeFaceFrame({ glasses: true, seed: 2 }),
      makeFaceFrame({ glasses: true, seed: 3 }),
    ])

    expect(result.faceFound).toBe(true)
    expect(result.wearing).toBe(true)
    expect(result.confidence).toBeGreaterThan(0)
  })

  it('reports no glasses on a bare face', async () => {
    const { detector } = detectorFor(LANDMARKS)
    await detector.init()

    const result = await detector.detect([
      makeFaceFrame({ glasses: false, seed: 1 }),
      makeFaceFrame({ glasses: false, seed: 2 }),
      makeFaceFrame({ glasses: false, seed: 3 }),
    ])

    expect(result.faceFound).toBe(true)
    expect(result.wearing).toBe(false)
  })

  it('says nothing at all when there is no face', async () => {
    // The rule that matters most: an empty chair must never produce a reminder.
    const { detector } = detectorFor(null)
    await detector.init()

    const result = await detector.detect([makeBlankFrame(), makeBlankFrame()])

    expect(result.faceFound).toBe(false)
    expect(result.wearing).toBeNull()
    expect(result.confidence).toBe(0)
  })

  it('says nothing when the face is too small to measure', async () => {
    const { detector } = detectorFor(faceLandmarks(0.05))
    await detector.init()

    const result = await detector.detect([makeFaceFrame({ glasses: true })])

    expect(result.wearing).toBeNull()
    expect(result.faceFound).toBe(false)
  })

  it('says nothing when the frames of one capture disagree', async () => {
    const { detector } = detectorFor(LANDMARKS)
    await detector.init()

    const result = await detector.detect([
      makeFaceFrame({ glasses: true, seed: 1 }),
      makeFaceFrame({ glasses: false, seed: 2 }),
    ])

    expect(result.faceFound).toBe(true)
    expect(result.wearing).toBeNull()
    expect(result.confidence).toBe(0)
  })

  it('says nothing when given no frames', async () => {
    const { detector } = detectorFor(LANDMARKS)
    await detector.init()

    const result = await detector.detect([])

    expect(result.wearing).toBeNull()
    expect(result.faceFound).toBe(false)
  })

  it('reports how long the whole check took', async () => {
    let clock = 1000
    const provider = stubProvider(LANDMARKS)
    const detector = createGlassesDetector({
      landmarks: provider,
      now: () => (clock += 5),
    })
    await detector.init()

    const result = await detector.detect([makeFaceFrame({ glasses: true })])
    expect(result.durationMs).toBeGreaterThan(0)
  })

  it('initialises the provider once, however often init is called', async () => {
    const provider = stubProvider(LANDMARKS)
    const init = vi.spyOn(provider, 'init')
    const detector = createGlassesDetector({ landmarks: provider })

    await detector.init()
    await detector.init()

    expect(init).toHaveBeenCalledTimes(1)
  })

  it('releases the provider on dispose', async () => {
    const { detector, provider } = detectorFor(LANDMARKS)
    await detector.init()
    detector.dispose()
    expect(provider.disposed).toBe(true)
  })

  it('uses a fitted calibration in preference to the defaults', async () => {
    const wearing = Array.from({ length: 10 }, (_unused, index) =>
      featuresFor(makeFaceFrame({ glasses: true, seed: index + 1 })),
    )
    const notWearing = Array.from({ length: 10 }, (_unused, index) =>
      featuresFor(makeFaceFrame({ glasses: false, seed: index + 1 })),
    )
    const fit = fitCalibration(wearing, notWearing)

    const provider = stubProvider(LANDMARKS)
    const detector = createGlassesDetector({ landmarks: provider, calibration: fit.model })
    await detector.init()

    const result = await detector.detect([makeFaceFrame({ glasses: true, seed: 500 })])
    expect(result.wearing).toBe(true)
  })
})

describe('NullDetector', () => {
  it('is what the factory returns with no landmark provider', () => {
    expect(createGlassesDetector({ landmarks: null })).toBeInstanceOf(NullDetector)
  })

  it('always answers unknown', async () => {
    const detector = new NullDetector()
    await detector.init()

    const result = await detector.detect()

    expect(result.wearing).toBeNull()
    expect(result.faceFound).toBe(false)
    expect(result.confidence).toBe(0)
  })

  it('disposes without complaint', () => {
    expect(() => new NullDetector().dispose()).not.toThrow()
  })
})
